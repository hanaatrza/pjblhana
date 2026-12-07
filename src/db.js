const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const STORE_CONFIG = require('./config');

const ALLOWED_STATUSES = ['pending', 'diproses', 'siap_diambil', 'selesai', 'dibatalkan'];
const ALLOWED_DELIVERY = ['pickup', 'delivery'];
const ALLOWED_PAYMENT = ['cod', 'transfer', 'qris'];

function nowIso() {
  return new Date().toISOString();
}

function generateOrderCode() {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `PDR-${rand}`;
}

function createDatabase(dbPath = STORE_CONFIG.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      flavor TEXT NOT NULL,
      description TEXT NOT NULL,
      price INTEGER NOT NULL DEFAULT 3000,
      stock INTEGER NOT NULL DEFAULT 0,
      image_url TEXT NOT NULL,
      badge TEXT DEFAULT '',
      accent_color TEXT DEFAULT '#f59e0b',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      delivery_method TEXT NOT NULL,
      delivery_address TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'cod',
      notes TEXT NOT NULL DEFAULT '',
      total_cups INTEGER NOT NULL,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      unit_price INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      subtotal INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_name TEXT NOT NULL,
      variant TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  seedInitialData(db);

  function listProducts({ includeInactive = false } = {}) {
    const sql = includeInactive
      ? 'SELECT * FROM products ORDER BY sort_order ASC, id ASC'
      : 'SELECT * FROM products WHERE is_active = 1 ORDER BY sort_order ASC, id ASC';
    return db.prepare(sql).all();
  }

  function getProductById(id) {
    return db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id));
  }

  function updateProduct(id, updates) {
    const existing = getProductById(id);
    if (!existing) {
      return null;
    }

    const nextStock =
      updates.stock !== undefined ? Math.max(0, Math.floor(Number(updates.stock))) : existing.stock;
    const nextPrice =
      updates.price !== undefined && Number(updates.price) > 0
        ? Math.floor(Number(updates.price))
        : existing.price;
    const nextDescription =
      updates.description !== undefined && String(updates.description).trim()
        ? String(updates.description).trim()
        : existing.description;
    const nextBadge =
      updates.badge !== undefined ? String(updates.badge).trim() : existing.badge;
    const nextActive =
      updates.is_active !== undefined ? (updates.is_active ? 1 : 0) : existing.is_active;

    db.prepare(
      `UPDATE products
       SET stock = ?, price = ?, description = ?, badge = ?, is_active = ?
       WHERE id = ?`
    ).run(nextStock, nextPrice, nextDescription, nextBadge, nextActive, existing.id);

    return getProductById(existing.id);
  }

  function attachItemsToOrders(orders) {
    if (!orders.length) return [];
    const stmt = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
    return orders.map((order) => ({
      ...order,
      items: stmt.all(order.id),
    }));
  }

  function createOrder(payload) {
    const customerName = String(payload.customer_name || '').trim();
    const customerPhone = String(payload.customer_phone || '').trim();
    const deliveryMethod = ALLOWED_DELIVERY.includes(payload.delivery_method)
      ? payload.delivery_method
      : 'pickup';
    const deliveryAddress =
      deliveryMethod === 'pickup'
        ? STORE_CONFIG.storeAddress
        : String(payload.delivery_address || '').trim();
    const paymentMethod = ALLOWED_PAYMENT.includes(payload.payment_method)
      ? payload.payment_method
      : 'cod';
    const notes = String(payload.notes || '').trim();
    const rawItems = Array.isArray(payload.items) ? payload.items : [];

    if (!customerName || customerName.length < 2) {
      throw Object.assign(new Error('Nama pemesan wajib diisi minimal 2 huruf.'), { status: 400 });
    }
    if (!customerPhone || customerPhone.replace(/\D/g, '').length < 8) {
      throw Object.assign(new Error('Nomor WhatsApp tidak valid.'), { status: 400 });
    }
    if (deliveryMethod === 'delivery' && deliveryAddress.length < 5) {
      throw Object.assign(new Error('Alamat pengantaran wajib diisi jika memilih Antar.'), {
        status: 400,
      });
    }
    if (!rawItems.length) {
      throw Object.assign(new Error('Pilih minimal 1 cup pudding untuk memesan.'), { status: 400 });
    }

    // Merge duplicate product_id entries safely
    const mergedMap = new Map();
    for (const item of rawItems) {
      const productId = Number(item.product_id);
      const qty = Math.floor(Number(item.quantity));
      if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(qty) || qty <= 0) {
        throw Object.assign(new Error('Jumlah item pesanan tidak valid.'), { status: 400 });
      }
      mergedMap.set(productId, (mergedMap.get(productId) || 0) + qty);
    }

    const timestamp = nowIso();
    let createdOrderId = null;

    db.exec('BEGIN IMMEDIATE');
    try {
      const resolvedItems = [];
      let totalCups = 0;
      let totalPrice = 0;

      const selectProduct = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1');
      const decrementStock = db.prepare(
        'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?'
      );

      for (const [productId, quantity] of mergedMap.entries()) {
        const product = selectProduct.get(productId);
        if (!product) {
          throw Object.assign(new Error(`Produk dengan ID ${productId} tidak tersedia.`), {
            status: 404,
          });
        }
        if (product.stock < quantity) {
          throw Object.assign(
            new Error(
              `Stok ${product.name} tidak mencukupi (tersisa ${product.stock} cup, diminta ${quantity} cup).`
            ),
            { status: 409 }
          );
        }

        const result = decrementStock.run(quantity, productId, quantity);
        if (result.changes === 0) {
          throw Object.assign(new Error(`Stok ${product.name} baru saja habis.`), { status: 409 });
        }

        const subtotal = product.price * quantity;
        totalCups += quantity;
        totalPrice += subtotal;
        resolvedItems.push({
          product_id: product.id,
          product_name: product.name,
          unit_price: product.price,
          quantity,
          subtotal,
        });
      }

      let orderCode = generateOrderCode();
      while (db.prepare('SELECT 1 FROM orders WHERE order_code = ?').get(orderCode)) {
        orderCode = generateOrderCode();
      }

      const insertOrder = db.prepare(`
        INSERT INTO orders (
          order_code, customer_name, customer_phone, delivery_method,
          delivery_address, payment_method, notes, total_cups, total_price,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      `);

      const orderInfo = insertOrder.run(
        orderCode,
        customerName,
        customerPhone,
        deliveryMethod,
        deliveryAddress,
        paymentMethod,
        notes,
        totalCups,
        totalPrice,
        timestamp,
        timestamp
      );

      createdOrderId = Number(orderInfo.lastInsertRowid);

      const insertItem = db.prepare(`
        INSERT INTO order_items (
          order_id, product_id, product_name, unit_price, quantity, subtotal
        ) VALUES (?, ?, ?, ?, ?, ?)
      `);

      for (const item of resolvedItems) {
        insertItem.run(
          createdOrderId,
          item.product_id,
          item.product_name,
          item.unit_price,
          item.quantity,
          item.subtotal
        );
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(createdOrderId);
    return attachItemsToOrders([order])[0];
  }

  function getOrderByCode(orderCode) {
    const cleanCode = String(orderCode || '').trim().toUpperCase();
    if (!cleanCode) return null;
    const order = db.prepare('SELECT * FROM orders WHERE order_code = ?').get(cleanCode);
    if (!order) return null;
    return attachItemsToOrders([order])[0];
  }

  function listOrders({ status } = {}) {
    let rows;
    if (status && ALLOWED_STATUSES.includes(status)) {
      rows = db
        .prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC, id DESC')
        .all(status);
    } else {
      rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC').all();
    }
    return attachItemsToOrders(rows);
  }

  function updateOrderStatus(orderId, nextStatus) {
    if (!ALLOWED_STATUSES.includes(nextStatus)) {
      throw Object.assign(new Error('Status pesanan tidak valid.'), { status: 400 });
    }

    const id = Number(orderId);
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
      if (!existing) {
        throw Object.assign(new Error('Pesanan tidak ditemukan.'), { status: 404 });
      }

      const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(id);

      // Restore stock if cancelling an active order
      if (existing.status !== 'dibatalkan' && nextStatus === 'dibatalkan') {
        const restoreStmt = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
        for (const item of items) {
          restoreStmt.run(item.quantity, item.product_id);
        }
      }

      // Deduct stock again if reopening a cancelled order
      if (existing.status === 'dibatalkan' && nextStatus !== 'dibatalkan') {
        const selectProduct = db.prepare('SELECT stock, name FROM products WHERE id = ?');
        const deductStmt = db.prepare(
          'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?'
        );
        for (const item of items) {
          const prod = selectProduct.get(item.product_id);
          if (!prod || prod.stock < item.quantity) {
            throw Object.assign(
              new Error(`Stok ${item.product_name} tidak cukup untuk mengaktifkan ulang pesanan.`),
              { status: 409 }
            );
          }
          deductStmt.run(item.quantity, item.product_id, item.quantity);
        }
      }

      db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(
        nextStatus,
        nowIso(),
        id
      );

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    return attachItemsToOrders([updated])[0];
  }

  function getDashboardSummary() {
    const totals = db
      .prepare(
        `SELECT
          COUNT(*) AS total_orders,
          COALESCE(SUM(CASE WHEN status != 'dibatalkan' THEN total_cups ELSE 0 END), 0) AS total_cups_sold,
          COALESCE(SUM(CASE WHEN status != 'dibatalkan' THEN total_price ELSE 0 END), 0) AS total_revenue,
          COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_orders,
          COALESCE(SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END), 0) AS completed_orders
        FROM orders`
      )
      .get();

    const products = listProducts({ includeInactive: true });
    const totalStock = products.reduce((sum, p) => sum + p.stock, 0);

    return {
      ...totals,
      total_stock: totalStock,
      products,
    };
  }

  function listReviews(limit = 12) {
    return db
      .prepare('SELECT * FROM reviews ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(Math.max(1, Math.min(50, Number(limit) || 12)));
  }

  function createReview({ customer_name, variant, rating, comment }) {
    const name = String(customer_name || '').trim();
    const chosenVariant = String(variant || 'Vanila + Coklat').trim();
    const stars = Math.floor(Number(rating));
    const text = String(comment || '').trim();

    if (!name || name.length < 2) {
      throw Object.assign(new Error('Nama minimal 2 huruf.'), { status: 400 });
    }
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      throw Object.assign(new Error('Rating harus antara 1 sampai 5.'), { status: 400 });
    }
    if (!text || text.length < 4) {
      throw Object.assign(new Error('Ulasan minimal 4 karakter.'), { status: 400 });
    }

    const createdAt = nowIso();
    const res = db
      .prepare(
        `INSERT INTO reviews (customer_name, variant, rating, comment, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(name, chosenVariant, stars, text, createdAt);

    return db.prepare('SELECT * FROM reviews WHERE id = ?').get(Number(res.lastInsertRowid));
  }

  return {
    db,
    listProducts,
    getProductById,
    updateProduct,
    createOrder,
    getOrderByCode,
    listOrders,
    updateOrderStatus,
    getDashboardSummary,
    listReviews,
    createReview,
    close: () => db.close(),
  };
}

function seedInitialData(db) {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM products').get();
  if (countRow.count === 0) {
    const now = nowIso();
    const insert = db.prepare(`
      INSERT INTO products (
        slug, name, flavor, description, price, stock, image_url,
        badge, accent_color, is_active, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    const initialProducts = [
      {
        slug: 'pudding-vanila',
        name: 'Pudding Vanila',
        flavor: 'Vanila',
        description:
          'Pudding susu vanila lembut dengan aroma manis menenangkan, tekstur silky yang lumer di mulut. Cocok untuk camilan santai semua usia.',
        price: 3000,
        stock: 40,
        image_url: '/images/pudding-vanila.jpg',
        badge: 'Lembut & Creamy',
        accent_color: '#eab308',
        sort_order: 1,
      },
      {
        slug: 'pudding-coklat',
        name: 'Pudding Coklat',
        flavor: 'Coklat',
        description:
          'Pudding coklat pekat nan rich dengan rasa kakao premium yang pas manisnya, dingin dan segar langsung dari kulkas.',
        price: 3000,
        stock: 40,
        image_url: '/images/pudding-coklat.jpg',
        badge: 'Favorit Coklat',
        accent_color: '#78350f',
        sort_order: 2,
      },
      {
        slug: 'pudding-vanila-coklat',
        name: 'Pudding Vanila + Coklat',
        flavor: 'Vanila + Coklat',
        description:
          'Perpaduan dua lapis sempurna antara creamy vanila dan rich coklat dalam satu cup. Dua rasa favorit tanpa harus memilih!',
        price: 3000,
        stock: 45,
        image_url: '/images/pudding-mix.jpg',
        badge: 'Best Seller',
        accent_color: '#b45309',
        sort_order: 3,
      },
    ];

    for (const p of initialProducts) {
      insert.run(
        p.slug,
        p.name,
        p.flavor,
        p.description,
        p.price,
        p.stock,
        p.image_url,
        p.badge,
        p.accent_color,
        p.sort_order,
        now
      );
    }
  }

  const reviewCount = db.prepare('SELECT COUNT(*) AS count FROM reviews').get();
  if (reviewCount.count === 0) {
    const now = nowIso();
    const insertReview = db.prepare(`
      INSERT INTO reviews (customer_name, variant, rating, comment, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    const starterReviews = [
      {
        customer_name: 'Nadia (Blok L)',
        variant: 'Vanila + Coklat',
        rating: 5,
        comment: 'Lembut banget dan manisnya pas! Harga Rp 3.000 beneran worth it buat stok kulkas.',
      },
      {
        customer_name: 'Rizky Pratama',
        variant: 'Coklat',
        rating: 5,
        comment: 'Coklatnya berasa rich, nggak bikin eneg. Pesan lewat WA responnya cepet banget.',
      },
      {
        customer_name: 'Ibu Sinta',
        variant: 'Vanila',
        rating: 5,
        comment: 'Anak-anak suka banget yang varian vanila. Ambil langsung di Blok L gampang dan fresh.',
      },
    ];

    for (const r of starterReviews) {
      insertReview.run(r.customer_name, r.variant, r.rating, r.comment, now);
    }
  }
}

module.exports = {
  createDatabase,
  ALLOWED_STATUSES,
};
