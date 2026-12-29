const state = {
  products: [],
  categories: [],
  selectedCategory: "all",
  searchQuery: "",
  stockFilter: "all",
  sortBy: "name",
  cart: JSON.parse(localStorage.getItem("ardhsanik_cart") || "[]"),
  storeInfo: {
    store_name: "ArdhSanik Canteen",
    owner_name: "Arbind Gupta",
    handler_name: "Ayush Kumar Gupta",
    helpline: "9006395087",
    bhim_upi_id: "9006395087@upi",
  },
  customer: null,
  location: { lat: "", lng: "", label: "" },
  pendingAction: null,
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

function openModal(id) {
  $(id).classList.remove("hidden");
}

function closeModal(id) {
  $(id).classList.add("hidden");
}

// ---------------- Customer Login & Location ----------------

async function fetchCustomerStatus() {
  const res = await fetch("/api/customer/status");
  if (!res.ok) return;
  const data = await res.json();
  if (data.logged_in && data.customer) {
    state.customer = data.customer;
    if (data.customer.lat || data.customer.location_label) {
      state.location = {
        lat: data.customer.lat || "",
        lng: data.customer.lng || "",
        label: data.customer.location_label || "",
      };
    }
  } else {
    state.customer = null;
  }
  updateCustomerUI();
}

function updateCustomerUI() {
  const authBtn = $("customerAuthBtn");
  const logoutBtn = $("customerLogoutBtn");
  if (state.customer) {
    authBtn.textContent = `👤 ${state.customer.phone}`;
    logoutBtn.classList.remove("hidden");
  } else {
    authBtn.textContent = "📱 Login with Number";
    logoutBtn.classList.add("hidden");
  }

  const locBtn = $("locationBtn");
  if (state.location.label) {
    locBtn.textContent = `📍 ${state.location.label.slice(0, 18)}${state.location.label.length > 18 ? "…" : ""}`;
  } else if (state.location.lat) {
    locBtn.textContent = `📍 ${state.location.lat}, ${state.location.lng}`;
  } else {
    locBtn.textContent = "📍 Set Location";
  }

  const checkoutLoc = $("checkoutLocationText");
  if (checkoutLoc) {
    if (state.location.lat && state.location.lng) {
      checkoutLoc.textContent = `${state.location.label ? state.location.label + " " : ""}(${state.location.lat}, ${state.location.lng})`;
      checkoutLoc.style.color = "var(--green-dark)";
    } else if (state.location.label) {
      checkoutLoc.textContent = state.location.label;
      checkoutLoc.style.color = "var(--green-dark)";
    } else {
      checkoutLoc.textContent = "No GPS location selected";
      checkoutLoc.style.color = "var(--text-muted)";
    }
  }
}

function requireCustomerLogin(actionFn) {
  if (state.customer) {
    actionFn();
    return;
  }
  state.pendingAction = actionFn;
  showToast("Please login with your mobile number first to order.");
  openModal("customerLoginModal");
}

async function submitCustomerLogin(e) {
  e.preventDefault();
  const phone = $("loginPhone").value.trim();
  const name = $("loginName").value.trim();
  const res = await fetch("/api/customer/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone, name }),
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || "Invalid mobile number");
    return;
  }
  state.customer = data.customer;
  if (data.customer.lat || data.customer.location_label) {
    state.location = {
      lat: data.customer.lat || "",
      lng: data.customer.lng || "",
      label: data.customer.location_label || "",
    };
  }
  updateCustomerUI();
  refreshLastOrderInfo();
  closeModal("customerLoginModal");
  showToast(`Logged in as ${data.customer.phone}`);

  if (typeof state.pendingAction === "function") {
    const fn = state.pendingAction;
    state.pendingAction = null;
    fn();
  }
}

async function customerLogout() {
  await fetch("/api/customer/logout", { method: "POST" });
  state.customer = null;
  localStorage.removeItem("ardhsanik_last_order");
  updateCustomerUI();
  refreshLastOrderInfo();
  showToast("Logged out");
}

