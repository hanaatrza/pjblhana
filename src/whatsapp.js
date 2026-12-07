const STORE_CONFIG = require('./config');

function formatRupiah(amount) {
  return `Rp ${Number(amount || 0).toLocaleString('id-ID')}`;
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return digits;
}

function buildWhatsAppOrderUrl(order) {
  const itemLines = (order.items || [])
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.product_name} x${item.quantity} = ${formatRupiah(item.subtotal)}`
    )
    .join('\n');

  const deliveryLabel =
    order.delivery_method === 'pickup'
      ? `Ambil Langsung di ${STORE_CONFIG.storeAddress}`
      : `Antar ke Alamat (${order.delivery_address || 'Konfirmasi via WA'})`;

  const paymentLabels = {
    cod: 'Bayar di Tempat / COD',
    transfer: 'Transfer Bank',
    qris: 'QRIS',
  };

  const lines = [
    `Halo *${STORE_CONFIG.storeName}*! Saya mau pesan pudding cup:`,
    ``,
    `*Kode Pesanan:* ${order.order_code}`,
    `*Nama:* ${order.customer_name}`,
    `*No. WA:* ${order.customer_phone}`,
    ``,
    `*Rincian Pesanan:*`,
    itemLines,
    ``,
    `*Total Cup:* ${order.total_cups} cup`,
    `*Total Bayar:* ${formatRupiah(order.total_price)}`,
    `*Pengambilan:* ${deliveryLabel}`,
    `*Pembayaran:* ${paymentLabels[order.payment_method] || order.payment_method}`,
  ];

  if (order.notes && order.notes.trim()) {
    lines.push(`*Catatan:* ${order.notes.trim()}`);
  }

  lines.push(``, `Mohon konfirmasi pesanannya ya. Terima kasih!`);

  const encoded = encodeURIComponent(lines.join('\n'));
  return `https://wa.me/${STORE_CONFIG.whatsappInternational}?text=${encoded}`;
}

function buildDirectWhatsAppUrl(customMessage) {
  const msg =
    customMessage ||
    `Halo *${STORE_CONFIG.storeName}*, saya mau tanya atau pesan pudding cup Rp 3.000 (Vanila / Coklat / Vanila + Coklat).`;
  return `https://wa.me/${STORE_CONFIG.whatsappInternational}?text=${encodeURIComponent(msg)}`;
}

module.exports = {
  formatRupiah,
  normalizePhone,
  buildWhatsAppOrderUrl,
  buildDirectWhatsAppUrl,
};
