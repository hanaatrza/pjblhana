const path = require('node:path');
const express = require('express');
const cors = require('cors');
const STORE_CONFIG = require('./config');
const { createDatabase, ALLOWED_STATUSES } = require('./db');
const { buildWhatsAppOrderUrl, buildDirectWhatsAppUrl } = require('./whatsapp');

function createApp(options = {}) {
  const dbPath = options.dbPath || STORE_CONFIG.dbPath;
  const adminPin = options.adminPin || STORE_CONFIG.adminPin;
  const store = createDatabase(dbPath);
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  function requireAdmin(req, res, next) {
    const headerPin = req.get('x-admin-pin') || '';
    const authHeader = req.get('authorization') || '';
    const bearerPin = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const provided = headerPin || bearerPin;

    if (!provided || provided !== adminPin) {
      return res.status(401).json({ error: 'PIN Admin salah atau tidak ditemukan.' });
    }
    return next();
  }

  // Health & Store Metadata
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'pudora-marketplace', timestamp: new Date().toISOString() });
  });

  app.get('/api/store', (_req, res) => {
    res.json({
      storeName: STORE_CONFIG.storeName,
      tagline: STORE_CONFIG.tagline,
      cupPrice: STORE_CONFIG.cupPrice,
      whatsappLocal: STORE_CONFIG.whatsappLocal,
      whatsappInternational: STORE_CONFIG.whatsappInternational,
      whatsappDirectUrl: buildDirectWhatsAppUrl(),
      storeAddress: STORE_CONFIG.storeAddress,
      openHours: STORE_CONFIG.openHours,
    });
  });

  // Public Products
  app.get('/api/products', (_req, res) => {
    const products = store.listProducts({ includeInactive: false });
    res.json({ products });
  });

  // Public Order Creation
  app.post('/api/orders', (req, res, next) => {
    try {
      const order = store.createOrder(req.body || {});
      const whatsappUrl = buildWhatsAppOrderUrl(order);
      res.status(201).json({
        order,
        whatsapp_url: whatsappUrl,
      });
    } catch (err) {
      next(err);
    }
  });

  // Public Order Tracking (masked phone for privacy)
  app.get('/api/orders/track/:code', (req, res) => {
    const order = store.getOrderByCode(req.params.code);
    if (!order) {
      return res.status(404).json({ error: 'Kode pesanan tidak ditemukan. Periksa kembali kode Anda.' });
    }

    const phone = String(order.customer_phone || '');
    const maskedPhone =
      phone.length > 6 ? `${phone.slice(0, 4)}****${phone.slice(-3)}` : '****';

    return res.json({
      order: {
        order_code: order.order_code,
        customer_name: order.customer_name,
        customer_phone_masked: maskedPhone,
        delivery_method: order.delivery_method,
        delivery_address:
          order.delivery_method === 'pickup' ? STORE_CONFIG.storeAddress : order.delivery_address,
        payment_method: order.payment_method,
        total_cups: order.total_cups,
        total_price: order.total_price,
        status: order.status,
        items: order.items,
        created_at: order.created_at,
        updated_at: order.updated_at,
      },
      whatsapp_url: buildWhatsAppOrderUrl(order),
    });
  });

  // Public Reviews
  app.get('/api/reviews', (_req, res) => {
    const reviews = store.listReviews(20);
    res.json({ reviews });
  });

  app.post('/api/reviews', (req, res, next) => {
    try {
      const review = store.createReview(req.body || {});
      res.status(201).json({ review });
    } catch (err) {
      next(err);
    }
  });

  // Admin Endpoints
  app.post('/api/admin/login', (req, res) => {
    const pin = String((req.body && req.body.pin) || '').trim();
    if (pin !== adminPin) {
      return res.status(401).json({ ok: false, error: 'PIN Admin salah.' });
    }
    return res.json({ ok: true });
  });

  app.get('/api/admin/summary', requireAdmin, (_req, res) => {
    const summary = store.getDashboardSummary();
    res.json(summary);
  });

  app.get('/api/admin/orders', requireAdmin, (req, res) => {
    const status = req.query.status ? String(req.query.status) : undefined;
    const orders = store.listOrders({ status });
    res.json({ orders, allowed_statuses: ALLOWED_STATUSES });
  });

  app.patch('/api/admin/orders/:id/status', requireAdmin, (req, res, next) => {
    try {
      const status = String((req.body && req.body.status) || '').trim();
      const order = store.updateOrderStatus(req.params.id, status);
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/admin/products', requireAdmin, (_req, res) => {
    const products = store.listProducts({ includeInactive: true });
    res.json({ products });
  });

  app.patch('/api/admin/products/:id', requireAdmin, (req, res) => {
    const updated = store.updateProduct(req.params.id, req.body || {});
    if (!updated) {
      return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    }
    return res.json({ product: updated });
  });

  // Clean HTML routes
  app.get('/admin', (_req, res) => {
    res.sendFile(path.join(publicDir, 'admin.html'));
  });

  // Error handler
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    res.status(status).json({
      error: err.message || 'Terjadi kesalahan pada server Pudora.',
    });
  });

  app.locals.store = store;
  return app;
}

const app = createApp();
app.createApp = createApp;

module.exports = app;