const ownerState = {
  products: [],
  orders: [],
  storeInfo: {},
  knownOrderIds: null,
  unreadOrders: 0,
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const toast = $("toast");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => toast.classList.add("hidden"), 2800);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatINR(amount) {
  return `₹${Number(amount || 0).toFixed(2)}`;
}

function switchTab(tabName) {
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tabName);
  });
  document.querySelectorAll(".tab-content").forEach((c) => c.classList.add("hidden"));
  $(`tab-${tabName}`).classList.remove("hidden");
}

async function checkAuth() {
  const res = await fetch("/api/owner/status");
  const data = await res.json();
  if (data.is_owner) {
    showDashboard();
  } else {
    $("ownerLoginView").classList.remove("hidden");
    $("ownerDashboardView").classList.add("hidden");
  }
}

async function showDashboard() {
  $("ownerLoginView").classList.add("hidden");
  $("ownerDashboardView").classList.remove("hidden");
  await Promise.all([loadDbStatus(), loadStoreInfo(), loadProducts(), loadOrders()]);
}

async function loadDbStatus() {
  const badge = $("dbStatusBadge");
  if (!badge) return;
  try {
    const res = await fetch("/api/db-status", { cache: "no-store" });
    const data = await res.json();
    if (data.persistent) {
      badge.textContent = `🟢 ${data.engine.toUpperCase()} (Permanent)`;
      badge.style.background = "var(--green-dark)";
    } else {
      badge.textContent = "🔴 Temporary /tmp SQLite (Add DATABASE_URL in Vercel)";
      badge.style.background = "var(--danger)";
    }
  } catch (_) {
    badge.textContent = "DB Status Unknown";
  }
}

async function loadStoreInfo() {
  const res = await fetch("/api/store-info");
  if (res.ok) {
    ownerState.storeInfo = await res.json();
    $("settingUpiId").value = ownerState.storeInfo.bhim_upi_id || "";
  }
}

async function loadProducts() {
  const res = await fetch(`/api/products?_t=${Date.now()}`, { cache: "no-store" });
  const data = await res.json();
  ownerState.products = data.products || [];
  renderProductsTable();
  renderStockCountTable();
}

function playOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.26);
    });
  } catch (_) {}
}

function dismissNewOrderAlert() {
  $("newOrderAlert").classList.add("hidden");
  ownerState.unreadOrders = 0;
  $("ordersBadge").classList.add("hidden");
}

async function loadOrders() {
  const res = await fetch(`/api/owner/orders?_t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) return;
  const data = await res.json();
  const nextOrders = data.orders || [];

  if (ownerState.knownOrderIds === null) {
    ownerState.knownOrderIds = new Set(nextOrders.map((o) => o.id));
  } else {
    const newlyArrived = nextOrders.filter((o) => !ownerState.knownOrderIds.has(o.id));
    if (newlyArrived.length > 0) {
      newlyArrived.forEach((o) => ownerState.knownOrderIds.add(o.id));
      ownerState.unreadOrders += newlyArrived.length;
      const latest = newlyArrived[0];
      $("newOrderAlertText").innerHTML = `🔔 <strong>New Order ${escapeHtml(latest.order_code)}</strong> from ${escapeHtml(latest.customer_name)} (${escapeHtml(latest.customer_phone)}) — ${formatINR(latest.total_amount)} via ${escapeHtml(latest.payment_method)}!`;
      $("newOrderAlert").classList.remove("hidden");
      $("ordersBadge").textContent = `${ownerState.unreadOrders} New`;
      $("ordersBadge").classList.remove("hidden");
      playOrderChime();
      showToast(`🔔 New Order ${latest.order_code} received!`);
    }
  }

  ownerState.orders = nextOrders;
  renderOrdersList();
  renderTransactionsTable();
}

function compressImageFile(file, maxDim = 800, quality = 0.8) {
  return new Promise((resolve) => {
    if (!file.type || !file.type.startsWith("image/") || file.size <= 350 * 1024) {
      resolve(file);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const baseName = (file.name || "product").replace(/\.[^.]+$/, "");
          resolve(new File([blob], `${baseName}.jpg`, { type: "image/jpeg" }));
        },
        "image/jpeg",
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

async function uploadPhotoFile(file) {
  const compressed = await compressImageFile(file);
  const formData = new FormData();
  formData.append("photo", compressed);
  const res = await fetch("/api/owner/upload-photo", {
    method: "POST",
    body: formData,
  });
  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch (_) {
    if (res.status === 413 || rawText.includes("Request Entity Too Large")) {
      throw new Error("Photo is too large (max 4 MB). Please pick a smaller image.");
    }
    throw new Error(rawText || "Photo upload failed");
  }
  if (!res.ok) throw new Error(data.error || "Photo upload failed");
  return data.image_url;
}

async function uploadRowPhoto(productId, inputEl) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  try {
    const image_url = await uploadPhotoFile(file);
    const res = await fetch(`/api/products/${productId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image_url }),
    });
    if (res.ok) {
      await loadProducts();
      showToast("Product photo uploaded & saved!");
    }
  } catch (err) {
    showToast(err.message);
  }
}

