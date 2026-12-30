import base64
import json
import os
import shutil
import sqlite3
import uuid
from datetime import datetime
from functools import wraps
from urllib.parse import quote

from flask import Flask, jsonify, render_template, request, send_from_directory, session
from werkzeug.utils import secure_filename
from seed_data import KAGGLE_GROCERY_SEED

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
BUNDLED_DB_PATH = os.path.join(BASE_DIR, "canteen.db")
IS_VERCEL = bool(os.environ.get("VERCEL")) or not os.access(BASE_DIR, os.W_OK)
DATABASE_URL = ""
MATCHED_DB_ENV_KEY = ""
for _env_key in (
    "DATABASE_URL",
    "POSTGRES_URL",
    "ARDH_DATABASE_URL",
    "ARDH_POSTGRES_URL",
    "POSTGRES_PRISMA_URL",
    "POSTGRES_URL_NON_POOLING",
    "NEON_DATABASE_URL",
    "STORAGE_DATABASE_URL",
    "STORAGE_POSTGRES_URL",
):
    _val = (os.environ.get(_env_key) or "").strip()
    if _val.startswith(("postgres://", "postgresql://")):
        DATABASE_URL = _val
        MATCHED_DB_ENV_KEY = _env_key
        break

if not DATABASE_URL:
    for _k, _v in os.environ.items():
        _v_str = (_v or "").strip()
        if _v_str.startswith(("postgres://", "postgresql://")):
            DATABASE_URL = _v_str
            MATCHED_DB_ENV_KEY = _k
            break

if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
USE_POSTGRES = bool(DATABASE_URL)

if IS_VERCEL:
    DB_PATH = "/tmp/canteen.db"
    UPLOAD_DIR = "/tmp/uploads"
else:
    DB_PATH = BUNDLED_DB_PATH
    UPLOAD_DIR = os.path.join(BASE_DIR, "static", "uploads")

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
os.makedirs(UPLOAD_DIR, exist_ok=True)

app = Flask(__name__)
app.secret_key = os.environ.get("CANTEEN_SECRET_KEY", "ardhsanik-canteen-secret-2026")
app.config["MAX_CONTENT_LENGTH"] = 4 * 1024 * 1024


@app.errorhandler(413)
def handle_file_too_large(_err):
    return jsonify({"error": "Image file is too large (max 4 MB)."}), 413


@app.after_request
def add_no_cache_headers(response):
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
    return response

OWNER_PASSCODE = os.environ.get("OWNER_PASSCODE", "Ayush2009")

STORE_DEFAULTS = {
    "store_name": "ArdhSanik Canteen",
    "owner_name": "Arbind Gupta",
    "handler_name": "Ayush Kumar Gupta",
    "helpline": "9006395087",
    "bhim_upi_id": "Q012190686@ybl",
    "upi_payee_name": "BHUTPURVA ARDH SANIK CANTEEN",
}


class _PgCursorWrapper:
    def __init__(self, cur):
        self._cur = cur
        self.lastrowid = None

    @property
    def rowcount(self):
        return self._cur.rowcount

    def fetchone(self):
        row = self._cur.fetchone()
        if row is not None and isinstance(row, dict) and len(row) == 1:
            return _SingleOrDictRow(row)
        return row

    def fetchall(self):
        return self._cur.fetchall()


class _SingleOrDictRow(dict):
    def __getitem__(self, key):
        if isinstance(key, int):
            return list(self.values())[key]
        return super().__getitem__(key)


class _PgConnWrapper:
    def __init__(self, conn):
        self._conn = conn

    def _translate(self, sql):
        s = sql.replace("?", "%s")
        s = s.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "SERIAL PRIMARY KEY")
        if "INSERT OR IGNORE INTO settings" in s:
            s = s.replace("INSERT OR IGNORE INTO settings", "INSERT INTO settings")
            s = s.rstrip().rstrip(";") + " ON CONFLICT (key) DO NOTHING"
        elif "INSERT OR REPLACE INTO settings" in s:
            s = s.replace("INSERT OR REPLACE INTO settings", "INSERT INTO settings")
            s = s.rstrip().rstrip(";") + " ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value"
        return s

    def execute(self, sql, params=()):
        if hasattr(self, "_use_psycopg3") and self._use_psycopg3:
            from psycopg.rows import dict_row
            cur = self._conn.cursor(row_factory=dict_row)
        else:
            import psycopg2.extras
            cur = self._conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        translated = self._translate(sql)
        is_insert_products = "INSERT INTO products" in translated and "RETURNING id" not in translated
        if is_insert_products:
            translated = translated.rstrip().rstrip(";") + " RETURNING id"
        cur.execute(translated, params)
        wrapped = _PgCursorWrapper(cur)
        if is_insert_products:
            row = cur.fetchone()
            if row:
                wrapped.lastrowid = row["id"]
        self._last_cursor = wrapped
        return wrapped

    def fetchone(self):
        return self._last_cursor.fetchone()

    def fetchall(self):
        return self._last_cursor.fetchall()

    @property
    def rowcount(self):
        return self._last_cursor.rowcount

    @property
    def lastrowid(self):
        return self._last_cursor.lastrowid

    def cursor(self):
        return self

    def commit(self):
        self._conn.commit()

    def close(self):
        self._conn.close()


