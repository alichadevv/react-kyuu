'use strict';
// Penyimpanan JSON sederhana (tanpa dependensi native).
// Railway : set DATA_FILE ke path volume, mis. /data/db.json
// Vercel  : filesystem hanya /tmp (sementara). Untuk produksi di Vercel pakai database eksternal.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE =
  process.env.DATA_FILE ||
  (process.env.VERCEL ? '/tmp/reactkyuu-db.json' : path.join(__dirname, '..', 'data', 'database.json'));

let db = null;

const DEFAULT_SETTINGS = () => ({
  site_name: 'React Kyuu',
  rupiah_per_coin: 1000, // Rp10 = 1 koin
  min_topup: 5000,
  max_topup: 5000000,
  topup_expire_min: 15,
  register_bonus: 10,
  qris_static: '00020101021126570011ID.DANA.WWW011893600915302462830802090246283080303UMI51440014ID.CO.QRIS.WWW0215ID10265251075400303UMI5204729853033605802ID5909Yuki Shop6013Kab. Banyumas6105531966304C163', // string QRIS statis milik provider (diawali 000201...)
  qris_merchant: 'Yuki Shop',
  webhook_secret: crypto.randomBytes(16).toString('hex'),
  upstream_url: '', // opsional: endpoint worker reaksi milik provider sendiri
  upstream_key: ''
});

function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    db = null;
  }
  if (!db) {
    db = {
      users: [],
      services: [],
      orders: [],
      topups: [],
      settings: DEFAULT_SETTINGS(),
      seq: { user: 0, order: 0, topup: 0, service: 0 }
    };
  }
  db.settings = Object.assign(DEFAULT_SETTINGS(), db.settings || {});
  return db;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('[db] gagal menyimpan:', e.message);
  }
}

function nextId(kind) {
  const d = load();
  d.seq[kind] = (d.seq[kind] || 0) + 1;
  return d.seq[kind];
}

module.exports = { load, save, nextId, FILE };