function renderProductsTable() {
  const filter = ($("adminSearch").value || "").toLowerCase();
  const rows = ownerState.products
    .filter(
      (p) =>
        p.name.toLowerCase().includes(filter) ||
        p.category.toLowerCase().includes(filter) ||
        p.brand.toLowerCase().includes(filter)
    )
    .sort((a, b) => {
      const qa = Number(a.stock_qty ?? (a.in_stock ? 20 : 0));
      const qb = Number(b.stock_qty ?? (b.in_stock ? 20 : 0));
      if (qa !== qb) return qa - qb;
      return a.name.localeCompare(b.name);
    });

  const outCnt = ownerState.products.filter((p) => !p.in_stock || Number(p.stock_qty ?? 0) === 0).length;
  const lowCnt = ownerState.products.filter((p) => {
    const q = Number(p.stock_qty ?? 0);
    return p.in_stock && q > 0 && q <= 5;
  }).length;
  const pill = $("stockSummaryPill");
  if (pill) {
    pill.textContent = `Out of Stock: ${outCnt} | Low Stock (≤5): ${lowCnt}`;
  }

  $("adminProductRows").innerHTML = rows
    .map(
      (p) => {
        const qty = Number(p.stock_qty ?? (p.in_stock ? 20 : 0));
        const rowBg = qty === 0 ? "background:#fef2f2;" : qty <= 5 ? "background:#fff7ed;" : "";
        return `
      <tr style="${rowBg}">
        <td>
          ${
            p.image_url
              ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="admin-thumb" />`
              : `<div style="font-size:1.4rem; margin-bottom:4px;">${escapeHtml(p.image_emoji || "🛒")}</div>`
          }
          <label class="upload-mini-label">
            📷 Photo
            <input type="file" accept="image/*" onchange="uploadRowPhoto(${p.id}, this)" />
          </label>
        </td>
        <td>
          <input type="text" class="inline-input" style="width:155px; margin-bottom:4px; font-weight:600;" id="name-${p.id}" value="${escapeHtml(p.name)}" oninput="scheduleAutoSaveProduct(${p.id})" onchange="saveProductRow(${p.id}, true)" /><br/>
          <input type="text" class="inline-input" style="width:100px; font-size:0.78rem;" id="unit-${p.id}" value="${escapeHtml(p.unit)}" oninput="scheduleAutoSaveProduct(${p.id})" onchange="saveProductRow(${p.id}, true)" />
        </td>
        <td>${escapeHtml(p.category)}</td>
        <td>
          <input type="number" step="0.01" min="1" class="inline-input inline-rate" id="rate-${p.id}" value="${p.rate}" oninput="updateRowBuyerPreview(${p.id}); scheduleAutoSaveProduct(${p.id})" onchange="saveProductRow(${p.id}, true)" />
        </td>
        <td>
          <input type="number" step="1" min="0" max="99" class="inline-input" style="width:70px;" id="disc-${p.id}" value="${p.discount_percent || 0}" oninput="updateRowBuyerPreview(${p.id}); scheduleAutoSaveProduct(${p.id})" onchange="saveProductRow(${p.id}, true)" />
        </td>
        <td>
          <strong id="buyer-${p.id}" style="color:var(--green-dark);">${formatINR(p.buyer_price ?? p.rate)}</strong>
        </td>
        <td>
          <input type="number" step="1" min="0" class="inline-input" style="width:72px; font-weight:700; color:${qty === 0 ? "var(--danger)" : qty <= 5 ? "var(--orange-dark)" : "var(--green-dark)"};" id="qty-${p.id}" value="${qty}" oninput="scheduleAutoSaveProduct(${p.id})" onchange="saveProductRow(${p.id}, true)" />
        </td>
        <td>
          <select class="inline-input" id="stock-${p.id}" onchange="saveProductRow(${p.id}, true)">
            <option value="true" ${p.in_stock ? "selected" : ""}>In Stock</option>
            <option value="false" ${!p.in_stock ? "selected" : ""}>Out of Stock</option>
          </select>
        </td>
        <td>
          <input type="text" class="inline-input inline-note" id="note-${p.id}" value="${escapeHtml(p.availability_note)}" placeholder="When available..." oninput="scheduleAutoSaveProduct(${p.id})" onchange="saveProductRow(${p.id}, true)" />
        </td>
        <td>
          <div style="display:flex; gap:6px;">
            <button class="btn btn-green btn-sm" onclick="saveProductRow(${p.id}, false)">Save</button>
            <button class="btn btn-danger btn-sm" onclick="deleteProduct(${p.id})">Delete</button>
          </div>
          <small id="prod-saved-${p.id}" style="color:var(--green-dark); font-size:0.7rem;"></small>
        </td>
      </tr>
    `;
      }
    )
    .join("");
}

function renderStockCountTable() {
  const tbody = $("stockCountRows");
  const pill = $("stockCountSummaryPill");
  if (!tbody) return;

  const filter = ($("stockSearch")?.value || "").toLowerCase();
  const sorted = [...ownerState.products]
    .filter(
      (p) =>
        p.name.toLowerCase().includes(filter) ||
        p.category.toLowerCase().includes(filter) ||
        p.brand.toLowerCase().includes(filter)
    )
    .sort((a, b) => {
      const qa = Number(a.stock_qty ?? (a.in_stock ? 20 : 0));
      const qb = Number(b.stock_qty ?? (b.in_stock ? 20 : 0));
      if (qa !== qb) return qa - qb;
      return a.name.localeCompare(b.name);
    });

  const total = ownerState.products.length;
  const outCnt = ownerState.products.filter((p) => !p.in_stock || Number(p.stock_qty ?? 0) === 0).length;
  const lowCnt = ownerState.products.filter((p) => {
    const q = Number(p.stock_qty ?? 0);
    return p.in_stock && q > 0 && q <= 5;
  }).length;
  if (pill) {
    pill.textContent = `Total: ${total} | Out of Stock: ${outCnt} | Low Stock (≤5): ${lowCnt}`;
  }

  tbody.innerHTML = sorted
    .map((p) => {
      const qty = Number(p.stock_qty ?? (p.in_stock ? 20 : 0));
      const rowBg = qty === 0 ? "background:#fef2f2;" : qty <= 5 ? "background:#fff7ed;" : "";
      const statusHtml =
        qty === 0 || !p.in_stock
          ? `<span class="stock-badge out">Out of Stock (0)</span>`
          : qty <= 5
          ? `<span class="stock-badge" style="background:#ffedd5;color:#c2410c;border:1px solid #fed7aa;">Low Stock (${qty})</span>`
          : `<span class="stock-badge in">In Stock (${qty})</span>`;
      const thumb = p.image_url
        ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="admin-thumb" />`
        : `<span style="font-size:1.3rem;">${escapeHtml(p.image_emoji || "🛒")}</span>`;

      return `
        <tr style="${rowBg}">
          <td>${thumb}</td>
          <td><strong>${escapeHtml(p.name)}</strong><br/><small style="color:var(--text-muted);">${escapeHtml(p.unit)}</small></td>
          <td>${escapeHtml(p.category)}</td>
          <td>
            <input type="number" step="1" min="0" class="inline-input" style="width:82px; font-weight:700;" id="sc-qty-${p.id}" value="${qty}" onchange="updateStockCount(${p.id}, this.value)" />
          </td>
          <td>${statusHtml}</td>
          <td>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button type="button" class="btn btn-outline-green btn-sm" onclick="updateStockCount(${p.id}, ${qty + 10})">+10</button>
              <button type="button" class="btn btn-green btn-sm" onclick="updateStockCount(${p.id}, ${qty + 20})">+20</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

async function updateStockCount(productId, newQtyRaw) {
  const stock_qty = Math.max(0, parseInt(newQtyRaw, 10) || 0);
  const in_stock = stock_qty > 0;
  const availability_note = in_stock ? "Available now" : "Currently out of stock";
  const res = await fetch(`/api/products/${productId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stock_qty, in_stock, availability_note }),
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "Could not update stock count");
    return;
  }
  const idx = ownerState.products.findIndex((p) => p.id === productId);
  if (idx !== -1) ownerState.products[idx] = data;
  renderProductsTable();
  renderStockCountTable();
  showToast(`${data.name}: Stock Count updated to ${data.stock_qty}`);
}