def get_db():
    if USE_POSTGRES:
        dsn = DATABASE_URL
        if IS_VERCEL and "sslmode=" not in dsn:
            dsn += ("&" if "?" in dsn else "?") + "sslmode=require"
        try:
            import psycopg2
            return _PgConnWrapper(psycopg2.connect(dsn))
        except ImportError:
            import psycopg
            w = _PgConnWrapper(psycopg.connect(dsn))
            w._use_psycopg3 = True
            return w
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    if not USE_POSTGRES and IS_VERCEL and not os.path.exists(DB_PATH) and os.path.exists(BUNDLED_DB_PATH):
        shutil.copy2(BUNDLED_DB_PATH, DB_PATH)

    conn = get_db()
    cur = conn.cursor()

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            brand TEXT NOT NULL DEFAULT 'Local',
            category TEXT NOT NULL DEFAULT 'General',
            unit TEXT NOT NULL DEFAULT '1 pc',
            rate REAL NOT NULL,
            discount_percent REAL NOT NULL DEFAULT 0,
            stock_qty INTEGER NOT NULL DEFAULT 20,
            in_stock INTEGER NOT NULL DEFAULT 1,
            availability_note TEXT NOT NULL DEFAULT 'Available now',
            image_emoji TEXT NOT NULL DEFAULT '🛒',
            image_url TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            phone TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            lat TEXT NOT NULL DEFAULT '',
            lng TEXT NOT NULL DEFAULT '',
            location_label TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """
    )

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_code TEXT NOT NULL UNIQUE,
            customer_name TEXT NOT NULL,
            customer_phone TEXT NOT NULL,
            delivery_address TEXT NOT NULL,
            delivery_lat TEXT NOT NULL DEFAULT '',
            delivery_lng TEXT NOT NULL DEFAULT '',
            location_label TEXT NOT NULL DEFAULT '',
            items_json TEXT NOT NULL,
            total_amount REAL NOT NULL,
            payment_method TEXT NOT NULL DEFAULT 'BHIM UPI',
            upi_utr TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'Confirmed (BHIM UPI)',
            owner_note TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        )
        """
    )

    if USE_POSTGRES:
        cur.execute("ALTER TABLE products ADD COLUMN IF NOT EXISTS discount_percent REAL NOT NULL DEFAULT 0")
        cur.execute("ALTER TABLE products ADD COLUMN IF NOT EXISTS stock_qty INTEGER NOT NULL DEFAULT 20")
        cur.execute("ALTER TABLE customers ADD COLUMN IF NOT EXISTS fixed_order_id TEXT NOT NULL DEFAULT ''")
    else:
        # Safe column migrations for existing SQLite databases
        prod_cols = {r[1] for r in cur.execute("PRAGMA table_info(products)").fetchall()}
        if "image_url" not in prod_cols:
            cur.execute("ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT ''")
        if "discount_percent" not in prod_cols:
            cur.execute("ALTER TABLE products ADD COLUMN discount_percent REAL NOT NULL DEFAULT 0")
        if "stock_qty" not in prod_cols:
            cur.execute("ALTER TABLE products ADD COLUMN stock_qty INTEGER NOT NULL DEFAULT 20")
            cur.execute("UPDATE products SET stock_qty = 0 WHERE in_stock = 0")

        cust_cols = {r[1] for r in cur.execute("PRAGMA table_info(customers)").fetchall()}
        if "fixed_order_id" not in cust_cols:
            cur.execute("ALTER TABLE customers ADD COLUMN fixed_order_id TEXT NOT NULL DEFAULT ''")

        ord_cols = {r[1] for r in cur.execute("PRAGMA table_info(orders)").fetchall()}
        if "owner_note" not in ord_cols:
            cur.execute("ALTER TABLE orders ADD COLUMN owner_note TEXT NOT NULL DEFAULT ''")
        if "delivery_lat" not in ord_cols:
            cur.execute("ALTER TABLE orders ADD COLUMN delivery_lat TEXT NOT NULL DEFAULT ''")
        if "delivery_lng" not in ord_cols:
            cur.execute("ALTER TABLE orders ADD COLUMN delivery_lng TEXT NOT NULL DEFAULT ''")
        if "location_label" not in ord_cols:
            cur.execute("ALTER TABLE orders ADD COLUMN location_label TEXT NOT NULL DEFAULT ''")

    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
        """
    )

    for key, val in STORE_DEFAULTS.items():
        cur.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
            (key, val),
        )
    # Upgrade legacy default UPI ID to Q012190686@ybl if unchanged
    cur.execute(
        "UPDATE settings SET value = 'Q012190686@ybl' WHERE key = 'bhim_upi_id' AND value = '9006395087@upi'"
    )

    cur.execute("SELECT COUNT(*) FROM products")
    if cur.fetchone()[0] == 0:
        now = datetime.now().isoformat(timespec="seconds")
        for item in KAGGLE_GROCERY_SEED:
            cur.execute(
                """
                INSERT INTO products
                (name, brand, category, unit, rate, in_stock, availability_note, image_emoji, description, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item["name"],
                    item["brand"],
                    item["category"],
                    item["unit"],
                    float(item["rate"]),
                    1 if item["in_stock"] else 0,
                    item["availability_note"],
                    item.get("image_emoji", "🛒"),
                    item.get("description", ""),
                    now,
                    now,
                ),
            )

    conn.commit()
    conn.close()


def owner_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not session.get("is_owner"):
            return jsonify({"error": "Owner authentication required"}), 401
        return fn(*args, **kwargs)

    return wrapper


def compute_buyer_price(rate, discount_percent):
    d = max(0.0, min(99.0, float(discount_percent or 0)))
    return round(float(rate) * (1.0 - d / 100.0), 2)


def row_to_product(row):
    discount_percent = float(row["discount_percent"] or 0) if "discount_percent" in row.keys() else 0.0
    stock_qty = int(row["stock_qty"] if row["stock_qty"] is not None else 20) if "stock_qty" in row.keys() else 20
    rate = float(row["rate"])
    return {
        "id": row["id"],
        "name": row["name"],
        "brand": row["brand"],
        "category": row["category"],
        "unit": row["unit"],
        "rate": rate,
        "discount_percent": round(discount_percent, 2),
        "buyer_price": compute_buyer_price(rate, discount_percent),
        "stock_qty": stock_qty,
        "in_stock": bool(row["in_stock"]),
        "availability_note": row["availability_note"],
        "image_emoji": row["image_emoji"],
        "image_url": row["image_url"],
        "description": row["description"],
        "updated_at": row["updated_at"],
    }


def get_store_settings(conn):
    cur = conn.execute("SELECT key, value FROM settings")
    data = dict(STORE_DEFAULTS)
    for row in cur.fetchall():
        data[row["key"]] = row["value"]
    return data


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/owner")
def owner_dashboard_page():
    return render_template("owner.html")


