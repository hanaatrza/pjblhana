const ADMIN_PIN_KEY = 'pudora_admin_pin';

function getPin() {
  return sessionStorage.getItem(ADMIN_PIN_KEY) || '';
}

function setPin(pin) {
  sessionStorage.setItem(ADMIN_PIN_KEY, pin);
}

function clearPin() {
  sessionStorage.removeItem(ADMIN_PIN_KEY);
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
function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast show${isError ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.className = 'toast';
  }, 3000);
}

async function adminFetch(url, options = {}) {
  const headers = {
    ...(options.headers || {}),
    'x-admin-pin': getPin(),
  };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json();
  if (res.status === 401) {
    clearPin();
    showLogin();
    throw new Error(data.error || 'Sesi berakhir, masukkan PIN lagi.');
  }
  if (!res.ok) {
    throw new Error(data.error || 'Permintaan gagal.');
  }
  return data;
}

function showLogin() {
  document.getElementById('loginSection').classList.remove('hidden');
  document.getElementById('dashboardSection').classList.add('hidden');
  document.getElementById('logoutBtn').classList.add('hidden');
}

function showDashboard() {
  document.getElementById('loginSection').classList.add('hidden');
  document.getElementById('dashboardSection').classList.remove('hidden');
  document.getElementById('logoutBtn').classList.remove('hidden');
}

async function loadDashboard() {
  try {
    const statusFilter = document.getElementById('statusFilter').value;
    const [summary, ordersRes] = await Promise.all([
      adminFetch('/api/admin/summary'),
      adminFetch(`/api/admin/orders${statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ''}`),
    ]);

    renderKpis(summary);
    renderAdminProducts(summary.products || []);
    renderOrdersTable(ordersRes.orders || []);
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderKpis(summary) {
  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <span>Total Pendapatan</span>
      <strong>${formatRp(summary.total_revenue)}</strong>
    </div>
    <div class="kpi-card">
      <span>Total Cup Terjual</span>
      <strong>${summary.total_cups_sold} cup</strong>
    </div>
    <div class="kpi-card">
      <span>Pesanan Pending</span>
      <strong>${summary.pending_orders}</strong>
    </div>
    <div class="kpi-card">
      <span>Total Stok Tersisa</span>
      <strong>${summary.total_stock} cup</strong>
    </div>
  `;
}

function renderAdminProducts(products) {
  const grid = document.getElementById('adminProductsGrid');
  grid.innerHTML = products
    .map(
      (p) => `
      <div class="info-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
          <strong style="font-size:1.05rem;color:var(--cocoa);">${escapeHtml(p.name)}</strong>
          <span class="status-pill ${p.is_active ? 'status-selesai' : 'status-dibatalkan'}">
            ${p.is_active ? 'Aktif' : 'Nonaktif'}
          </span>
        </div>
        <div class="form-group">
          <label>Stok (Cup)</label>
          <input type="number" min="0" class="input" id="stock-${p.id}" value="${p.stock}" />
        </div>
        <div class="form-group">
          <label>Harga per Cup (Rp)</label>
          <input type="number" min="500" step="500" class="input" id="price-${p.id}" value="${p.price}" />
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-save-product="${p.id}">
            Simpan Perubahan
          </button>
          <button type="button" class="btn btn-outline btn-sm" data-toggle-product="${p.id}" data-active="${p.is_active ? 1 : 0}">
            ${p.is_active ? 'Nonaktifkan' : 'Aktifkan'}
          </button>
        </div>
      </div>
    `
    )
    .join('');

  grid.querySelectorAll('[data-save-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.saveProduct;
      const stock = Number(document.getElementById(`stock-${id}`).value);
      const price = Number(document.getElementById(`price-${id}`).value);
      try {
        await adminFetch(`/api/admin/products/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stock, price }),
        });
        showToast('Produk berhasil diperbarui!');
        loadDashboard();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });

  grid.querySelectorAll('[data-toggle-product]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.toggleProduct;
      const isCurrentlyActive = btn.dataset.active === '1';
      try {
        await adminFetch(`/api/admin/products/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ is_active: !isCurrentlyActive }),
        });
        showToast('Status varian diperbarui!');
        loadDashboard();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

function formatWaLink(phone, code) {
  const digits = String(phone || '').replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  const text = encodeURIComponent(`Halo, ini dari Pudora mengenai pesanan ${code}.`);
  return `https://wa.me/${intl}?text=${text}`;
}

function renderOrdersTable(orders) {
  const tbody = document.getElementById('ordersTableBody');
  if (!orders.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">
          Belum ada pesanan pada filter ini.
        </td>
      </tr>
    `;
    return;
  }

  const statuses = [
    ['pending', 'Menunggu Konfirmasi'],
    ['diproses', 'Sedang Disiapkan'],
    ['siap_diambil', 'Siap Diambil / Diantar'],
    ['selesai', 'Selesai'],
    ['dibatalkan', 'Dibatalkan'],
  ];

  tbody.innerHTML = orders
    .map((o) => {
      const dateStr = new Date(o.created_at).toLocaleString('id-ID', {
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const itemsList = (o.items || [])
        .map((i) => `${escapeHtml(i.product_name)} ×${i.quantity}`)
        .join('<br />');
      const optionsHtml = statuses
        .map(
          ([val, label]) =>
            `<option value="${val}" ${o.status === val ? 'selected' : ''}>${label}</option>`
        )
        .join('');

      return `
        <tr>
          <td>
            <strong>${escapeHtml(o.order_code)}</strong>
            <div class="muted" style="font-size:0.78rem;">${escapeHtml(dateStr)}</div>
          </td>
          <td>
            <strong>${escapeHtml(o.customer_name)}</strong>
            <div>
              <a href="${formatWaLink(o.customer_phone, o.order_code)}" target="_blank" rel="noopener noreferrer" style="color:var(--wa);font-weight:700;">
                ${escapeHtml(o.customer_phone)}
              </a>
            </div>
          </td>
          <td>${itemsList}</td>
          <td>
            <strong>${o.delivery_method === 'pickup' ? 'Ambil di Blok L' : 'Antar'}</strong>
            <div class="muted" style="font-size:0.8rem;">${escapeHtml(o.delivery_address)}</div>
            ${o.notes ? `<div class="muted" style="font-size:0.78rem;">Catatan: ${escapeHtml(o.notes)}</div>` : ''}
          </td>
          <td>
            <strong>${formatRp(o.total_price)}</strong>
            <div class="muted" style="font-size:0.78rem;">${o.total_cups} cup (${escapeHtml(o.payment_method.toUpperCase())})</div>
          </td>
          <td>
            <select class="select order-status-select" data-order-id="${o.id}" style="min-width:170px;">
              ${optionsHtml}
            </select>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('.order-status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const id = sel.dataset.orderId;
      try {
        await adminFetch(`/api/admin/orders/${id}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: sel.value }),
        });
        showToast('Status pesanan diperbarui!');
        loadDashboard();
      } catch (err) {
        showToast(err.message, true);
        loadDashboard();
      }
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = document.getElementById('adminPinInput').value.trim();
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'PIN salah.');
      setPin(pin);
      showDashboard();
      loadDashboard();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', () => {
    clearPin();
    showLogin();
  });

  document.getElementById('refreshAdminBtn').addEventListener('click', loadDashboard);
  document.getElementById('statusFilter').addEventListener('change', loadDashboard);

  if (getPin()) {
    showDashboard();
    loadDashboard();
  } else {
    showLogin();
  }
});