function renderLiveEditedPreview(p) {
  const box = $("liveEditedPreview");
  if (!box || !p) return;
  const visual = p.image_url
    ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="product-thumb" />`
    : `<div class="product-emoji">${escapeHtml(p.image_emoji || "🛒")}</div>`;
  const stockBadge = p.in_stock
    ? `<span class="stock-badge in">● In Stock</span>`
    : `<span class="stock-badge out">✕ Out of Stock</span>`;
  const noteHtml =
    !p.in_stock || (p.availability_note && p.availability_note !== "Available now")
      ? `<div class="availability-note">🕒 ${escapeHtml(p.availability_note)}</div>`
      : "";

  const hasDisc = Number(p.discount_percent || 0) > 0;
  const buyerPrice = p.buyer_price ?? p.rate;
  const priceHtml = hasDisc
    ? `<span class="original-price">${formatINR(p.rate)}</span>
       <span class="discount-tag">${p.discount_percent}% OFF</span><br/>
       <span class="price">${formatINR(buyerPrice)}</span>`
    : `<span class="price">${formatINR(p.rate)}</span>`;

  box.innerHTML = `
    <article class="product-card ${p.in_stock ? "" : "out-of-stock"}" style="margin:0;">
      <div>
        <div class="card-top">${visual}${stockBadge}</div>
        <div class="product-meta">${escapeHtml(p.brand)} • ${escapeHtml(p.category)}</div>
        <h3 class="product-title">${escapeHtml(p.name)}</h3>
        ${noteHtml}
      </div>
      <div class="card-bottom">
        <div class="price-block">
          ${priceHtml}
          <span class="unit">per ${escapeHtml(p.unit)}</span>
        </div>
        <span class="stock-badge in">Updated ✓</span>
      </div>
    </article>
  `;
}

function updateRowBuyerPreview(id) {
  const rate = parseFloat($(`rate-${id}`)?.value || 0);
  const disc = Math.max(0, Math.min(99, parseFloat($(`disc-${id}`)?.value || 0) || 0));
  const buyer = Math.round(rate * (1 - disc / 100) * 100) / 100;
  const el = $(`buyer-${id}`);
  if (el && !isNaN(buyer)) el.textContent = formatINR(buyer);
}

const __prodTimers = {};
function scheduleAutoSaveProduct(id) {
  clearTimeout(__prodTimers[id]);
  __prodTimers[id] = setTimeout(() => saveProductRow(id, true), 450);
}

async function saveProductRow(id, isAuto = false) {
  const rateEl = $(`rate-${id}`);
  if (!rateEl) return;
  const rate = parseFloat(rateEl.value);
  if (isNaN(rate) || rate <= 0) return;

  const discount_percent = Math.max(0, Math.min(99, parseFloat($(`disc-${id}`)?.value || 0) || 0));
  const stock_qty = Math.max(0, parseInt($(`qty-${id}`)?.value || 0, 10) || 0);
  const name = ($(`name-${id}`)?.value || "").trim();
  const unit = ($(`unit-${id}`)?.value || "").trim();
  const in_stock = stock_qty === 0 ? false : $(`stock-${id}`).value === "true";
  const availability_note = $(`note-${id}`).value.trim();

  const res = await fetch(`/api/products/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, unit, rate, discount_percent, stock_qty, in_stock, availability_note }),
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "Update failed");
    return;
  }
  const idx = ownerState.products.findIndex((p) => p.id === id);
  if (idx !== -1) ownerState.products[idx] = data;
  const buyerEl = $(`buyer-${id}`);
  if (buyerEl) buyerEl.textContent = formatINR(data.buyer_price);
  const stockSel = $(`stock-${id}`);
  if (stockSel) stockSel.value = data.in_stock ? "true" : "false";
  renderLiveEditedPreview(data);
  renderStockCountTable();

  const badge = $(`prod-saved-${id}`);
  if (badge) badge.textContent = "✓ Saved to DB";
  if (!isAuto) showToast(`Saved ${data.name} to database`);
}