@app.route("/uploads/<path:filename>")
def uploaded_file(filename):
    return send_from_directory(UPLOAD_DIR, filename)


def _normalize_phone(raw_phone):
    digits = "".join(ch for ch in str(raw_phone or "") if ch.isdigit())
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    return digits


def ensure_customer_fixed_order_id(conn, phone):
    row = conn.execute("SELECT id, fixed_order_id FROM customers WHERE phone = ?", (phone,)).fetchone()
    if not row:
        return ""
    fid = (row["fixed_order_id"] if "fixed_order_id" in row.keys() else "") or ""
    if not fid:
        fid = f"ASC-{999 + int(row['id'])}"
        conn.execute("UPDATE customers SET fixed_order_id = ? WHERE id = ?", (fid, row["id"]))
        conn.commit()
    return fid


@app.route("/api/customer/status", methods=["GET"])
def customer_status():
    phone = session.get("customer_phone")
    if not phone:
        return jsonify({"logged_in": False, "customer": None})
    conn = get_db()
    row = conn.execute("SELECT * FROM customers WHERE phone = ?", (phone,)).fetchone()
    if not row:
        conn.close()
        session.pop("customer_phone", None)
        return jsonify({"logged_in": False, "customer": None})
    fixed_id = ensure_customer_fixed_order_id(conn, phone)
    conn.close()
    return jsonify(
        {
            "logged_in": True,
            "customer": {
                "phone": row["phone"],
                "name": row["name"],
                "address": row["address"],
                "lat": row["lat"],
                "lng": row["lng"],
                "location_label": row["location_label"],
                "fixed_order_id": fixed_id,
            },
        }
    )


@app.route("/api/customer/login", methods=["POST"])
def customer_login():
    data = request.get_json(silent=True) or {}
    phone = _normalize_phone(data.get("phone"))
    name = str(data.get("name", "")).strip()
    if len(phone) != 10:
        return jsonify({"error": "Please enter a valid 10-digit mobile number."}), 400

    now = datetime.now().isoformat(timespec="seconds")
    conn = get_db()
    existing = conn.execute("SELECT * FROM customers WHERE phone = ?", (phone,)).fetchone()
    if existing:
        if name and name != existing["name"]:
            conn.execute(
                "UPDATE customers SET name = ?, updated_at = ? WHERE phone = ?",
                (name, now, phone),
            )
            conn.commit()
    else:
        conn.execute(
            """
            INSERT INTO customers (phone, name, created_at, updated_at)
            VALUES (?, ?, ?, ?)
            """,
            (phone, name, now, now),
        )
        conn.commit()

    fixed_id = ensure_customer_fixed_order_id(conn, phone)
    row = conn.execute("SELECT * FROM customers WHERE phone = ?", (phone,)).fetchone()
    conn.close()
    session["customer_phone"] = phone
    return jsonify(
        {
            "ok": True,
            "customer": {
                "phone": row["phone"],
                "name": row["name"],
                "address": row["address"],
                "lat": row["lat"],
                "lng": row["lng"],
                "location_label": row["location_label"],
                "fixed_order_id": fixed_id,
            },
        }
    )


@app.route("/api/customer/logout", methods=["POST"])
def customer_logout():
    session.pop("customer_phone", None)
    return jsonify({"ok": True})


@app.route("/api/customer/location", methods=["PUT"])
def save_customer_location():
    phone = session.get("customer_phone")
    if not phone:
        return jsonify({"error": "Please login with your mobile number first."}), 401
    data = request.get_json(silent=True) or {}
    lat = str(data.get("lat", "")).strip()
    lng = str(data.get("lng", "")).strip()
    location_label = str(data.get("location_label", "")).strip()
    address = str(data.get("address", "")).strip()
    now = datetime.now().isoformat(timespec="seconds")

    conn = get_db()
    conn.execute(
        """
        UPDATE customers
        SET lat = ?, lng = ?, location_label = ?,
            address = CASE WHEN ? != '' THEN ? ELSE address END,
            updated_at = ?
        WHERE phone = ?
        """,
        (lat, lng, location_label, address, address, now, phone),
    )
    conn.commit()
    conn.close()
    return jsonify({"ok": True, "lat": lat, "lng": lng, "location_label": location_label})


@app.route("/api/store-info", methods=["GET"])
def store_info():
    conn = get_db()
    settings = get_store_settings(conn)
    conn.close()
    return jsonify(settings)


@app.route("/api/db-status", methods=["GET"])
def db_status():
    return jsonify(
        {
            "engine": "postgresql" if USE_POSTGRES else "sqlite",
            "is_vercel": IS_VERCEL,
            "persistent": bool(USE_POSTGRES or not IS_VERCEL),
            "matched_env_key": MATCHED_DB_ENV_KEY or None,
            "init_db_error": INIT_DB_ERROR or None,
        }
    )


@app.route("/api/products", methods=["GET"])
def list_products():
    q = (request.args.get("q") or "").strip()
    category = (request.args.get("category") or "").strip()
    stock = (request.args.get("stock") or "all").strip()
    sort = (request.args.get("sort") or "name").strip()

    sql = "SELECT * FROM products WHERE 1=1"
    params = []

    if q:
        like_q = f"%{q.lower()}%"
        sql += " AND (LOWER(name) LIKE ? OR LOWER(brand) LIKE ? OR LOWER(category) LIKE ? OR LOWER(description) LIKE ?)"
        params.extend([like_q, like_q, like_q, like_q])

    if category and category.lower() != "all":
        sql += " AND category = ?"
        params.append(category)

    if stock == "in_stock":
        sql += " AND in_stock = 1"
    elif stock == "out_of_stock":
        sql += " AND in_stock = 0"

    if sort == "price_asc":
        sql += " ORDER BY rate ASC, name ASC"
    elif sort == "price_desc":
        sql += " ORDER BY rate DESC, name ASC"
    elif sort == "newest":
        sql += " ORDER BY id DESC"
    else:
        sql += " ORDER BY in_stock DESC, name ASC"

    conn = get_db()
    rows = conn.execute(sql, params).fetchall()
    cat_rows = conn.execute(
        "SELECT DISTINCT category FROM products ORDER BY category ASC"
    ).fetchall()
    conn.close()

    return jsonify(
        {
            "products": [row_to_product(r) for r in rows],
            "categories": [c["category"] for c in cat_rows],
        }
    )