function detectGpsLocation(onDone) {
  if (!navigator.geolocation) {
    showToast("GPS is not supported by your browser. Please enter your area/landmark.");
    return;
  }
  showToast("Detecting your GPS location...");
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = pos.coords.latitude.toFixed(5);
      const lng = pos.coords.longitude.toFixed(5);
      let label = `Lat ${lat}, Lng ${lng}`;
      try {
        const resp = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`
        );
        if (resp.ok) {
          const geo = await resp.json();
          if (geo.display_name) {
            label = geo.display_name.split(",").slice(0, 3).join(", ").trim();
          }
        }
      } catch (_) {
        // Keep coordinate fallback
      }
      state.location = { lat, lng, label };
      updateCustomerUI();
      if (state.customer) {
        await fetch("/api/customer/location", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat, lng, location_label: label }),
        });
      }
      if (onDone) onDone();
      showToast("Delivery location detected!");
    },
    () => {
      showToast("Could not access GPS. Please enter your area/landmark manually.");
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

// ---------------- Store & Products ----------------

async function fetchStoreInfo() {
  const res = await fetch("/api/store-info");
  if (res.ok) {
    state.storeInfo = await res.json();
    $("displayUpiId").textContent = state.storeInfo.bhim_upi_id;
  }
}

async function fetchProducts() {
  try {
    const params = new URLSearchParams({
      q: state.searchQuery,
      category: state.selectedCategory,
      stock: state.stockFilter,
      sort: state.sortBy,
      _t: Date.now(),
    });
    const res = await fetch(`/api/products?${params.toString()}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const nextProducts = data.products || [];
    const nextCategories = data.categories || [];

    const prevSig = JSON.stringify(state.products);
    const nextSig = JSON.stringify(nextProducts);
    if (prevSig === nextSig) return;

    state.products = nextProducts;
    state.categories = nextCategories;

    // Sync any updated product buyer prices into active cart
    let cartChanged = false;
    state.cart = state.cart.map((item) => {
      const live = nextProducts.find((p) => p.id === item.product_id);
      const livePrice = live ? (live.buyer_price ?? live.rate) : null;
      if (live && livePrice !== item.rate) {
        cartChanged = true;
        return { ...item, rate: livePrice };
      }
      return item;
    });
    if (cartChanged) {
      localStorage.setItem("ardhsanik_cart", JSON.stringify(state.cart));
      renderCart();
    }

    renderCategories();
    renderProducts();
    updateStats();
  } catch (err) {
    console.error("Product update error:", err);
  }
}

function updateStats() {
  $("statTotalProducts").textContent = state.products.length;
  $("statInStock").textContent = state.products.filter((p) => p.in_stock).length;
}