async function deleteProduct(id) {
  const res = await fetch(`/api/products/${id}`, { method: "DELETE" });
  if (res.ok) {
    await loadProducts();
    showToast("Product removed from database");
  }
}

async function removeAllOutOfStock() {
  const res = await fetch("/api/products/out-of-stock", { method: "DELETE" });
  const data = await res.json();
  if (res.ok) {
    await loadProducts();
    showToast(`Removed ${data.deleted_count} out-of-stock product(s)`);
  }
}

async function addNewProduct(e) {
  e.preventDefault();
  let image_url = $("newProdPhotoUrl").value.trim();
  const fileInput = $("newProdPhotoFile");
  if (fileInput.files && fileInput.files[0]) {
    try {
      image_url = await uploadPhotoFile(fileInput.files[0]);
    } catch (err) {
      showToast(err.message);
      return;
    }
  }

  const payload = {
    name: $("newProdName").value.trim(),
    brand: $("newProdBrand").value.trim() || "Local",
    category: $("newProdCategory").value.trim(),
    unit: $("newProdUnit").value.trim(),
    rate: parseFloat($("newProdRate").value),
    discount_percent: Math.max(0, Math.min(99, parseFloat($("newProdDiscount").value || 0) || 0)),
    stock_qty: Math.max(0, parseInt($("newProdQty").value || 0, 10) || 0),
    image_emoji: $("newProdEmoji").value.trim() || "🛒",
    image_url,
    in_stock: $("newProdStock").value === "true",
    availability_note: $("newProdNote").value.trim(),
    description: $("newProdDesc").value.trim(),
  };

  const res = await fetch("/api/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "Could not add product");
    return;
  }
  $("addProductForm").reset();
  $("newProdEmoji").value = "🛒";
  $("newProdPhotoPreview").innerHTML = "";
  $("newProdPhotoPreview").classList.add("hidden");
  await loadProducts();
  switchTab("manageProducts");
  showToast(`Added "${data.name}" to database!`);
}