@app.route("/api/products/version", methods=["GET"])
def products_version():
    conn = get_db()
    row = conn.execute(
        "SELECT COUNT(*) AS cnt, COALESCE(MAX(updated_at), '') AS last_upd FROM products"
    ).fetchone()
    conn.close()
    cnt = row["cnt"] if isinstance(row, dict) or hasattr(row, "keys") else row[0]
    last_upd = row["last_upd"] if isinstance(row, dict) or hasattr(row, "keys") else row[1]
    return jsonify({"version": f"{cnt}:{last_upd}"})


@app.route("/api/owner/status", methods=["GET"])
def owner_status():
    return jsonify({"is_owner": bool(session.get("is_owner"))})


@app.route("/api/owner/login", methods=["POST"])
def owner_login():
    data = request.get_json(silent=True) or {}
    passcode = str(data.get("passcode", "")).strip()
    if passcode == OWNER_PASSCODE:
        session["is_owner"] = True
        return jsonify({"ok": True, "message": "Welcome, Owner!"})
    return jsonify({"error": "Invalid passcode. Please try again."}), 403


@app.route("/api/owner/logout", methods=["POST"])
def owner_logout():
    session.pop("is_owner", None)
    return jsonify({"ok": True})


@app.route("/api/owner/settings", methods=["PUT"])
@owner_required
def update_settings():
    data = request.get_json(silent=True) or {}
    bhim_upi_id = str(data.get("bhim_upi_id", "")).strip()
    if not bhim_upi_id or "@" not in bhim_upi_id:
        return jsonify({"error": "Please enter a valid BHIM UPI ID (e.g. 9006395087@upi)."}), 400

    conn = get_db()
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('bhim_upi_id', ?)",
        (bhim_upi_id,),
    )
    conn.commit()
    settings = get_store_settings(conn)
    conn.close()
    return jsonify(settings)


@app.route("/api/owner/upload-photo", methods=["POST"])
@owner_required
def upload_product_photo():
    if "photo" not in request.files:
        return jsonify({"error": "No photo file provided."}), 400
    file = request.files["photo"]
    if not file or not file.filename:
        return jsonify({"error": "No photo selected."}), 400
    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        return jsonify({"error": "Only PNG, JPG, JPEG, WEBP, or GIF images are allowed."}), 400

    if IS_VERCEL or USE_POSTGRES:
        raw_bytes = file.read()
        mime = file.mimetype or "image/jpeg"
        b64 = base64.b64encode(raw_bytes).decode("ascii")
        return jsonify({"image_url": f"data:{mime};base64,{b64}"}), 201

    safe_name = secure_filename(os.path.splitext(file.filename)[0])[:40] or "product"
    filename = f"{safe_name}_{uuid.uuid4().hex[:8]}{ext}"
    file.save(os.path.join(UPLOAD_DIR, filename))
    return jsonify({"image_url": f"/uploads/{filename}"}), 201


@app.route("/api/products", methods=["POST"])
@owner_required
def add_product():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    brand = str(data.get("brand", "Local")).strip() or "Local"
    category = str(data.get("category", "Staples & Grains")).strip() or "Staples & Grains"
    unit = str(data.get("unit", "1 pc")).strip() or "1 pc"
    description = str(data.get("description", "")).strip()
    image_emoji = str(data.get("image_emoji", "🛒")).strip() or "🛒"
    image_url = str(data.get("image_url", "")).strip()
    in_stock = bool(data.get("in_stock", True))
    availability_note = str(data.get("availability_note", "")).strip()
    if not availability_note:
        availability_note = "Available now" if in_stock else "Currently out of stock"

    try:
        rate = float(data.get("rate", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "Rate must be a valid number."}), 400

    try:
        discount_percent = float(data.get("discount_percent", 0) or 0)
    except (TypeError, ValueError):
        return jsonify({"error": "Discount must be a valid number."}), 400
    discount_percent = max(0.0, min(99.0, discount_percent))

    try:
        stock_qty = max(0, int(data.get("stock_qty", 20 if in_stock else 0)))
    except (TypeError, ValueError):
        return jsonify({"error": "Stock count must be a whole number."}), 400
    if stock_qty == 0:
        in_stock = False

    if not name or rate <= 0:
        return jsonify({"error": "Product name and positive rate are required."}), 400

    now = datetime.now().isoformat(timespec="seconds")
    conn = get_db()
    cur = conn.execute(
        """
        INSERT INTO products
        (name, brand, category, unit, rate, discount_percent, stock_qty, in_stock, availability_note, image_emoji, image_url, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            name,
            brand,
            category,
            unit,
            round(rate, 2),
            round(discount_percent, 2),
            stock_qty,
            1 if in_stock else 0,
            availability_note,
            image_emoji,
            image_url,
            description,
            now,
            now,
        ),
    )
    product_id = cur.lastrowid
    conn.commit()
    row = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    conn.close()
    return jsonify(row_to_product(row)), 201


@app.route("/api/products/<int:product_id>", methods=["PUT"])
@owner_required
def update_product(product_id):
    conn = get_db()
    existing = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    if not existing:
        conn.close()
        return jsonify({"error": "Product not found."}), 404

    data = request.get_json(silent=True) or {}
    name = str(data.get("name", existing["name"])).strip() or existing["name"]
    brand = str(data.get("brand", existing["brand"])).strip() or existing["brand"]
    category = str(data.get("category", existing["category"])).strip() or existing["category"]
    unit = str(data.get("unit", existing["unit"])).strip() or existing["unit"]
    description = str(data.get("description", existing["description"])).strip()
    image_emoji = str(data.get("image_emoji", existing["image_emoji"])).strip() or existing["image_emoji"]
    image_url = str(data.get("image_url", existing["image_url"])).strip()

    if "rate" in data:
        try:
            rate = float(data["rate"])
        except (TypeError, ValueError):
            conn.close()
            return jsonify({"error": "Rate must be a valid number."}), 400
        if rate <= 0:
            conn.close()
            return jsonify({"error": "Rate must be greater than 0."}), 400
    else:
        rate = existing["rate"]

    if "discount_percent" in data:
        try:
            discount_percent = max(0.0, min(99.0, float(data["discount_percent"] or 0)))
        except (TypeError, ValueError):
            conn.close()
            return jsonify({"error": "Discount must be a valid number."}), 400
    else:
        discount_percent = float(existing["discount_percent"] or 0) if "discount_percent" in existing.keys() else 0.0

    existing_qty = int(existing["stock_qty"] if existing["stock_qty"] is not None else 20) if "stock_qty" in existing.keys() else 20
    if "stock_qty" in data:
        try:
            stock_qty = max(0, int(data["stock_qty"]))
        except (TypeError, ValueError):
            conn.close()
            return jsonify({"error": "Stock count must be a whole number."}), 400
        in_stock = stock_qty > 0 if "in_stock" not in data else bool(data["in_stock"])
        if stock_qty == 0:
            in_stock = False
    else:
        in_stock = bool(data["in_stock"]) if "in_stock" in data else bool(existing["in_stock"])
        stock_qty = 0 if not in_stock else (existing_qty if existing_qty > 0 else 10)

    availability_note = str(
        data.get("availability_note", existing["availability_note"])
    ).strip()
    if not availability_note:
        availability_note = "Available now" if in_stock else "Currently out of stock"

    now = datetime.now().isoformat(timespec="seconds")
    conn.execute(
        """
        UPDATE products
        SET name = ?, brand = ?, category = ?, unit = ?, rate = ?, discount_percent = ?, stock_qty = ?, in_stock = ?,
            availability_note = ?, image_emoji = ?, image_url = ?, description = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            name,
            brand,
            category,
            unit,
            round(rate, 2),
            round(discount_percent, 2),
            stock_qty,
            1 if in_stock else 0,
            availability_note,
            image_emoji,
            image_url,
            description,
            now,
            product_id,
        ),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
    conn.close()
    return jsonify(row_to_product(updated))