function renderCategories() {
  const container = $("categoryPills");
  const allBtn = `<button class="pill ${state.selectedCategory === "all" ? "active" : ""}" data-category="all">All Items</button>`;
  const catBtns = state.categories
    .map(
      (cat) =>
        `<button class="pill ${state.selectedCategory === cat ? "active" : ""}" data-category="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
    )
    .join("");
  container.innerHTML = allBtn + catBtns;

  container.querySelectorAll(".pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedCategory = btn.dataset.category;
      fetchProducts();
    });
  });
}

function renderProducts() {
  const grid = $("productGrid");
  const empty = $("emptyState");
  const info = $("resultsInfo");

  if (state.products.length === 0) {
    grid.innerHTML = "";
    empty.classList.remove("hidden");
    info.textContent = "Showing 0 products";
    return;
  }

  empty.classList.add("hidden");
  info.textContent = `Showing ${state.products.length} product${state.products.length === 1 ? "" : "s"}${
    state.searchQuery ? ` for "${state.searchQuery}"` : ""
  }`;

  grid.innerHTML = state.products
    .map((p) => {
      const inCart = state.cart.find((c) => c.product_id === p.id);
      const outClass = p.in_stock ? "" : "out-of-stock";
      const stockBadge = p.in_stock
        ? `<span class="stock-badge in">● In Stock</span>`
        : `<span class="stock-badge out">✕ Out of Stock</span>`;

      const availabilityBlock = !p.in_stock
        ? `<div class="availability-note">🕒 ${escapeHtml(p.availability_note || "Restocking soon")}</div>`
        : p.availability_note && p.availability_note !== "Available now"
        ? `<div class="availability-note">ℹ️ ${escapeHtml(p.availability_note)}</div>`
        : "";

      const actionBtn = p.in_stock
        ? `<button class="btn btn-orange btn-sm" onclick="addToCart(${p.id})">
             ${inCart ? `Add More (${inCart.qty})` : "+ Add to Cart"}
           </button>`
        : `<button class="btn btn-sm" disabled>Unavailable</button>`;

      const visual = p.image_url
        ? `<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" class="product-thumb" />`
        : `<div class="product-emoji">${escapeHtml(p.image_emoji || "🛒")}</div>`;

      const hasDiscount = Number(p.discount_percent || 0) > 0;
      const buyerPrice = p.buyer_price ?? p.rate;
      const priceHtml = hasDiscount
        ? `<span class="original-price">${formatINR(p.rate)}</span>
           <span class="discount-tag">${p.discount_percent}% OFF</span><br/>
           <span class="price">${formatINR(buyerPrice)}</span>`
        : `<span class="price">${formatINR(p.rate)}</span>`;

      return `
        <article class="product-card ${outClass}">
          <div>
            <div class="card-top">
              ${visual}
              ${stockBadge}
            </div>
            <div class="product-meta">${escapeHtml(p.brand)} • ${escapeHtml(p.category)}</div>
            <h3 class="product-title">${escapeHtml(p.name)}</h3>
            <p class="product-desc">${escapeHtml(p.description || "")}</p>
            ${availabilityBlock}
          </div>
          <div class="card-bottom">
            <div class="price-block">
              ${priceHtml}
              <span class="unit">per ${escapeHtml(p.unit)}</span>
            </div>
            ${actionBtn}
          </div>
        </article>
      `;
    })
    .join("");
}

function resetFilters() {
  state.selectedCategory = "all";
  state.searchQuery = "";
  state.stockFilter = "all";
  state.sortBy = "name";
  $("searchInput").value = "";
  $("clearSearchBtn").classList.add("hidden");
  $("stockFilter").value = "all";
  $("sortSelect").value = "name";
  fetchProducts();
}

// ---------------- Cart ----------------

function saveCart() {
  localStorage.setItem("ardhsanik_cart", JSON.stringify(state.cart));
  renderCart();
  renderProducts();
}

function addToCart(productId) {
  requireCustomerLogin(() => {
    const product = state.products.find((p) => p.id === productId);
    if (!product || !product.in_stock) {
      showToast("This item is currently out of stock.");
      return;
    }
    const unitPrice = product.buyer_price ?? product.rate;
    const existing = state.cart.find((c) => c.product_id === productId);
    if (existing) {
      existing.qty += 1;
      existing.rate = unitPrice;
    } else {
      state.cart.push({
        product_id: product.id,
        name: product.name,
        unit: product.unit,
        rate: unitPrice,
        qty: 1,
      });
    }
    saveCart();
    showToast(`Added ${product.name} to basket`);
  });
}

function updateCartQty(productId, delta) {
  const item = state.cart.find((c) => c.product_id === productId);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) {
    state.cart = state.cart.filter((c) => c.product_id !== productId);
  }
  saveCart();
}

function getCartTotal() {
  return state.cart.reduce((sum, item) => sum + item.rate * item.qty, 0);
}

function renderCart() {
  const totalCount = state.cart.reduce((sum, item) => sum + item.qty, 0);
  $("cartCount").textContent = totalCount;

  const container = $("cartItemsContainer");
  const total = getCartTotal();
  $("cartTotal").textContent = formatINR(total);
  $("proceedCheckoutBtn").disabled = state.cart.length === 0;

  if (state.cart.length === 0) {
    container.innerHTML = `<p style="color: var(--text-muted); text-align:center; margin-top:40px;">Your basket is empty. Add fresh groceries to order!</p>`;
    return;
  }

  container.innerHTML = state.cart
    .map(
      (item) => `
      <div class="cart-item">
        <div class="cart-item-info">
          <h4>${escapeHtml(item.name)}</h4>
          <small>${formatINR(item.rate)} / ${escapeHtml(item.unit)}</small>
        </div>
        <div class="qty-controls">
          <button class="qty-btn" onclick="updateCartQty(${item.product_id}, -1)">−</button>
          <strong>${item.qty}</strong>
          <button class="qty-btn" onclick="updateCartQty(${item.product_id}, 1)">+</button>
        </div>
      </div>
    `
    )
    .join("");
}