function formatLocationHtml(o) {
  if (o.delivery_lat && o.delivery_lng) {
    const mapsUrl = `https://www.google.com/maps?q=${encodeURIComponent(o.delivery_lat)},${encodeURIComponent(o.delivery_lng)}`;
    return `<a href="${mapsUrl}" target="_blank" rel="noopener" style="color:var(--orange-dark); font-weight:600;">📍 View on Map (${escapeHtml(o.delivery_lat)}, ${escapeHtml(o.delivery_lng)})</a>${
      o.location_label ? ` — ${escapeHtml(o.location_label)}` : ""
    }`;
  }
  return o.location_label ? `📍 ${escapeHtml(o.location_label)}` : "📍 Not shared";
}

function renderOrdersList() {
  const container = $("ownerOrdersList");
  const q = ($("adminOrderSearch").value || "").trim().toLowerCase();
  const filtered = q
    ? ownerState.orders.filter(
        (o) =>
          o.order_code.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.customer_phone.toLowerCase().includes(q) ||
          o.upi_utr.toLowerCase().includes(q)
      )
    : ownerState.orders;

  if (!filtered.length) {
    container.innerHTML = `<p style="color:var(--text-muted);">No orders found.</p>`;
    return;
  }

  container.innerHTML = filtered
    .map(
      (o) => `
      <div class="order-card">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div>
            <strong>${escapeHtml(o.order_code)}</strong> — ${formatINR(o.total_amount)}
            <small style="color:var(--text-muted);">(${escapeHtml(o.created_at)})</small>
          </div>
          <span class="utr-code" id="ord-utr-badge-${o.id}">UTR: ${escapeHtml(o.upi_utr)}</span>
        </div>
        <p style="font-size:0.82rem; margin-top:6px;"><strong>Items:</strong> ${o.items.map((i) => `${escapeHtml(i.name)} × ${i.qty} (${formatINR(i.line_total)})`).join(", ")}</p>
        <p style="font-size:0.82rem; margin-top:4px;"><strong>Customer Location:</strong> ${formatLocationHtml(o)}</p>

        <div class="order-edit-grid">
          <div class="form-group" style="margin:0;">
            <label>Order Status</label>
            <select id="ord-status-${o.id}" class="inline-input" style="width:100%;" onchange="saveOrderEdits(${o.id}, true)">
              ${["Confirmed (UPI)", "Confirmed (COD)", "Booked (Offline Store Pickup)", "Ready for Store Pickup", "Confirmed (BHIM UPI)", "Packed", "Out for Delivery", "Delivered", "Cancelled"]
                .map((st) => `<option value="${st}" ${o.status === st ? "selected" : ""}>${st}</option>`)
                .join("")}
            </select>
          </div>
          <div class="form-group" style="margin:0;">
            <label>BHIM UTR / Transaction ID</label>
            <input type="text" id="ord-utr-${o.id}" class="inline-input" style="width:100%;" value="${escapeHtml(o.upi_utr)}" oninput="scheduleAutoSaveOrder(${o.id})" onchange="saveOrderEdits(${o.id}, true)" />
          </div>
          <div class="form-group" style="margin:0;">
            <label>Customer Name</label>
            <input type="text" id="ord-name-${o.id}" class="inline-input" style="width:100%;" value="${escapeHtml(o.customer_name)}" oninput="scheduleAutoSaveOrder(${o.id})" onchange="saveOrderEdits(${o.id}, true)" />
          </div>
          <div class="form-group" style="margin:0;">
            <label>Customer Phone</label>
            <input type="text" id="ord-phone-${o.id}" class="inline-input" style="width:100%;" value="${escapeHtml(o.customer_phone)}" oninput="scheduleAutoSaveOrder(${o.id})" onchange="saveOrderEdits(${o.id}, true)" />
          </div>
          <div class="form-group" style="margin:0;">
            <label>Delivery Address</label>
            <input type="text" id="ord-addr-${o.id}" class="inline-input" style="width:100%;" value="${escapeHtml(o.delivery_address)}" oninput="scheduleAutoSaveOrder(${o.id})" onchange="saveOrderEdits(${o.id}, true)" />
          </div>
          <div class="form-group" style="margin:0;">
            <label>Owner Note</label>
            <input type="text" id="ord-note-${o.id}" class="inline-input" style="width:100%;" value="${escapeHtml(o.owner_note || "")}" placeholder="Optional note" oninput="scheduleAutoSaveOrder(${o.id})" onchange="saveOrderEdits(${o.id}, true)" />
          </div>
        </div>
        <div style="margin-top:10px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <small id="ord-saved-${o.id}" style="color:var(--green-dark); font-size:0.78rem;"></small>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn btn-outline-green btn-sm" onclick="printOrderBill(${o.id})">🖨️ Print Bill</button>
            <button class="btn btn-green btn-sm" onclick="saveOrderEdits(${o.id}, false)">💾 Save Order Changes</button>
            <button class="btn btn-outline-orange btn-sm" onclick="deleteCustomerDetails('${escapeHtml(o.customer_phone)}')">🧹 Delete Customer Data</button>
            <button class="btn btn-danger btn-sm" onclick="deleteOwnerOrder(${o.id}, '${escapeHtml(o.order_code)}')">🗑️ Delete Order</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");
}

const __ordTimers = {};
function scheduleAutoSaveOrder(orderId) {
  clearTimeout(__ordTimers[orderId]);
  __ordTimers[orderId] = setTimeout(() => saveOrderEdits(orderId, true), 450);
}

async function saveOrderEdits(orderId, isAuto = false) {
  const statusEl = $(`ord-status-${orderId}`);
  if (!statusEl) return;
  const payload = {
    status: statusEl.value,
    upi_utr: $(`ord-utr-${orderId}`).value.trim(),
    customer_name: $(`ord-name-${orderId}`).value.trim(),
    customer_phone: $(`ord-phone-${orderId}`).value.trim(),
    delivery_address: $(`ord-addr-${orderId}`).value.trim(),
    owner_note: $(`ord-note-${orderId}`).value.trim(),
  };
  const res = await fetch(`/api/owner/orders/${orderId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "Could not update order");
    return;
  }
  const idx = ownerState.orders.findIndex((o) => o.id === orderId);
  if (idx !== -1) ownerState.orders[idx] = data.order;
  renderTransactionsTable();

  const badge = $(`ord-utr-badge-${orderId}`);
  if (badge) badge.textContent = `UTR: ${data.order.upi_utr}`;
  const saved = $(`ord-saved-${orderId}`);
  if (saved) saved.textContent = "✓ Automatically saved to database";
  if (!isAuto) showToast(`Order ${data.order.order_code} saved!`);
}