@app.route("/api/products/<int:product_id>", methods=["DELETE"])
@owner_required
def delete_product(product_id):
    conn = get_db()
    cur = conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
    conn.commit()
    conn.close()
    if cur.rowcount == 0:
        return jsonify({"error": "Product not found."}), 404
    return jsonify({"ok": True, "deleted_id": product_id})


@app.route("/api/products/out-of-stock", methods=["DELETE"])
@owner_required
def delete_out_of_stock():
    conn = get_db()
    cur = conn.execute("DELETE FROM products WHERE in_stock = 0")
    conn.commit()
    deleted_count = cur.rowcount
    conn.close()
    return jsonify({"ok": True, "deleted_count": deleted_count})


@app.route("/api/orders", methods=["POST"])
def create_order():
    data = request.get_json(silent=True) or {}
    customer_name = str(data.get("customer_name", "")).strip()
    customer_phone = _normalize_phone(data.get("customer_phone")) or _normalize_phone(session.get("customer_phone"))
    if len(customer_phone) != 10:
        return jsonify(
            {"error": "Please enter a valid 10-digit mobile number to place an order."}
        ), 400

    # Ensure customer record & session exist if user submitted a valid 10-digit phone
    logged_phone = session.get("customer_phone") or customer_phone
    session["customer_phone"] = logged_phone
    conn_cust = get_db()
    if not conn_cust.execute("SELECT 1 FROM customers WHERE phone = ?", (logged_phone,)).fetchone():
        now_c = datetime.now().isoformat(timespec="seconds")
        conn_cust.execute(
            "INSERT INTO customers (phone, name, created_at, updated_at) VALUES (?, ?, ?, ?)",
            (logged_phone, customer_name, now_c, now_c),
        )
        conn_cust.commit()
    conn_cust.close()

    delivery_address = str(data.get("delivery_address", "")).strip()
    delivery_lat = str(data.get("delivery_lat", "")).strip()
    delivery_lng = str(data.get("delivery_lng", "")).strip()
    location_label = str(data.get("location_label", "")).strip()
    payment_method = str(data.get("payment_method", "")).strip()
    upi_utr = str(data.get("upi_utr", "")).strip()
    items = data.get("items") or []

    if payment_method not in ("BHIM UPI", "UPI QR Code", "Cash on Delivery (COD)", "Store Pickup (Pay Offline)"):
        return jsonify(
            {"error": "Payment method must be UPI QR Code or Cash on Delivery (COD)."}
        ), 400

    if payment_method == "Store Pickup (Pay Offline)":
        if not delivery_address:
            delivery_address = "ArdhSanik Canteen — Offline Store Pickup"
        if not upi_utr:
            upi_utr = "OFFLINE-STORE-PICKUP"
        order_status = "Booked (Offline Store Pickup)"
    elif payment_method == "Cash on Delivery (COD)":
        if not upi_utr:
            upi_utr = "COD-PAY-ON-DELIVERY"
        order_status = "Confirmed (COD)"
    else:
        if len(upi_utr) < 6:
            return jsonify(
                {"error": "Please enter a valid UPI Transaction / UTR Reference ID (min 6 characters)."}
            ), 400
        order_status = "Confirmed (UPI)"

    if not customer_name or not customer_phone or not delivery_address:
        return jsonify(
            {"error": "Customer name, phone number, and delivery address are required."}
        ), 400

    if not isinstance(items, list) or len(items) == 0:
        return jsonify({"error": "Your cart is empty."}), 400

    conn = get_db()
    verified_items = []
    total_amount = 0.0

    for entry in items:
        pid = entry.get("product_id")
        qty = int(entry.get("qty", 0))
        if qty <= 0:
            continue
        row = conn.execute("SELECT * FROM products WHERE id = ?", (pid,)).fetchone()
        if not row:
            conn.close()
            return jsonify({"error": f"Product ID {pid} no longer exists."}), 400
        avail_qty = int(row["stock_qty"] if row["stock_qty"] is not None else 20) if "stock_qty" in row.keys() else 20
        if not row["in_stock"] or avail_qty <= 0:
            conn.close()
            return jsonify(
                {
                    "error": f"{row['name']} is currently out of stock ({row['availability_note']})."
                }
            ), 400
        if qty > avail_qty:
            conn.close()
            return jsonify(
                {"error": f"Only {avail_qty} left in stock for {row['name']}."}
            ), 400
        disc = float(row["discount_percent"] or 0) if "discount_percent" in row.keys() else 0.0
        unit_price = compute_buyer_price(row["rate"], disc)
        line_total = round(unit_price * qty, 2)
        total_amount += line_total
        verified_items.append(
            {
                "product_id": row["id"],
                "name": row["name"],
                "unit": row["unit"],
                "rate": unit_price,
                "original_rate": float(row["rate"]),
                "discount_percent": disc,
                "qty": qty,
                "line_total": line_total,
            }
        )

    if not verified_items:
        conn.close()
        return jsonify({"error": "No valid items in order."}), 400

    total_amount = round(total_amount, 2)
    now = datetime.now().isoformat(timespec="seconds")

    fixed_id = ensure_customer_fixed_order_id(conn, logged_phone)
    cnt_row = conn.execute(
        "SELECT COUNT(*) FROM orders WHERE customer_phone = ?", (logged_phone,)
    ).fetchone()
    existing_cnt = int(cnt_row[0]) if cnt_row else 0
    if not fixed_id:
        cur = conn.execute("SELECT COALESCE(MAX(id), 0) + 1001 FROM orders")
        fixed_id = f"ASC-{cur.fetchone()[0]}"
    order_code = fixed_id if existing_cnt == 0 else f"{fixed_id}-{existing_cnt + 1}"
    # Ensure uniqueness if an earlier order with same suffix was deleted
    while conn.execute("SELECT 1 FROM orders WHERE order_code = ?", (order_code,)).fetchone():
        existing_cnt += 1
        order_code = f"{fixed_id}-{existing_cnt + 1}"

    conn.execute(
        """
        INSERT INTO orders
        (order_code, customer_name, customer_phone, delivery_address, delivery_lat, delivery_lng, location_label, items_json, total_amount, payment_method, upi_utr, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            order_code,
            customer_name,
            customer_phone,
            delivery_address,
            delivery_lat,
            delivery_lng,
            location_label,
            json.dumps(verified_items),
            total_amount,
            payment_method,
            upi_utr,
            order_status,
            now,
        ),
    )
    conn.execute(
        """
        UPDATE customers
        SET name = ?, address = ?, lat = ?, lng = ?, location_label = ?, updated_at = ?
        WHERE phone = ?
        """,
        (customer_name, delivery_address, delivery_lat, delivery_lng, location_label, now, logged_phone),
    )
    for it in verified_items:
        p_row = conn.execute("SELECT stock_qty FROM products WHERE id = ?", (it["product_id"],)).fetchone()
        cur_qty = int(p_row["stock_qty"] if p_row and p_row["stock_qty"] is not None else 20)
        new_qty = max(0, cur_qty - int(it["qty"]))
        new_in_stock = 1 if new_qty > 0 else 0
        if new_qty == 0:
            conn.execute(
                "UPDATE products SET stock_qty = 0, in_stock = 0, availability_note = 'Currently out of stock', updated_at = ? WHERE id = ?",
                (now, it["product_id"]),
            )
        else:
            conn.execute(
                "UPDATE products SET stock_qty = ?, in_stock = ?, updated_at = ? WHERE id = ?",
                (new_qty, new_in_stock, now, it["product_id"]),
            )
    conn.commit()
    settings = get_store_settings(conn)
    conn.close()

    return (
        jsonify(
            {
                "order_code": order_code,
                "fixed_order_id": fixed_id,
                "customer_name": customer_name,
                "customer_phone": customer_phone,
                "delivery_address": delivery_address,
                "delivery_lat": delivery_lat,
                "delivery_lng": delivery_lng,
                "location_label": location_label,
                "items": verified_items,
                "total_amount": total_amount,
                "payment_method": payment_method,
                "upi_utr": upi_utr,
                "paid_to_upi": settings["bhim_upi_id"],
                "status": order_status,
                "created_at": now,
            }
        ),
        201,
    )


@app.route("/api/orders/track", methods=["GET"])
def track_orders():
    logged_phone = _normalize_phone(session.get("customer_phone"))
    if len(logged_phone) != 10:
        return jsonify({"error": "Please login with your mobile number to view your order details."}), 401

    q = (request.args.get("q") or "").strip()
    if not q:
        return jsonify({"orders": []})
    conn = get_db()
    rows = conn.execute(
        """
        SELECT * FROM orders
        WHERE customer_phone = ? AND (order_code = ? OR order_code LIKE ? OR customer_phone = ?)
        ORDER BY id DESC
        """,
        (logged_phone, q.upper(), f"{q.upper()}-%", _normalize_phone(q) or q),
    ).fetchall()
    conn.close()
    orders = []
    for r in rows:
        orders.append(
            {
                "id": r["id"],
                "order_code": r["order_code"],
                "customer_name": r["customer_name"],
                "customer_phone": r["customer_phone"],
                "delivery_address": r["delivery_address"],
                "delivery_lat": r["delivery_lat"],
                "delivery_lng": r["delivery_lng"],
                "location_label": r["location_label"],
                "items": json.loads(r["items_json"]),
                "total_amount": r["total_amount"],
                "payment_method": r["payment_method"],
                "upi_utr": r["upi_utr"],
                "status": r["status"],
                "owner_note": r["owner_note"],
                "created_at": r["created_at"],
            }
        )
    return jsonify({"orders": orders})


@app.route("/api/orders/history", methods=["GET"])
def customer_order_history():
    phone = _normalize_phone(session.get("customer_phone"))
    if len(phone) != 10:
        return jsonify({"error": "Please login with your mobile number to view order history."}), 401

    conn = get_db()
    fixed_id = ensure_customer_fixed_order_id(conn, phone)
    rows = conn.execute(
        "SELECT * FROM orders WHERE customer_phone = ? ORDER BY id DESC",
        (phone,),
    ).fetchall()
    conn.close()

    orders = []
    total_items_bought = 0
    total_spent = 0.0
    for r in rows:
        items = json.loads(r["items_json"])
        for it in items:
            total_items_bought += int(it.get("qty", 0))
        total_spent += float(r["total_amount"] or 0)
        orders.append(
            {
                "id": r["id"],
                "order_code": r["order_code"],
                "customer_name": r["customer_name"],
                "customer_phone": r["customer_phone"],
                "delivery_address": r["delivery_address"],
                "location_label": r["location_label"],
                "items": items,
                "total_amount": r["total_amount"],
                "payment_method": r["payment_method"],
                "upi_utr": r["upi_utr"],
                "status": r["status"],
                "owner_note": r["owner_note"],
                "created_at": r["created_at"],
            }
        )

    return jsonify(
        {
            "phone": phone,
            "fixed_order_id": fixed_id,
            "total_orders": len(orders),
            "total_items_bought": total_items_bought,
            "total_spent": round(total_spent, 2),
            "orders": orders,
        }
    )


@app.route("/api/owner/orders", methods=["GET"])
@owner_required
def owner_orders():
    conn = get_db()
    rows = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()
    conn.close()
    orders = []
    for r in rows:
        orders.append(
            {
                "id": r["id"],
                "order_code": r["order_code"],
                "customer_name": r["customer_name"],
                "customer_phone": r["customer_phone"],
                "delivery_address": r["delivery_address"],
                "delivery_lat": r["delivery_lat"],
                "delivery_lng": r["delivery_lng"],
                "location_label": r["location_label"],
                "items": json.loads(r["items_json"]),
                "total_amount": r["total_amount"],
                "payment_method": r["payment_method"],
                "upi_utr": r["upi_utr"],
                "status": r["status"],
                "owner_note": r["owner_note"],
                "created_at": r["created_at"],
            }
        )
    return jsonify({"orders": orders})


@app.route("/api/owner/orders/<int:order_id>", methods=["PUT"])
@owner_required
def update_order_details(order_id):
    conn = get_db()
    existing = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    if not existing:
        conn.close()
        return jsonify({"error": "Order not found."}), 404

    data = request.get_json(silent=True) or {}
    status = str(data.get("status", existing["status"])).strip() or existing["status"]
    customer_name = str(data.get("customer_name", existing["customer_name"])).strip() or existing["customer_name"]
    customer_phone = str(data.get("customer_phone", existing["customer_phone"])).strip() or existing["customer_phone"]
    delivery_address = str(data.get("delivery_address", existing["delivery_address"])).strip() or existing["delivery_address"]
    upi_utr = str(data.get("upi_utr", existing["upi_utr"])).strip() or existing["upi_utr"]
    owner_note = str(data.get("owner_note", existing["owner_note"])).strip()

    conn.execute(
        """
        UPDATE orders
        SET status = ?, customer_name = ?, customer_phone = ?, delivery_address = ?, upi_utr = ?, owner_note = ?
        WHERE id = ?
        """,
        (status, customer_name, customer_phone, delivery_address, upi_utr, owner_note, order_id),
    )
    conn.commit()
    r = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    conn.close()
    return jsonify(
        {
            "ok": True,
            "order": {
                "id": r["id"],
                "order_code": r["order_code"],
                "customer_name": r["customer_name"],
                "customer_phone": r["customer_phone"],
                "delivery_address": r["delivery_address"],
                "delivery_lat": r["delivery_lat"],
                "delivery_lng": r["delivery_lng"],
                "location_label": r["location_label"],
                "items": json.loads(r["items_json"]),
                "total_amount": r["total_amount"],
                "payment_method": r["payment_method"],
                "upi_utr": r["upi_utr"],
                "status": r["status"],
                "owner_note": r["owner_note"],
                "created_at": r["created_at"],
            },
        }
    )


@app.route("/api/owner/orders/<int:order_id>", methods=["DELETE"])
@owner_required
def delete_owner_order(order_id):
    conn = get_db()
    cur = conn.execute("DELETE FROM orders WHERE id = ?", (order_id,))
    conn.commit()
    conn.close()
    if cur.rowcount == 0:
        return jsonify({"error": "Order not found."}), 404
    return jsonify({"ok": True, "deleted_id": order_id})


@app.route("/api/owner/orders/clear-delivered", methods=["DELETE"])
@owner_required
def clear_delivered_orders():
    conn = get_db()
    cur = conn.execute(
        "DELETE FROM orders WHERE status IN ('Delivered', 'Cancelled')"
    )
    conn.commit()
    deleted_count = cur.rowcount
    conn.close()
    return jsonify({"ok": True, "deleted_count": deleted_count})


@app.route("/api/owner/orders/clear-all", methods=["DELETE"])
@owner_required
def clear_all_orders():
    conn = get_db()
    cur = conn.execute("DELETE FROM orders")
    conn.commit()
    deleted_count = cur.rowcount
    conn.close()
    return jsonify({"ok": True, "deleted_count": deleted_count})


@app.route("/api/owner/customers/<phone>", methods=["DELETE"])
@owner_required
def delete_customer_details(phone):
    norm_phone = _normalize_phone(phone) or str(phone).strip()
    conn = get_db()
    cur = conn.execute("DELETE FROM customers WHERE phone = ?", (norm_phone,))
    conn.commit()
    deleted_count = cur.rowcount
    conn.close()
    return jsonify({"ok": True, "deleted_count": deleted_count, "phone": norm_phone})


@app.route("/api/owner/customers/clear-all", methods=["DELETE"])
@owner_required
def clear_all_customers():
    conn = get_db()
    del_orders = conn.execute("DELETE FROM orders").rowcount
    del_customers = conn.execute("DELETE FROM customers").rowcount
    if USE_POSTGRES:
        conn.execute("ALTER SEQUENCE customers_id_seq RESTART WITH 1")
        conn.execute("ALTER SEQUENCE orders_id_seq RESTART WITH 1")
    else:
        conn.execute("DELETE FROM sqlite_sequence WHERE name IN ('customers', 'orders')")
    conn.commit()
    conn.close()
    return jsonify(
        {
            "ok": True,
            "deleted_count": del_customers,
            "deleted_orders": del_orders,
            "deleted_customers": del_customers,
        }
    )


@app.route("/api/bhim-upi-link", methods=["GET"])
def bhim_upi_link():
    amount = request.args.get("amount", "0")
    note = request.args.get("note", "ArdhSanik Canteen Grocery Order")
    conn = get_db()
    settings = get_store_settings(conn)
    conn.close()
    pa = quote(settings["bhim_upi_id"])
    pn = quote(settings["upi_payee_name"])
    tn = quote(note)
    upi_uri = f"upi://pay?pa={pa}&pn={pn}&am={amount}&cu=INR&tn={tn}"
    bhim_uri = f"bhim://upi/pay?pa={pa}&pn={pn}&am={amount}&cu=INR&tn={tn}"
    return jsonify(
        {
            "bhim_upi_id": settings["bhim_upi_id"],
            "upi_uri": upi_uri,
            "bhim_uri": bhim_uri,
        }
    )


@app.route("/api/owner/migrate-from-url", methods=["POST"])
@owner_required
def migrate_from_source_db():
    data = request.get_json(silent=True) or {}
    source_url = str(data.get("source_url", "")).strip()
    if source_url.startswith("postgres://"):
        source_url = "postgresql://" + source_url[len("postgres://"):]
    if not source_url.startswith("postgresql://"):
        return jsonify({"error": "Please enter a valid postgresql:// connection URL from Neon."}), 400

    try:
        import psycopg2
        import psycopg2.extras
        src_conn = psycopg2.connect(source_url, connect_timeout=10)
        src_cur = src_conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    except Exception as exc:
        return jsonify({"error": f"Could not connect to Neon database: {exc}"}), 400

    imported = {"products": 0, "customers": 0, "orders": 0}
    try:
        dst = get_db()
        existing_names = {
            (r["name"] or "").strip().lower()
            for r in dst.execute("SELECT name FROM products").fetchall()
        }

        src_cur.execute("SELECT * FROM products ORDER BY id ASC")
        for p in src_cur.fetchall():
            pname = (p.get("name") or "").strip()
            if not pname or pname.lower() in existing_names:
                continue
            dst.execute(
                """
                INSERT INTO products
                (name, brand, category, unit, rate, discount_percent, in_stock, availability_note, image_emoji, image_url, description, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    pname,
                    p.get("brand") or "Local",
                    p.get("category") or "General",
                    p.get("unit") or "1 pc",
                    float(p.get("rate") or 0),
                    float(p.get("discount_percent") or 0),
                    int(p.get("in_stock") if p.get("in_stock") is not None else 1),
                    p.get("availability_note") or "Available now",
                    p.get("image_emoji") or "🛒",
                    p.get("image_url") or "",
                    p.get("description") or "",
                    p.get("created_at") or datetime.now().isoformat(timespec="seconds"),
                    p.get("updated_at") or datetime.now().isoformat(timespec="seconds"),
                ),
            )
            existing_names.add(pname.lower())
            imported["products"] += 1

        existing_phones = {
            r["phone"] for r in dst.execute("SELECT phone FROM customers").fetchall()
        }
        try:
            src_cur.execute("SELECT * FROM customers ORDER BY id ASC")
            for c in src_cur.fetchall():
                ph = (c.get("phone") or "").strip()
                if not ph or ph in existing_phones:
                    continue
                dst.execute(
                    """
                    INSERT INTO customers (phone, name, address, lat, lng, location_label, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ph,
                        c.get("name") or "",
                        c.get("address") or "",
                        c.get("lat") or "",
                        c.get("lng") or "",
                        c.get("location_label") or "",
                        c.get("created_at") or datetime.now().isoformat(timespec="seconds"),
                        c.get("updated_at") or datetime.now().isoformat(timespec="seconds"),
                    ),
                )
                existing_phones.add(ph)
                imported["customers"] += 1
        except Exception:
            pass

        existing_codes = {
            r["order_code"] for r in dst.execute("SELECT order_code FROM orders").fetchall()
        }
        try:
            src_cur.execute("SELECT * FROM orders ORDER BY id ASC")
            for o in src_cur.fetchall():
                oc = (o.get("order_code") or "").strip()
                if not oc or oc in existing_codes:
                    continue
                dst.execute(
                    """
                    INSERT INTO orders
                    (order_code, customer_name, customer_phone, delivery_address, delivery_lat, delivery_lng, location_label, items_json, total_amount, payment_method, upi_utr, status, owner_note, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        oc,
                        o.get("customer_name") or "",
                        o.get("customer_phone") or "",
                        o.get("delivery_address") or "",
                        o.get("delivery_lat") or "",
                        o.get("delivery_lng") or "",
                        o.get("location_label") or "",
                        o.get("items_json") or "[]",
                        float(o.get("total_amount") or 0),
                        o.get("payment_method") or "UPI QR Code",
                        o.get("upi_utr") or "",
                        o.get("status") or "Confirmed (UPI)",
                        o.get("owner_note") or "",
                        o.get("created_at") or datetime.now().isoformat(timespec="seconds"),
                    ),
                )
                existing_codes.add(oc)
                imported["orders"] += 1
        except Exception:
            pass

        dst.commit()
        dst.close()
    finally:
        src_conn.close()

    return jsonify({"ok": True, "imported": imported})


# Initialize DB on module import so serverless platforms (e.g. Vercel) work on cold starts
INIT_DB_ERROR = ""
try:
    init_db()
except Exception as exc:
    INIT_DB_ERROR = str(exc)
    if USE_POSTGRES:
        USE_POSTGRES = False
        try:
            init_db()
        except Exception as exc2:
            INIT_DB_ERROR += f" | SQLite fallback error: {exc2}"

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