function openCartDrawer() {
  $("cartBackdrop").classList.remove("hidden");
  $("cartDrawer").classList.remove("hidden");
}

function closeCartDrawer() {
  $("cartBackdrop").classList.add("hidden");
  $("cartDrawer").classList.add("hidden");
}

// ---------------- BHIM UPI Checkout ----------------

async function openCheckout() {
  requireCustomerLogin(async () => {
    closeCartDrawer();
    if (state.customer) {
      if (state.customer.name && !$("custName").value) $("custName").value = state.customer.name;
      $("custPhone").value = state.customer.phone;
      if (state.customer.address && !$("custAddress").value) $("custAddress").value = state.customer.address;
    }
    updateCustomerUI();

    const total = getCartTotal().toFixed(2);
    $("offlinePayAmount").textContent = formatINR(total);
    $("bhimPayAmount").textContent = formatINR(total);
    $("displayUpiId").textContent = state.storeInfo.bhim_upi_id || "Q012190686@ybl";
    setOrderMode("bhim");

    $("checkoutSummary").innerHTML = `
      <strong>Order Summary (${state.cart.length} items)</strong><br/>
      ${state.cart
        .map((i) => `${escapeHtml(i.name)} × ${i.qty} = <strong>${formatINR(i.rate * i.qty)}</strong>`)
        .join("<br/>")}
      <hr style="margin:8px 0; border:none; border-top:1px solid var(--border);" />
      <strong>Total Amount: ${formatINR(total)}</strong>
    `;

    const res = await fetch(
      `/api/bhim-upi-link?amount=${encodeURIComponent(total)}&note=${encodeURIComponent("ArdhSanik Canteen Order")}`
    );
    const linkData = await res.json();
    $("bhimDeepLink").href = linkData.upi_uri || linkData.bhim_uri;

    const qrEl = $("bhimQrCode");
    qrEl.innerHTML = "";
    if (typeof QRCode !== "undefined") {
      new QRCode(qrEl, {
        text: linkData.upi_uri,
        width: 164,
        height: 164,
        colorDark: "#15803d",
        colorLight: "#ffffff",
      });
    } else {
      qrEl.innerHTML = `<div style="padding:16px; border:1px dashed var(--green); border-radius:8px;">Pay ${formatINR(total)} to <strong>${escapeHtml(linkData.bhim_upi_id)}</strong> in BHIM App</div>`;
    }

    openModal("checkoutModal");
  });
}

function setOrderMode(mode) {
  const isOffline = mode === "offline";
  $("modeOfflineBtn").classList.toggle("active", isOffline);
  $("modeBhimBtn").classList.toggle("active", !isOffline);
  $("offlinePickupBox").classList.toggle("hidden", !isOffline);
  $("bhimPayBox").classList.toggle("hidden", isOffline);
}

function copyUpiId() {
  navigator.clipboard.writeText(state.storeInfo.bhim_upi_id);
  showToast("BHIM UPI ID copied!");
}

