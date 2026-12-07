# 🍮 Pudora — Marketplace Pudding Cup Fullstack

Website marketplace fullstack untuk **Pudora**, menyediakan 3 varian rasa pudding cup (**Vanila**, **Coklat**, dan **Vanila + Coklat**) dengan harga **Rp 3.000 / cup**. Responsif untuk HP, tablet, dan laptop/PC.

## Fitur Utama
- **3 Varian Rasa (Rp 3.000/cup)**:
  - Pudding Vanila
  - Pudding Coklat
  - Pudding Vanila + Coklat
- **Pemesanan Online + Integrasi WhatsApp (`085608130132`)**:
  - Keranjang belanja & paket cepat (3 cup, 6 cup, 12 cup)
  - Pilihan **Ambil di Tempat** (`Perumahan Griya Inti Permata Blok L`) atau **Antar / COD**
  - Otomatis menghasilkan kode pesanan (`PDR-XXXXXX`) dan tautan WhatsApp berisi rincian lengkap pesanan
- **Cek Status Pesanan Real-Time** (`#lacak`) menggunakan kode pesanan
- **Ulasan Pembeli** (`#ulasan`) tersimpan di database SQLite
- **Dashboard Admin Penjual** (`/admin`) untuk mengelola stok cup, harga, status aktif varian, dan memperbarui status pesanan (`pending`, `diproses`, `siap_diambil`, `selesai`, `dibatalkan`)
- **Multi-Device (HP, Tablet, Laptop)**:
  - Desain *mobile-first* dengan sticky cart bar di HP & drawer checkout
  - Server berjalan di `0.0.0.0:3000` sehingga HP atau perangkat lain di Wi-Fi yang sama dapat langsung membuka website lewat alamat IP lokal

## Cara Menjalankan
1. Install dependensi (jika belum):
   ```powershell
   npm install
   ```
2. Jalankan server:
   ```powershell
   npm start
   ```
3. Buka di browser:
   - **Laptop/PC**: `http://localhost:3000`
   - **HP / Device lain (Wi-Fi yang sama)**: gunakan URL LAN yang tercetak di terminal saat server dijalankan (contoh: `http://192.168.x.x:3000`)
   - **Dashboard Admin**: `http://localhost:3000/admin` (PIN default: `pudora2026`, bisa diubah lewat environment variable `ADMIN_PIN`)

## Menjalankan Pengujian Otomatis
```powershell
npm test
```
