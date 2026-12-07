const state = {
  products: [],
  cart: loadCartFromStorage(), // { [productId]: quantity }
  cardQty: {}, // { [productId]: selected qty before adding }
  lastOrderCode: '',
};

function loadCartFromStorage() {
  try {
    const raw = localStorage.getItem('pudora_cart_v1');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveCartToStorage() {
  try {
    localStorage.setItem('pudora_cart_v1', JSON.stringify(state.cart));
  } catch {
    // ignore storage errors
  }
}

function formatRp(amount) {
  return `Rp ${Number(amount || 0).toLocaleString('id-ID')}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let toastTimer = null;
function showToast(message, isError = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast show${isError ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = 'toast';
  }, 3200);
}

const STATUS_LABELS = {
  pending: 'Menunggu Konfirmasi',
  diproses: 'Sedang Disiapkan',
  siap_diambil: 'Siap Diambil / Diantar',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
};

async function fetchProducts() {
  try {
    const res = await fetch('/api/products');
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memuat produk');
    state.products = data.products || [];
    for (const p of state.products) {
      if (!state.cardQty[p.id]) state.cardQty[p.id] = 1;
      if (state.cart[p.id] && state.cart[p.id] > p.stock) {
        if (p.stock > 0) state.cart[p.id] = p.stock;
        else delete state.cart[p.id];
      }
    }
    saveCartToStorage();
    renderProducts();
    renderCart();
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderProducts() {
  const grid = document.getElementById('productGrid');
  if (!grid) return;

  if (!state.products.length) {
    grid.innerHTML = '<div class="info-card">Belum ada varian pudding tersedia saat ini.</div>';
    return;
  }

  grid.innerHTML = state.products
    .map((p) => {
      const qty = Math.max(1, Math.min(state.cardQty[p.id] || 1, Math.max(1, p.stock)));
      const isOut = p.stock <= 0;
      const inCart = state.cart[p.id] || 0;
      const waMsg = encodeURIComponent(
        `Halo Pudora, saya mau pesan ${p.name} (${qty} cup x Rp ${p.price.toLocaleString('id-ID')}).`
      );
      const waHref = `https://wa.me/6285608130132?text=${waMsg}`;

      return `
        <article class="product-card" data-product-id="${p.id}">
          <div class="product-media">
            <img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" />
            ${p.badge ? `<span class="product-badge">${escapeHtml(p.badge)}</span>` : ''}
            <span class="stock-badge ${isOut ? 'out' : ''}">
              ${isOut ? 'Stok Habis' : `Tersisa ${p.stock} cup`}
            </span>
          </div>

          <div class="product-body">
            <div class="product-top">
              <h3 class="product-title">${escapeHtml(p.name)}</h3>
              <div class="product-price">${formatRp(p.price)}<small>/cup</small></div>
            </div>

            <p class="product-desc">${escapeHtml(p.description)}</p>

            ${
              inCart > 0
                ? `<div class="muted" style="font-weight:700;color:var(--primary);">✓ ${inCart} cup di keranjang</div>`
                : ''
            }

            <div class="product-controls">
              <div class="qty-stepper" aria-label="Jumlah ${escapeHtml(p.name)}">
                <button type="button" class="card-qty-dec" data-id="${p.id}" ${isOut ? 'disabled' : ''}>−</button>
                <span id="card-qty-${p.id}">${qty}</span>
                <button type="button" class="card-qty-inc" data-id="${p.id}" ${isOut ? 'disabled' : ''}>+</button>
              </div>
              <button
                type="button"
                class="btn btn-primary"
                style="flex:1;"
                data-add-id="${p.id}"
                ${isOut ? 'disabled' : ''}
              >
                ${isOut ? 'Habis' : '+ Keranjang'}
              </button>
            </div>

            <a
              href="${waHref}"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-outline btn-sm btn-block"
            >
              💬 Pesan Cepat via WA
            </a>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('.card-qty-dec').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      const curr = state.cardQty[id] || 1;
      state.cardQty[id] = Math.max(1, curr - 1);
      const span = document.getElementById(`card-qty-${id}`);
      if (span) span.textContent = state.cardQty[id];
    });
  });

  grid.querySelectorAll('.card-qty-inc').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      const product = state.products.find((item) => item.id === id);
      const maxStock = product ? product.stock : 99;
      const curr = state.cardQty[id] || 1;
      state.cardQty[id] = Math.min(maxStock, curr + 1);
      const span = document.getElementById(`card-qty-${id}`);
      if (span) span.textContent = state.cardQty[id];
    });
  });

  grid.querySelectorAll('[data-add-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.addId);
      addToCart(id, state.cardQty[id] || 1);
    });
  });
}

function addToCart(productId, qtyToAdd) {
  const product = state.products.find((p) => p.id === productId);
  if (!product || product.stock <= 0) {
    showToast('Maaf, stok varian ini sedang habis.', true);
    return;
  }
  const current = state.cart[productId] || 0;
  const next = current + qtyToAdd;
  if (next > product.stock) {
    state.cart[productId] = product.stock;
    showToast(`Maksimal stok ${product.name} saat ini ${product.stock} cup.`, true);
  } else {
    state.cart[productId] = next;
    showToast(`${qtyToAdd} cup ${product.name} ditambahkan ke keranjang!`);
  }
  saveCartToStorage();
  renderProducts();
  renderCart();
}

function updateCartQty(productId, delta) {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return;
  const next = (state.cart[productId] || 0) + delta;
  if (next <= 0) {
    delete state.cart[productId];
  } else if (next > product.stock) {
    state.cart[productId] = product.stock;
    showToast(`Stok ${product.name} tersisa ${product.stock} cup.`, true);
  } else {
    state.cart[productId] = next;
  }
  saveCartToStorage();
  renderProducts();
  renderCart();
}

function getCartEntries() {
  const entries = [];
  for (const [idStr, qty] of Object.entries(state.cart)) {
    const product = state.products.find((p) => p.id === Number(idStr));
    if (product && qty > 0) {
      entries.push({
        product,
        quantity: qty,
        subtotal: product.price * qty,
      });
    }
  }
  return entries;
}

function renderCart() {
  const entries = getCartEntries();
  const totalCups = entries.reduce((sum, e) => sum + e.quantity, 0);
  const totalPrice = entries.reduce((sum, e) => sum + e.subtotal, 0);

  const navBadge = document.getElementById('navCartCount');
  if (navBadge) navBadge.textContent = totalCups;

  const mobileBar = document.getElementById('mobileCartBar');
  const mobileBarCount = document.getElementById('mobileBarCount');
  const mobileBarTotal = document.getElementById('mobileBarTotal');
  if (mobileBar && mobileBarCount && mobileBarTotal) {
    mobileBarCount.textContent = `${totalCups} cup`;
    mobileBarTotal.textContent = formatRp(totalPrice);
    mobileBar.classList.toggle('hidden', totalCups === 0);
  }

  document.getElementById('drawerTotalCups').textContent = `${totalCups} cup`;
  document.getElementById('drawerTotalPrice').textContent = formatRp(totalPrice);

  const container = document.getElementById('cartItemsContainer');
  const checkoutForm = document.getElementById('checkoutForm');
  const submitOrderBtn = document.getElementById('submitOrderBtn');

  if (!entries.length) {
    container.innerHTML = `
      <div class="info-card" style="text-align:center;">
        <div style="font-size:2rem;margin-bottom:8px;">🍮</div>
        <strong>Keranjang masih kosong</strong>
        <p style="margin-top:4px;">Pilih varian Vanila, Coklat, atau Vanila + Coklat di menu utama (Rp 3.000/cup).</p>
      </div>
    `;
    checkoutForm.classList.add('hidden');
    submitOrderBtn.disabled = true;
    return;
  }

  checkoutForm.classList.remove('hidden');
  submitOrderBtn.disabled = false;

  container.innerHTML = entries
    .map(
      ({ product, quantity, subtotal }) => `
      <div class="cart-item">
        <div class="cart-item-info">
          <strong>${escapeHtml(product.name)}</strong>
          <span>${formatRp(product.price)} × ${quantity} = <strong>${formatRp(subtotal)}</strong></span>
        </div>
        <div class="qty-stepper">
          <button type="button" class="cart-dec" data-id="${product.id}">−</button>
          <span>${quantity}</span>
          <button type="button" class="cart-inc" data-id="${product.id}">+</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('.cart-dec').forEach((btn) => {
    btn.addEventListener('click', () => updateCartQty(Number(btn.dataset.id), -1));
  });
  container.querySelectorAll('.cart-inc').forEach((btn) => {
    btn.addEventListener('click', () => updateCartQty(Number(btn.dataset.id), 1));
  });
}

function applyBundle(bundleKey) {
  if (!state.products.length) return;
  const perVariant = bundleKey === 'trio' ? 1 : bundleKey === 'hemat6' ? 2 : 4;
  let added = 0;

  for (const p of state.products) {
    if (p.stock > 0) {
      const current = state.cart[p.id] || 0;
      const target = Math.min(p.stock, current + perVariant);
      if (target > current) {
        added += target - current;
        state.cart[p.id] = target;
      }
    }
  }

  if (added === 0) {
    showToast('Stok produk belum mencukupi untuk paket ini.', true);
    return;
  }

  saveCartToStorage();
  renderProducts();
  renderCart();
  showToast(`Berhasil menambahkan ${added} cup paket ke keranjang!`);
  openCartDrawer();
}

function openCartDrawer() {
  const drawer = document.getElementById('cartDrawer');
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
}

function closeCartDrawer() {
  const drawer = document.getElementById('cartDrawer');
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
}

async function submitOrder() {
  const entries = getCartEntries();
  if (!entries.length) return;

  const customerName = document.getElementById('custName').value.trim();
  const customerPhone = document.getElementById('custPhone').value.trim();
  const deliveryMethod =
    document.querySelector('input[name="deliveryMethod"]:checked')?.value || 'pickup';
  const deliveryAddress = document.getElementById('custAddress').value.trim();
  const paymentMethod = document.getElementById('paymentMethod').value;
  const notes = document.getElementById('orderNotes').value.trim();

  if (customerName.length < 2) {
    showToast('Masukkan nama pemesan minimal 2 huruf.', true);
    document.getElementById('custName').focus();
    return;
  }
  if (customerPhone.replace(/\D/g, '').length < 8) {
    showToast('Masukkan nomor WhatsApp yang valid.', true);
    document.getElementById('custPhone').focus();
    return;
  }
  if (deliveryMethod === 'delivery' && deliveryAddress.length < 5) {
    showToast('Isi alamat pengantaran dengan jelas.', true);
    document.getElementById('custAddress').focus();
    return;
  }

  const submitBtn = document.getElementById('submitOrderBtn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Memproses pesanan...';

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_method: deliveryMethod,
        delivery_address: deliveryAddress,
        payment_method: paymentMethod,
        notes,
        items: entries.map((e) => ({
          product_id: e.product.id,
          quantity: e.quantity,
        })),
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Gagal membuat pesanan.');
    }

    state.cart = {};
    saveCartToStorage();
    document.getElementById('orderNotes').value = '';
    closeCartDrawer();
    await fetchProducts();
    showOrderSuccessModal(data.order, data.whatsapp_url);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Buat Pesanan & Kirim WA';
  }
}

function showOrderSuccessModal(order, whatsappUrl) {
  state.lastOrderCode = order.order_code;
  document.getElementById('successOrderCode').textContent = order.order_code;
  document.getElementById('successWaLink').href = whatsappUrl;

  const itemSummary = (order.items || [])
    .map((item) => `<li>${escapeHtml(item.product_name)} × ${item.quantity} (${formatRp(item.subtotal)})</li>`)
    .join('');

  const pickupText =
    order.delivery_method === 'pickup'
      ? 'Ambil di Perumahan Griya Inti Permata Blok L'
      : `Antar ke: ${escapeHtml(order.delivery_address)}`;

  document.getElementById('successOrderDetails').innerHTML = `
    <div style="border:1px solid var(--border);border-radius:10px;padding:12px;background:#fff;">
      <div><strong>Nama:</strong> ${escapeHtml(order.customer_name)}</div>
      <div><strong>Pengambilan:</strong> ${pickupText}</div>
      <div><strong>Total:</strong> ${order.total_cups} cup — <strong>${formatRp(order.total_price)}</strong></div>
      <ul style="margin:8px 0 0;padding-left:18px;">${itemSummary}</ul>
    </div>
  `;

  const modal = document.getElementById('orderSuccessModal');
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
}

async function trackOrder(code) {
  const resultEl = document.getElementById('trackResult');
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return;

  resultEl.classList.remove('hidden');
  resultEl.innerHTML = 'Mencari pesanan...';

  try {
    const res = await fetch(`/api/orders/track/${encodeURIComponent(clean)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Pesanan tidak ditemukan.');

    const o = data.order;
    const statusLabel = STATUS_LABELS[o.status] || o.status;
    const itemsHtml = (o.items || [])
      .map((i) => `<li>${escapeHtml(i.product_name)} × ${i.quantity} — ${formatRp(i.subtotal)}</li>`)
      .join('');

    resultEl.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
        <div>
          <strong style="font-size:1.05rem;color:var(--cocoa);">${escapeHtml(o.order_code)}</strong>
          <div class="muted">Pemesan: ${escapeHtml(o.customer_name)} (${escapeHtml(o.customer_phone_masked)})</div>
        </div>
        <span class="status-pill status-${escapeHtml(o.status)}">${escapeHtml(statusLabel)}</span>
      </div>
      <div style="font-size:0.9rem;">
        <div><strong>Pengambilan:</strong> ${escapeHtml(o.delivery_address)}</div>
        <div><strong>Total:</strong> ${o.total_cups} cup (${formatRp(o.total_price)})</div>
        <ul style="margin:8px 0 12px;padding-left:18px;">${itemsHtml}</ul>
        <a href="${escapeHtml(data.whatsapp_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-wa btn-sm">
          💬 Konfirmasi / Tanya via WA
        </a>
      </div>
    `;
  } catch (err) {
    resultEl.innerHTML = `<div style="color:var(--danger);font-weight:700;">${escapeHtml(err.message)}</div>`;
  }
}

async function fetchReviews() {
  const listEl = document.getElementById('reviewList');
  if (!listEl) return;

  try {
    const res = await fetch('/api/reviews');
    const data = await res.json();
    const reviews = data.reviews || [];
    if (!reviews.length) {
      listEl.innerHTML = '<div class="info-card">Belum ada ulasan. Jadilah yang pertama!</div>';
      return;
    }

    listEl.innerHTML = reviews
      .map((r) => {
        const stars = '★'.repeat(r.rating) + '☆'.repeat(Math.max(0, 5 - r.rating));
        return `
          <article class="review-card">
            <div class="review-head">
              <strong>${escapeHtml(r.customer_name)}</strong>
              <span class="stars" aria-label="${r.rating} bintang">${stars}</span>
            </div>
            <div class="muted" style="font-size:0.78rem;margin-bottom:6px;">Varian: ${escapeHtml(r.variant)}</div>
            <p style="margin:0;font-size:0.9rem;">${escapeHtml(r.comment)}</p>
          </article>
        `;
      })
      .join('');
  } catch {
    listEl.innerHTML = '<div class="info-card">Gagal memuat ulasan.</div>';
  }
}

function setupEventListeners() {
  document.getElementById('yearNow').textContent = new Date().getFullYear();

  // Mobile nav
  const toggleBtn = document.getElementById('mobileMenuToggle');
  const mobileDrawer = document.getElementById('mobileNavDrawer');
  toggleBtn?.addEventListener('click', () => {
    mobileDrawer.classList.toggle('open');
  });
  document.querySelectorAll('.mobile-nav-link').forEach((link) => {
    link.addEventListener('click', () => mobileDrawer.classList.remove('open'));
  });

  // Cart drawer controls
  document.getElementById('openCartBtn').addEventListener('click', openCartDrawer);
  document.getElementById('mobileBarOpenCart').addEventListener('click', openCartDrawer);
  document.getElementById('closeCartBtn').addEventListener('click', closeCartDrawer);
  document.getElementById('cartDrawer').addEventListener('click', (e) => {
    if (e.target.id === 'cartDrawer') closeCartDrawer();
  });

  // Bundles
  document.querySelectorAll('[data-bundle]').forEach((btn) => {
    btn.addEventListener('click', () => applyBundle(btn.dataset.bundle));
  });

  // Refresh stock
  document.getElementById('refreshProductsBtn').addEventListener('click', () => {
    fetchProducts();
    showToast('Stok berhasil diperbarui!');
  });

  // Delivery method toggle
  document.querySelectorAll('input[name="deliveryMethod"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const method = document.querySelector('input[name="deliveryMethod"]:checked')?.value;
      const addrGroup = document.getElementById('deliveryAddressGroup');
      addrGroup.classList.toggle('hidden', method !== 'delivery');

      document.querySelectorAll('#deliveryGroup .radio-option').forEach((opt) => {
        const input = opt.querySelector('input');
        opt.classList.toggle('active', Boolean(input && input.checked));
      });
    });
  });

  // Submit order
  document.getElementById('submitOrderBtn').addEventListener('click', submitOrder);

  // Success modal actions
  document.getElementById('closeSuccessModalBtn').addEventListener('click', () => {
    document.getElementById('orderSuccessModal').classList.remove('open');
  });
  document.getElementById('copyOrderCodeBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.lastOrderCode);
      showToast('Kode pesanan disalin!');
    } catch {
      showToast(`Kode: ${state.lastOrderCode}`);
    }
  });
  document.getElementById('trackNewOrderBtn').addEventListener('click', () => {
    document.getElementById('orderSuccessModal').classList.remove('open');
    document.getElementById('trackCodeInput').value = state.lastOrderCode;
    document.getElementById('lacak').scrollIntoView({ behavior: 'smooth' });
    trackOrder(state.lastOrderCode);
  });

  // Track order form
  document.getElementById('trackForm').addEventListener('submit', (e) => {
    e.preventDefault();
    trackOrder(document.getElementById('trackCodeInput').value);
  });

  // Copy buttons
  [document.getElementById('copyAddressBtn'), document.getElementById('copyWaBtn')].forEach(
    (btn) => {
      btn?.addEventListener('click', async () => {
        const val = btn.dataset.copy;
        try {
          await navigator.clipboard.writeText(val);
          showToast(`Disalin: ${val}`);
        } catch {
          showToast(val);
        }
      });
    }
  );

  // Review form
  document.getElementById('reviewForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      customer_name: document.getElementById('revName').value.trim(),
      variant: document.getElementById('revVariant').value,
      rating: Number(document.getElementById('revRating').value),
      comment: document.getElementById('revComment').value.trim(),
    };

    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengirim ulasan.');

      e.target.reset();
      showToast('Terima kasih! Ulasan Anda sudah tampil.');
      fetchReviews();
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  setupEventListeners();
  fetchProducts();
  fetchReviews();
});