async function confirmOfflineOrder() {
  const customer_name = $("custName").value.trim();
  const customer_phone = $("custPhone").value.trim();
  const delivery_address = $("custAddress").value.trim();

  if (!customer_name || !customer_phone || !delivery_address) {
    showToast("Please enter your full name, mobile number, and delivery address.");
    return;
  }

  const btn = $("confirmOfflineOrderBtn");
  btn.disabled = true;
  btn.textContent = "Placing COD Order...";

  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name,
        customer_phone,
        delivery_address,
        delivery_lat: state.location.lat,
        delivery_lng: state.location.lng,
        location_label: state.location.label,
        payment_method: "Cash on Delivery (COD)",
        upi_utr: "COD-PAY-ON-DELIVERY",
        items: state.cart,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not place COD order.");
      if (res.status === 401) openModal("customerLoginModal");
      return;
    }

    state.cart = [];
    saveCart();
    closeModal("checkoutModal");
    localStorage.setItem("ardhsanik_last_order", JSON.stringify(data));
    refreshLastOrderInfo();

    $("receiptBody").innerHTML = `
      <div style="text-align:center; margin-bottom:14px;">
        <div style="font-size:2.4rem;">💵</div>
        <h3 style="color:var(--green-dark);">Cash on Delivery (COD) Order Placed!</h3>
        <p>Order ID: <strong>${escapeHtml(data.order_code)}</strong></p>
      </div>
      <div class="order-mini-summary">
        <p><strong>Payment Mode:</strong> Cash on Delivery (COD)</p>
        <p><strong>Status:</strong> ${escapeHtml(data.status)}</p>
        <p><strong>Payable on Delivery:</strong> ${formatINR(data.total_amount)}</p>
        <p><strong>Delivery Address:</strong> ${escapeHtml(data.delivery_address)}</p>
        ${data.location_label ? `<p><strong>Location:</strong> 📍 ${escapeHtml(data.location_label)}</p>` : ""}
        <hr style="margin:8px 0; border:none; border-top:1px solid var(--border);" />
        ${data.items.map((i) => `${escapeHtml(i.name)} × ${i.qty} — ${formatINR(i.line_total)}`).join("<br/>")}
      </div>
      <p style="margin-top:12px; font-size:0.85rem; color:var(--text-muted); text-align:center;">
        Your order details have been sent to ArdhSanik Canteen. Helpline: <strong>9006395087</strong>
      </p>
      <button type="button" class="btn btn-outline-green btn-full" style="margin-top:10px;" onclick="printLastReceiptBill()">🖨️ Print Bill</button>
    `;
    window.__lastReceiptOrder = data;
    openModal("receiptModal");
  } finally {
    btn.disabled = false;
    btn.textContent = "✅ Place Cash on Delivery (COD) Order";
  }
}

async function confirmOrder() {
  const customer_name = $("custName").value.trim();
  const customer_phone = $("custPhone").value.trim();
  const delivery_address = $("custAddress").value.trim();
  const upi_utr = $("upiUtr").value.trim();

  if (!customer_name || !customer_phone || !delivery_address) {
    showToast("Please fill in your name, phone, and address.");
    return;
  }
  if (upi_utr.length < 6) {
    showToast("Enter your BHIM UPI Transaction / UTR Ref No. (min 6 chars).");
    return;
  }

  const btn = $("confirmOrderBtn");
  btn.disabled = true;
  btn.textContent = "Placing Order...";

  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name,
        customer_phone,
        delivery_address,
        delivery_lat: state.location.lat,
        delivery_lng: state.location.lng,
        location_label: state.location.label,
        payment_method: "UPI QR Code",
        upi_utr,
        items: state.cart,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Could not place order.");
      if (res.status === 401) openModal("customerLoginModal");
      return;
    }

    state.cart = [];
    saveCart();
    $("upiUtr").value = "";
    closeModal("checkoutModal");
    localStorage.setItem("ardhsanik_last_order", JSON.stringify(data));
    refreshLastOrderInfo();

    $("receiptBody").innerHTML = `
      <div style="text-align:center; margin-bottom:14px;">
        <div style="font-size:2.4rem;">🎉</div>
        <h3 style="color:var(--green-dark);">Thank You, ${escapeHtml(data.customer_name)}!</h3>
        <p>Order ID: <strong>${escapeHtml(data.order_code)}</strong></p>
      </div>
      <div class="order-mini-summary">
        <p><strong>Payment Mode:</strong> ${escapeHtml(data.payment_method)}</p>
        <p><strong>UPI UTR Ref:</strong> ${escapeHtml(data.upi_utr)}</p>
        <p><strong>Paid To:</strong> ${escapeHtml(data.paid_to_upi)}</p>
        <p><strong>Total Paid:</strong> ${formatINR(data.total_amount)}</p>
        <p><strong>Delivery Address:</strong> ${escapeHtml(data.delivery_address)}</p>
        ${data.location_label ? `<p><strong>Location:</strong> 📍 ${escapeHtml(data.location_label)}</p>` : ""}
        <hr style="margin:8px 0; border:none; border-top:1px solid var(--border);" />
        ${data.items.map((i) => `${escapeHtml(i.name)} × ${i.qty} — ${formatINR(i.line_total)}`).join("<br/>")}
      </div>
      <p style="margin-top:12px; font-size:0.85rem; color:var(--text-muted); text-align:center;">
        Need help? Call ArdhSanik Canteen Helpline: <strong>9006395087</strong>
      </p>
      <button type="button" class="btn btn-outline-green btn-full" style="margin-top:10px;" onclick="printLastReceiptBill()">🖨️ Print Bill</button>
    `;
    window.__lastReceiptOrder = data;
    openModal("receiptModal");
  } catch (err) {
    showToast(err.message || "Network error while placing order. Please try again.");
  } finally {
    btn.disabled = false;
    btn.textContent = "✅ Submit Order & UPI Payment Details";
  }
}

