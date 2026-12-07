const path = require('node:path');

const STORE_CONFIG = {
  storeName: 'Pudora',
  tagline: 'Pudding Cup Lembut, Segar & Lumer di Mulut',
  cupPrice: 3000,
  whatsappLocal: '085608130132',
  whatsappInternational: '6285608130132',
  storeAddress: 'Perumahan Griya Inti Permata Blok L',
  openHours: 'Setiap Hari, 08.00 – 21.00 WIB',
  port: Number(process.env.PORT) || 3000,
  adminPin: process.env.ADMIN_PIN || 'pudora2026',
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'pudora.db'),
};

module.exports = STORE_CONFIG;
