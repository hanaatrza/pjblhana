const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

describe('Pudora Marketplace Fullstack API', () => {
  let server;
  let baseUrl;
  let app;

  before(async () => {
    app = createApp({ dbPath: ':memory:', adminPin: 'testpin123' });
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    app.locals.store.close();
  });

  it('returns store metadata with WA 085608130132 and Griya Inti Permata Blok L', async () => {
    const res = await fetch(`${baseUrl}/api/store`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.storeName, 'Pudora');
    assert.equal(data.cupPrice, 3000);
    assert.equal(data.whatsappLocal, '085608130132');
    assert.equal(data.storeAddress, 'Perumahan Griya Inti Permata Blok L');
  });

  it('seeds all 3 pudding variants at Rp 3.000 per cup', async () => {
    const res = await fetch(`${baseUrl}/api/products`);
    assert.equal(res.status, 200);
    const { products } = await res.json();
    assert.equal(products.length, 3);
    const flavors = products.map((p) => p.flavor);
    assert.deepEqual(flavors, ['Vanila', 'Coklat', 'Vanila + Coklat']);
    for (const p of products) {
      assert.equal(p.price, 3000);
      assert.ok(p.stock > 0);
    }
  });

  it('creates an order, computes total server-side, decrements stock, and builds WA link', async () => {
    const prodRes = await fetch(`${baseUrl}/api/products`);
    const { products } = await prodRes.json();
    const initialVanilaStock = products[0].stock;

    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: 'Hana',
        customer_phone: '085611223344',
        delivery_method: 'pickup',
        payment_method: 'cod',
        notes: 'Ambil sore',
        items: [
          { product_id: products[0].id, quantity: 2 },
          { product_id: products[2].id, quantity: 3 },
        ],
      }),
    });

    assert.equal(orderRes.status, 201);
    const { order, whatsapp_url } = await orderRes.json();
    assert.match(order.order_code, /^PDR-[A-F0-9]{6}$/);
    assert.equal(order.total_cups, 5);
    assert.equal(order.total_price, 15000);
    assert.equal(order.delivery_address, 'Perumahan Griya Inti Permata Blok L');
    assert.ok(whatsapp_url.startsWith('https://wa.me/6285608130132?text='));
    assert.ok(decodeURIComponent(whatsapp_url).includes(order.order_code));

    // Stock decremented
    const afterRes = await fetch(`${baseUrl}/api/products`);
    const afterData = await afterRes.json();
    assert.equal(afterData.products[0].stock, initialVanilaStock - 2);

    // Order tracking works with masked phone
    const trackRes = await fetch(`${baseUrl}/api/orders/track/${order.order_code}`);
    assert.equal(trackRes.status, 200);
    const trackData = await trackRes.json();
    assert.equal(trackData.order.order_code, order.order_code);
    assert.equal(trackData.order.customer_phone_masked, '0856****344');
  });

  it('handles admin authentication, status update, and stock restoration on cancel', async () => {
    const unauth = await fetch(`${baseUrl}/api/admin/orders`);
    assert.equal(unauth.status, 401);

    const listRes = await fetch(`${baseUrl}/api/admin/orders`, {
      headers: { 'x-admin-pin': 'testpin123' },
    });
    assert.equal(listRes.status, 200);
    const { orders } = await listRes.json();
    assert.equal(orders.length, 1);

    const beforeProducts = (await (await fetch(`${baseUrl}/api/products`)).json()).products;
    const stockBeforeCancel = beforeProducts[0].stock;

    const cancelRes = await fetch(`${baseUrl}/api/admin/orders/${orders[0].id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-pin': 'testpin123',
      },
      body: JSON.stringify({ status: 'dibatalkan' }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelled = await cancelRes.json();
    assert.equal(cancelled.order.status, 'dibatalkan');

    const afterProducts = (await (await fetch(`${baseUrl}/api/products`)).json()).products;
    assert.equal(afterProducts[0].stock, stockBeforeCancel + 2);
  });

  it('allows creating and listing customer reviews', async () => {
    const postRes = await fetch(`${baseUrl}/api/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: 'Budi',
        variant: 'Coklat',
        rating: 5,
        comment: 'Coklatnya mantap dan murah cuma 3000!',
      }),
    });
    assert.equal(postRes.status, 201);

    const listRes = await fetch(`${baseUrl}/api/reviews`);
    assert.equal(listRes.status, 200);
    const { reviews } = await listRes.json();
    assert.ok(reviews.some((r) => r.customer_name === 'Budi'));
  });
});