// ---------------- Customer Order History & Info ----------------

async function refreshLastOrderInfo() {
  const banner = $("lastOrderInfoBanner");
  const textEl = $("lastOrderInfoText");
  if (!banner || !textEl) return;

  if (!state.customer) {
    banner.classList.add("hidden");
    return;
  }

  try {
    const res = await fetch(`/api/orders/history?_t=${Date.now()}`, { cache: "no-store" });
    if (res.ok) {
      const hist = await res.json();
      const fixedId = hist.fixed_order_id || state.customer.fixed_order_id || "";
      if (hist.orders && hist.orders.length > 0) {
        const latest = hist.orders[0];
        textEl.innerHTML = `✅ <strong>Fixed Order ID: ${escapeHtml(fixedId || latest.order_code)}</strong> (Latest: ${escapeHtml(latest.order_code)} • ${escapeHtml(latest.status)}) • Total Bought on <strong>${escapeHtml(hist.phone)}</strong>: <strong>${hist.total_items_bought} items</strong> (${hist.total_orders} orders)`;
        banner.classList.remove("hidden");
        return;
      } else if (fixedId) {
        textEl.innerHTML = `🆔 <strong>Your Fixed Order ID: ${escapeHtml(fixedId)}</strong> (Registered: ${escapeHtml(hist.phone)})`;
        banner.classList.remove("hidden");
        return;
      }
    }
  } catch (_) {}

  banner.classList.add("hidden");
}