function renderTransactionsTable() {
  const tbody = $("transactionsRows");
  const pill = $("txSummaryPill");
  const q = ($("txSearch").value || "").trim().toLowerCase();

  const filtered = q
    ? ownerState.orders.filter(
        (o) =>
          o.upi_utr.toLowerCase().includes(q) ||
          o.order_code.toLowerCase().includes(q) ||
          o.customer_phone.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q)
      )
    : ownerState.orders;

  const totalSum = filtered.reduce((s, o) => s + Number(o.total_amount || 0), 0);
  pill.textContent = `Total: ${formatINR(totalSum)} (${filtered.length} txn${filtered.length === 1 ? "" : "s"})`;

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:20px;">No transactions found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (o) => `
      <tr>
        <td>
          <span class="utr-code">${escapeHtml(o.upi_utr)}</span><br/>
          <small style="color:var(--text-muted);">${escapeHtml(o.payment_method)}</small>
        </td>
        <td>
          <strong>${escapeHtml(o.order_code)}</strong><br/>
          <small style="color:var(--text-muted);">${escapeHtml(o.created_at)}</small>
        </td>
        <td>
          <strong>${escapeHtml(o.customer_name)}</strong> (${escapeHtml(o.customer_phone)})<br/>
          <small style="color:var(--text-muted);">${escapeHtml(o.delivery_address)}</small><br/>
          <small>${formatLocationHtml(o)}</small>
        </td>
        <td>
          ${o.items.map((i) => `${escapeHtml(i.name)} × ${i.qty} (${formatINR(i.line_total)})`).join("<br/>")}
        </td>
        <td><strong style="color:var(--green-dark);">${formatINR(o.total_amount)}</strong></td>
        <td><span class="stock-badge in">${escapeHtml(o.status)}</span></td>
        <td>
          <div style="display:flex; flex-direction:column; gap:4px;">
            <button class="btn btn-outline-green btn-sm" onclick="printOrderBill(${o.id})">🖨️ Print Bill</button>
            <button class="btn btn-danger btn-sm" onclick="deleteOwnerOrder(${o.id}, '${escapeHtml(o.order_code)}')">🗑️ Delete Order</button>
            <button class="btn btn-outline-orange btn-sm" onclick="deleteCustomerDetails('${escapeHtml(o.customer_phone)}')">🧹 Delete Customer</button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");
}

async function deleteCustomerDetails(phone) {
  if (!confirm(`Delete saved customer profile & location data for ${phone} from database?`)) return;
  const res = await fetch(`/api/owner/customers/${encodeURIComponent(phone)}`, { method: "DELETE" });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "Could not delete customer data");
    return;
  }
  showToast(`Deleted customer details for ${phone} (${data.deleted_count} record)`);
}

async function clearAllCustomers() {
  if (!confirm("⚠️ Delete ALL saved customer details (names, phones, addresses, locations) from database to free storage?")) return;
  const res = await fetch("/api/owner/customers/clear-all", { method: "DELETE" });
  const data = await res.json();
  if (res.ok) {
    showToast(`Cleared ${data.deleted_count} customer record(s) from database`);
  }
}

