# ReactPay — REST API Reaksi WhatsApp Channel

Panel + REST API reaksi WhatsApp Channel dengan **API key buatan sendiri**, **saldo koin**, **top up QRIS**, riwayat pembelian & pembayaran, login/register, dan **panel owner**. UI bergaya *liquid glass*. Backend Express, siap deploy ke **Railway** dan **Vercel**.

## Fitur

- Register / login (password di-hash scrypt, sesi token bertanda tangan HMAC)
- API key per pengguna (`RX-...`), bisa dibuat ulang
- Pesan reaksi dari web atau lewat REST API
- Saldo koin, top up via **QRIS dinamis** (dibuat dari QRIS statis milik provider, lengkap CRC16) dengan kode unik 1–99
- Konfirmasi pembayaran otomatis lewat webhook, atau manual oleh owner
- Riwayat pembelian reaksi dan riwayat pembayaran QRIS
- Panel owner: ringkasan, pengguna (±koin, blokir), layanan (CRUD), top up (setujui/tolak), order (selesaikan/gagalkan + refund), pengaturan

## Jalankan lokal

```bash
npm install
cp .env.example .env   # isi lalu export, atau set variabel di shell
APP_SECRET=rahasia OWNER_USERNAME=owner OWNER_PASSWORD=passwordku npm start
# buka http://localhost:3000
```

Login owner memakai `OWNER_USERNAME` / `OWNER_PASSWORD` (default `owner` / `owner123` — **wajib diganti**).

## Setup awal (di panel owner → Pengaturan)

1. Tempel **QRIS statis** provider (teks diawali `000201...`).
2. Atur kurs (default Rp10 = 1 koin), batas top up, bonus daftar.
3. Salin **Webhook Secret**. Arahkan sistem mutasi/notifikasi QRIS kamu ke:
   ```
   POST /api/payment/webhook
   x-webhook-secret: <secret>
   { "total": 15042 }
   ```
   Total harus sama dengan total bayar (nominal + kode unik). Tanpa webhook, owner bisa menyetujui manual di tab Top Up.
4. (Opsional) isi **Upstream URL** worker reaksi milik provider. Tiap order akan di-POST ke sana:
   ```json
   { "order_id": 12, "service": "...", "link": "https://whatsapp.com/channel/...", "emojis": ["👍"], "quantity": 100 }
   ```
   Worker memperbarui status lewat `POST /api/provider/callback` (header `x-webhook-secret`, body `{ "order_id", "status", "delivered" }`).

> **Penting:** tanpa Upstream URL, order berjalan dalam **mode simulasi** (progres otomatis, tidak ada reaksi sungguhan terkirim). Proyek ini adalah platform panel/API/pembayaran; pengiriman reaksi yang sebenarnya dilakukan oleh worker milikmu.

## REST API (header `x-api-key`)

| Method | Endpoint | Keterangan |
|---|---|---|
| GET | `/api/v1/balance` | Saldo koin |
| GET | `/api/v1/services` | Daftar layanan & harga |
| POST | `/api/v1/reaction` | Buat order `{service_id, link, emojis[], quantity}` |
| GET | `/api/v1/reaction/:id` | Status & progres order |
| GET | `/api/v1/history?limit=20` | Riwayat order |

```bash
curl -X POST https://DOMAIN/api/v1/reaction \
  -H "x-api-key: RX-xxxx" -H "Content-Type: application/json" \
  -d '{"service_id":1,"link":"https://whatsapp.com/channel/XXXX/123","emojis":["👍","❤️"],"quantity":100}'
```

Respons: `{ "status": true, "data": ... }` atau `{ "status": false, "message": "..." }`. Kode error: 400, 401, 402 (saldo kurang), 403, 404, 429, 502.

## Deploy ke Railway (disarankan)

1. Push ke GitHub → Railway → *New Project → Deploy from GitHub*.
2. Tambah **Volume** mount ke `/data`.
3. Variables: `APP_SECRET`, `OWNER_USERNAME`, `OWNER_PASSWORD`, `DATA_FILE=/data/db.json`.
4. Healthcheck sudah diatur di `railway.json` (`/api/health`).

## Deploy ke Vercel

1. Import repo di Vercel (sudah ada `vercel.json` + `api/index.js`).
2. Set `APP_SECRET`, `OWNER_USERNAME`, `OWNER_PASSWORD`.

> **Catatan Vercel:** filesystem serverless bersifat sementara (`/tmp`), jadi data bisa hilang saat instance dingin/redeploy. Untuk produksi di Vercel, ganti `lib/db.js` dengan database eksternal (Postgres/Turso/Upstash). Untuk penyimpanan permanen tanpa ubah kode, pakai Railway + Volume.

## Struktur

```
app.js          # Express app (semua route)
server.js       # listen() untuk Railway/lokal
api/index.js    # entry serverless Vercel
lib/db.js       # penyimpanan JSON
lib/qris.js     # QRIS statis -> dinamis + CRC16
public/         # UI liquid glass (index.html, style.css, app.js)
```