function openMyOrdersModal() {
  requireCustomerLogin(async () => {
    const summaryEl = $("myOrdersSummary");
    const listEl = $("myOrdersList");
    summaryEl.innerHTML = "";
    listEl.innerHTML = `<p style="color:var(--text-muted);">Loading your order history...</p>`;
    openModal("myOrdersModal");

    try {
      const res = await fetch(`/api/orders/history?_t=${Date.now()}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        listEl.innerHTML = `<p style="color:var(--danger);">${escapeHtml(data.error || "Could not load order history.")}</p>`;
        return;
      }

      summaryEl.innerHTML = `
        <div class="history-stat">
          <strong>${escapeHtml(data.fixed_order_id || "--")}</strong>
          <span>Fixed Order ID (${escapeHtml(data.phone)})</span>
        </div>
        <div class="history-stat">
          <strong>${data.total_items_bought} (${data.total_orders} orders)</strong>
          <span>Total Products Bought</span>
        </div>
        <div class="history-stat">
          <strong>${formatINR(data.total_spent)}</strong>
          <span>Total Amount</span>
        </div>
      `;

      if (!data.orders || data.orders.length === 0) {
        listEl.innerHTML = `<p style="color:var(--text-muted);">No orders placed on ${escapeHtml(data.phone)} yet.</p>`;
        return;
      }

      window.__customerOrdersMap = {};
      data.orders.forEach((o) => { window.__customerOrdersMap[o.order_code] = o; });
      listEl.innerHTML = data.orders
        .map(
          (o) => `
          <div class="order-card">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
              <div>
                <strong>Order ID: ${escapeHtml(o.order_code)}</strong>
                <small style="color:var(--text-muted);"> • ${escapeHtml(o.created_at)}</small>
              </div>
              <span class="stock-badge in">${escapeHtml(o.status)}</span>
            </div>
            <p style="font-size:0.85rem;"><strong>Total:</strong> ${formatINR(o.total_amount)} • <strong>Payment:</strong> ${escapeHtml(o.payment_method)} (Ref: ${escapeHtml(o.upi_utr)})</p>
            <p style="font-size:0.82rem; color:var(--text-muted);"><strong>Address:</strong> ${escapeHtml(o.delivery_address)}</p>
            ${o.owner_note ? `<p style="font-size:0.82rem; color:var(--green-dark);"><strong>Owner Note:</strong> ${escapeHtml(o.owner_note)}</p>` : ""}
            <p style="font-size:0.82rem; margin-top:4px;"><strong>Products:</strong> ${o.items.map((i) => `${escapeHtml(i.name)} × ${i.qty} (${formatINR(i.line_total)})`).join(", ")}</p>
            <div style="margin-top:8px; text-align:right;">
              <button type="button" class="btn btn-outline-green btn-sm" onclick="printCustomerOrderByCode('${escapeHtml(o.order_code)}')">🖨️ Print Bill</button>
            </div>
          </div>
        `
        )
        .join("");
    } catch (_) {
      listEl.innerHTML = `<p style="color:var(--danger);">Network error loading order history.</p>`;
    }
  });
}

// ---------------- Track Order ----------------

async function searchOrders() {
  const q = $("trackQuery").value.trim();
  if (!q) return;
  const res = await fetch(`/api/orders/track?q=${encodeURIComponent(q)}`);
  const data = await res.json();
  const container = $("trackResults");
  if (!res.ok) {
    container.innerHTML = `<p style="color:var(--danger);">${escapeHtml(data.error || "Please login first.")}</p>`;
    if (res.status === 401) {
      closeModal("trackModal");
      openModal("customerLoginModal");
    }
    return;
  }
  if (!data.orders || data.orders.length === 0) {
    container.innerHTML = `<p style="color:var(--text-muted);">No orders found for "${escapeHtml(q)}" on your number.</p>`;
    return;
  }
  window.__customerOrdersMap = window.__customerOrdersMap || {};
  data.orders.forEach((o) => { window.__customerOrdersMap[o.order_code] = o; });
  container.innerHTML = data.orders
    .map(
      (o) => `
      <div class="order-card">
        <div style="display:flex; justify-content:space-between; margin-bottom:6px;">
          <strong>${escapeHtml(o.order_code)}</strong>
          <span class="stock-badge in">${escapeHtml(o.status)}</span>
        </div>
        <p style="font-size:0.85rem;"><strong>Total:</strong> ${formatINR(o.total_amount)} via ${escapeHtml(o.payment_method)} (UTR: ${escapeHtml(o.upi_utr)})</p>
        ${o.owner_note ? `<p style="font-size:0.82rem; color:var(--green-dark);"><strong>Owner Note:</strong> ${escapeHtml(o.owner_note)}</p>` : ""}
        <p style="font-size:0.82rem; color:var(--text-muted);">${o.items.map((i) => `${escapeHtml(i.name)} × ${i.qty}`).join(", ")}</p>
        <div style="margin-top:8px; text-align:right;">
          <button type="button" class="btn btn-outline-green btn-sm" onclick="printCustomerOrderByCode('${escapeHtml(o.order_code)}')">🖨️ Print Bill</button>
        </div>
      </div>
    `
    )
    .join("");
}

function printLastReceiptBill() {
  if (window.__lastReceiptOrder) printCustomerBill(window.__lastReceiptOrder);
}

function printCustomerOrderByCode(code) {
  const o = (window.__customerOrdersMap || {})[code];
  if (o) printCustomerBill(o);
}

function printCustomerBill(o) {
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
    <p>UPI ID: ${escapeHtml(state.storeInfo.bhim_upi_id || "Q012190686@ybl")}</p>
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

// ---------------- Event Listeners & Init ----------------

document.addEventListener("DOMContentLoaded", () => {
  fetchStoreInfo();
  fetchCustomerStatus();
  fetchProducts();
  renderCart();

  let searchTimer;
  $("searchInput").addEventListener("input", (e) => {
    const val = e.target.value;
    $("clearSearchBtn").classList.toggle("hidden", !val);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.searchQuery = val.trim();
      fetchProducts();
    }, 180);
  });

  $("clearSearchBtn").addEventListener("click", () => {
    $("searchInput").value = "";
    $("clearSearchBtn").classList.add("hidden");
    state.searchQuery = "";
    fetchProducts();
  });

  $("stockFilter").addEventListener("change", (e) => {
    state.stockFilter = e.target.value;
    fetchProducts();
  });

  $("sortSelect").addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    fetchProducts();
  });

  $("customerAuthBtn").addEventListener("click", () => {
    if (!state.customer) openModal("customerLoginModal");
  });
  $("customerLogoutBtn").addEventListener("click", customerLogout);
  $("customerLoginForm").addEventListener("submit", submitCustomerLogin);

  $("locationBtn").addEventListener("click", () => {
    $("locLabelInput").value = state.location.label || "";
    $("modalLocCoords").textContent =
      state.location.lat && state.location.lng ? `GPS: ${state.location.lat}, ${state.location.lng}` : "";
    openModal("locationModal");
  });

  $("modalDetectLocBtn").addEventListener("click", () => {
    detectGpsLocation(() => {
      $("locLabelInput").value = state.location.label;
      $("modalLocCoords").textContent = `GPS: ${state.location.lat}, ${state.location.lng}`;
    });
  });

  $("saveLocationBtn").addEventListener("click", async () => {
    state.location.label = $("locLabelInput").value.trim();
    updateCustomerUI();
    if (state.customer) {
      await fetch("/api/customer/location", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: state.location.lat,
          lng: state.location.lng,
          location_label: state.location.label,
        }),
      });
    }
    closeModal("locationModal");
    showToast("Delivery location saved!");
  });

  $("checkoutDetectLocBtn").addEventListener("click", () => detectGpsLocation());

  $("openCartBtn").addEventListener("click", openCartDrawer);
  $("closeCartBtn").addEventListener("click", closeCartDrawer);
  $("cartBackdrop").addEventListener("click", closeCartDrawer);
  $("proceedCheckoutBtn").addEventListener("click", openCheckout);
  $("confirmOfflineOrderBtn").addEventListener("click", confirmOfflineOrder);
  $("confirmOrderBtn").addEventListener("click", confirmOrder);

  $("myOrdersBtn").addEventListener("click", openMyOrdersModal);
  $("trackOrderBtn").addEventListener("click", () => {
    requireCustomerLogin(() => openModal("trackModal"));
  });
  $("searchOrderBtn").addEventListener("click", searchOrders);
  fetchCustomerStatus().then(() => refreshLastOrderInfo());

  window.addEventListener("focus", checkProductUpdates);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkProductUpdates();
  });

  // Lightweight version check every 30s (saves database quota while keeping prices live)
  setInterval(() => {
    if (!document.hidden) checkProductUpdates();
  }, 30000);

  // Open clicked product/QR/logo images in full-screen lightbox
  document.addEventListener("click", (e) => {
    const img = e.target.closest("img.product-thumb, img.upi-qr-photo, img.brand-logo-img");
    if (!img || !img.src) return;
    if (img.classList.contains("brand-logo-img")) {
      e.preventDefault();
    }
    $("lightboxImg").src = img.src;
    $("lightboxTitle").textContent = img.alt || "Image Preview";
    openModal("imageLightboxModal");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal("imageLightboxModal");
  });
});

async function checkProductUpdates() {
  try {
    const res = await fetch(`/api/products/version?_t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    if (state.productsVersion && state.productsVersion === data.version) return;
    state.productsVersion = data.version;
    await fetchProducts();
  } catch (_) {}
}