function exportOrdersCsv() {
  const orders = ownerState.orders || [];
  if (!orders.length) {
    showToast("No orders available to download.");
    return;
  }
  const csvEscape = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const headers = [
    "Order ID",
    "Date",
    "Customer Name",
    "Phone",
    "Delivery Address",
    "Location",
    "Items",
    "Total Amount (INR)",
    "Payment Method",
    "UPI UTR / Ref",
    "Status",
    "Owner Note",
  ];
  const rows = orders.map((o) => [
    o.order_code,
    o.created_at,
    o.customer_name,
    o.customer_phone,
    o.delivery_address,
    o.delivery_lat && o.delivery_lng ? `${o.delivery_lat}, ${o.delivery_lng} (${o.location_label || ""})` : (o.location_label || ""),
    o.items.map((i) => `${i.name} x ${i.qty} (Rs.${i.line_total})`).join("; "),
    o.total_amount,
    o.payment_method,
    o.upi_utr,
    o.status,
    o.owner_note || "",
  ]);
  const csv = [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ArdhSanik_Orders_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`Downloaded ${orders.length} order(s) to CSV!`);
}

function printOrderBill(orderId) {
  const o = (ownerState.orders || []).find((x) => x.id === orderId);
  if (!o) return;
  const rowsHtml = o.items
    .map(
      (i, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(i.name)} (${escapeHtml(i.unit || "")})</td>
        <td style="text-align:right;">${formatINR(i.rate)}</td>
        <td style="text-align:center;">${i.qty}</td>
        <td style="text-align:right;"><strong>${formatINR(i.line_total)}</strong></td>
      </tr>`
    )
    .join("");

  const billHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Bill - ${escapeHtml(o.order_code)} | ArdhSanik Canteen</title>
  <style>
    body { font-family: Arial, sans-serif; color: #1e293b; padding: 24px; max-width: 720px; margin: 0 auto; }
    .hdr { text-align: center; border-bottom: 2px solid #f97316; padding-bottom: 12px; margin-bottom: 16px; }
    .hdr h1 { margin: 0; color: #15803d; font-size: 24px; }
    .hdr p { margin: 4px 0; font-size: 13px; color: #475569; }
    .meta { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 16px; font-size: 13px; background: #f8fafc; padding: 12px; border-radius: 8px; border: 1px solid #e2e8f0; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f0fdf4; color: #15803d; }
    .total-box { text-align: right; font-size: 18px; font-weight: bold; color: #15803d; margin-bottom: 18px; }
    .ftr { text-align: center; font-size: 12px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
    .no-print { margin-bottom: 14px; text-align: right; }
    @page { margin: 0; }
    @media print { .no-print { display: none; } body { padding: 14mm; } }
  </style>
</head>
<body>
  <div class="no-print">
    <button onclick="window.print()" style="background:#f97316;color:#fff;border:none;padding:8px 16px;border-radius:6px;font-weight:bold;cursor:pointer;">🖨️ Print Bill</button>
  </div>
  <div class="hdr">
    <h1>ArdhSanik Canteen</h1>
    <p>Owner: Arbind Gupta • Handler: Ayush Kumar Gupta • Helpline: 9006395087</p>
    <p>UPI ID: ${escapeHtml(ownerState.storeInfo.bhim_upi_id || "Q012190686@ybl")}</p>
  </div>
  <div class="meta">
    <div>
      <strong>Bill / Order ID:</strong> ${escapeHtml(o.order_code)}<br/>
      <strong>Date:</strong> ${escapeHtml(o.created_at)}<br/>
      <strong>Status:</strong> ${escapeHtml(o.status)}
    </div>
    <div>
      <strong>Customer:</strong> ${escapeHtml(o.customer_name)} (${escapeHtml(o.customer_phone)})<br/>
      <strong>Address:</strong> ${escapeHtml(o.delivery_address)}<br/>
      <strong>Payment:</strong> ${escapeHtml(o.payment_method)} (Ref: ${escapeHtml(o.upi_utr)})
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Product</th>
        <th style="text-align:right;">Rate</th>
        <th style="text-align:center;">Qty</th>
        <th style="text-align:right;">Total</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="total-box">Grand Total: ${formatINR(o.total_amount)}</div>
  ${o.owner_note ? `<p style="font-size:13px;"><strong>Note:</strong> ${escapeHtml(o.owner_note)}</p>` : ""}
  <div class="ftr">
    Thank you for shopping at ArdhSanik Canteen! सेवा • सम्मान • विश्वास<br/>
    <strong style="color:#15803d;">Shop Online: ${escapeHtml(window.location.origin)}/</strong>
  </div>
</body>
</html>`;
  let frame = document.getElementById("printBillFrame");
  if (!frame) {
    frame = document.createElement("iframe");
    frame.id = "printBillFrame";
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;";
    document.body.appendChild(frame);
  }
  const fdoc = frame.contentWindow.document;
  fdoc.open();
  fdoc.write(billHtml);
  fdoc.close();
  setTimeout(() => {
    frame.contentWindow.focus();
    frame.contentWindow.print();
  }, 200);
}

async function deleteOwnerOrder(orderId, orderCode) {
  if (!confirm(`Delete order ${orderCode} and its payment transaction from database?`)) return;
  const res = await fetch(`/api/owner/orders/${orderId}`, { method: "DELETE" });
  if (!res.ok) {
    showToast("Could not delete order");
    return;
  }
  ownerState.orders = ownerState.orders.filter((o) => o.id !== orderId);
  if (ownerState.knownOrderIds) ownerState.knownOrderIds.delete(orderId);
  renderOrdersList();
  renderTransactionsTable();
  showToast(`Deleted ${orderCode} to free storage`);
}

async function clearCompletedOrders() {
  if (!confirm("Delete all Delivered and Cancelled orders & transactions to free storage?")) return;
  const res = await fetch("/api/owner/orders/clear-delivered", { method: "DELETE" });
  const data = await res.json();
  if (res.ok) {
    await loadOrders();
    showToast(`Cleared ${data.deleted_count} delivered/cancelled order(s)`);
  }
}

async function clearAllOrders() {
  if (!confirm("⚠️ Delete ALL orders and payment transactions permanently to clear storage?")) return;
  const res = await fetch("/api/owner/orders/clear-all", { method: "DELETE" });
  const data = await res.json();
  if (res.ok) {
    ownerState.orders = [];
    if (ownerState.knownOrderIds) ownerState.knownOrderIds.clear();
    renderOrdersList();
    renderTransactionsTable();
    showToast(`Cleared ${data.deleted_count} order(s) & transactions`);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  checkAuth();

  $("ownerLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const passcode = $("ownerPasscode").value.trim();
    const res = await fetch("/api/owner/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Invalid passcode");
      return;
    }
    $("ownerPasscode").value = "";
    showDashboard();
  });

  $("ownerLogoutBtn").addEventListener("click", async () => {
    await fetch("/api/owner/logout", { method: "POST" });
    $("ownerDashboardView").classList.add("hidden");
    $("ownerLoginView").classList.remove("hidden");
    showToast("Logged out");
  });

  $("adminSearch").addEventListener("input", renderProductsTable);
  $("stockSearch").addEventListener("input", renderStockCountTable);
  $("quickAddProductBtn").addEventListener("click", () => switchTab("addProduct"));
  $("removeOutOfStockBtn").addEventListener("click", removeAllOutOfStock);
  $("addProductForm").addEventListener("submit", addNewProduct);
  $("adminOrderSearch").addEventListener("input", renderOrdersList);
  $("txSearch").addEventListener("input", renderTransactionsTable);

  $("saveSettingsBtn").addEventListener("click", async () => {
    const bhim_upi_id = $("settingUpiId").value.trim();
    const res = await fetch("/api/owner/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bhim_upi_id }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Invalid UPI ID");
      return;
    }
    showToast("BHIM UPI ID saved to database!");
  });

  $("exportFullBackupBtn").addEventListener("click", () => {
    const backup = {
      exported_at: new Date().toISOString(),
      store_info: ownerState.storeInfo,
      products: ownerState.products,
      orders: ownerState.orders,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ArdhSanik_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    $("exportStatusText").textContent = `✅ Downloaded ${ownerState.products.length} products & ${ownerState.orders.length} orders.`;
    showToast("Full database backup downloaded!");
  });

  $("newProdPhotoFile").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    const preview = $("newProdPhotoPreview");
    if (!file) {
      preview.innerHTML = "";
      preview.classList.add("hidden");
      return;
    }
    preview.innerHTML = `<img src="${URL.createObjectURL(file)}" alt="Preview" />`;
    preview.classList.remove("hidden");
  });

  const updateNewProdBuyerPreview = () => {
    const r = parseFloat($("newProdRate").value || 0);
    const d = Math.max(0, Math.min(99, parseFloat($("newProdDiscount").value || 0) || 0));
    const el = $("newProdBuyerPreview");
    if (el) el.textContent = r > 0 ? `Buyer Price: ${formatINR(r * (1 - d / 100))}` : "";
  };
  $("newProdRate").addEventListener("input", updateNewProdBuyerPreview);
  $("newProdDiscount").addEventListener("input", updateNewProdBuyerPreview);

  $("viewNewOrderBtn").addEventListener("click", () => {
    switchTab("ownerOrders");
    dismissNewOrderAlert();
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab);
      if (btn.dataset.tab === "ownerOrders") {
        dismissNewOrderAlert();
      } else if (btn.dataset.tab === "stockCount" || btn.dataset.tab === "manageProducts") {
        loadProducts();
      }
    });
  });

  $("refreshOrdersBtn").addEventListener("click", async () => {
    await Promise.all([loadOrders(), loadProducts()]);
    showToast("Orders & Stock refreshed!");
  });

  // Auto-refresh orders & stock counts every 30s when owner is logged in
  setInterval(() => {
    if (!document.hidden && !$("ownerDashboardView").classList.contains("hidden")) {
      loadOrders();
      loadProducts();
    }
  }, 30000);
});
