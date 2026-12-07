const os = require('node:os');
const STORE_CONFIG = require('./src/config');
const { createApp } = require('./src/app');

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];
  for (const ifaceList of Object.values(interfaces)) {
    if (!ifaceList) continue;
    for (const iface of ifaceList) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

const app = createApp();
const port = STORE_CONFIG.port;

const server = app.listen(port, '0.0.0.0', () => {
  const lanUrls = getLanUrls(port);
  console.log('\n==================================================');
  console.log(`  🍮 ${STORE_CONFIG.storeName} Marketplace Server Aktif!`);
  console.log('==================================================');
  console.log(`  Laptop / Lokal : http://localhost:${port}`);
  if (lanUrls.length > 0) {
    lanUrls.forEach((url) => {
      console.log(`  HP / Device Lain (Wi-Fi sama): ${url}`);
    });
  }
  console.log(`  Dashboard Admin : http://localhost:${port}/admin`);
  console.log(`  PIN Admin Default: ${STORE_CONFIG.adminPin}`);
  console.log(`  WhatsApp Order  : ${STORE_CONFIG.whatsappLocal}`);
  console.log(`  Alamat Pickup   : ${STORE_CONFIG.storeAddress}`);
  console.log('==================================================\n');
});

function shutdown() {
  server.close(() => {
    if (app.locals.store) {
      app.locals.store.close();
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
