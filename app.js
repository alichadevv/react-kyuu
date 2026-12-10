'use strict';
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { load, save, nextId } = require('./lib/db');
const { toDynamic, inspect } = require('./lib/qris');
const { qrSvg } = require('./lib/qrsvg');

function qrisInfo(str) {
  const i = inspect(str);
  return {
    crc_ok: i.crc_ok, type: i.type, has_amount: i.has_amount, merchant: i.merchant, city: i.city,
    mcc: i.mcc, currency: i.currency, country: i.country, accounts: i.accounts, length: i.length
  };
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));

const SECRET = process.env.APP_SECRET || 'dev-secret-ganti-di-production';
if (!process.env.APP_SECRET) console.warn('[warn] APP_SECRET belum diset. Wajib diset di production.');

// ---------- util ----------
const now = () => Date.now();
const ok = (res, data, extra) => res.json(Object.assign({ status: true, data }, extra || {}));
const fail = (res, code, message) => res.status(code).json({ status: false, message });
const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((e) => {
    console.error(e);
    fail(res, 500, 'Terjadi kesalahan server');
  });

function hashPw(pw, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(pw, salt, 32).toString('hex');
  return salt + ':' + h;
}
function checkPw(pw, stored) {
  const [salt, h] = String(stored).split(':');
  const t = crypto.scryptSync(pw, salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(t, 'hex'));
}
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function verify(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const exp = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > now() ? p : null;
  } catch (e) {
    return null;
  }
}
const newApiKey = () => 'RX-' + crypto.randomBytes(18).toString('hex');
const safeEq = (a, b) => {
  a = Buffer.from(String(a || ''));
  b = Buffer.from(String(b || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const hits = new Map();
function limiter(max, windowMs) {
  return (req, res, next) => {
    const k = req.ip + req.path;
    const t = now();
    const arr = (hits.get(k) || []).filter((x) => t - x < windowMs);
    arr.push(t);
    hits.set(k, arr);
    if (arr.length > max) return fail(res, 429, 'Terlalu banyak permintaan, coba lagi nanti');
    next();
  };
}

function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role,
    balance: u.balance,
    apikey: u.apikey,
    banned: !!u.banned,
    created_at: u.created_at
  };
}

// ---------- seed ----------
function seed() {
  const db = load();
  if (!db.users.some((u) => u.role === 'owner')) {
    const username = (process.env.OWNER_USERNAME || 'kyuu').toLowerCase();
    const password = process.env.OWNER_PASSWORD || 'kyuu1234#';
    db.users.push({
      id: nextId('user'),
      username,
      email: process.env.OWNER_EMAIL || 'dheriap248@gmail.com',
      password: hashPw(password),
      role: 'owner',
      balance: 99999999999999,
      apikey: newApiKey(),
      banned: false,
      created_at: now()
    });
    if (!process.env.OWNER_PASSWORD) console.warn('[warn] OWNER_PASSWORD belum diset, memakai default "owner123". Segera ganti.');
  }
  if (!db.services.length) {
    db.services.push(
      { id: nextId('service'), name: 'Reaksi Channel - Emoji Campur', description: 'Reaksi emoji acak pada postingan Channel WhatsApp', price: 1, min: 10, max: 10000, active: true, upstream_id: '' },
      { id: nextId('service'), name: 'Reaksi Channel - Emoji Pilihan', description: 'Pilih emoji sendiri (👍 ❤️ 😂 😮 😢 🙏)', price: 2, min: 10, max: 10000, active: true, upstream_id: '' }
    );
  }
  save();
}
seed();

// ---------- auth middleware ----------
function sessionAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const p = verify(h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!p) return fail(res, 401, 'Sesi tidak valid, silakan login');
  const u = load().users.find((x) => x.id === p.uid);
  if (!u) return fail(res, 401, 'Akun tidak ditemukan');
  if (u.banned) return fail(res, 403, 'Akun diblokir');
  req.user = u;
  next();
}
function apiKeyAuth(req, res, next) {
  const key = req.headers['x-api-key'] || req.query.apikey || (req.body && req.body.apikey);
  if (!key) return fail(res, 401, 'API key wajib (header x-api-key)');
  const u = load().users.find((x) => safeEq(x.apikey, key));
  if (!u) return fail(res, 401, 'API key tidak valid');
  if (u.banned) return fail(res, 403, 'Akun diblokir');
  req.user = u;
  next();
}
function ownerOnly(req, res, next) {
  if (req.user.role !== 'owner') return fail(res, 403, 'Khusus owner');
  next();
}

// ---------- order logic ----------
const LINK_RE = /^https:\/\/(www\.)?whatsapp\.com\/channel\/[A-Za-z0-9_-]+\/\d+/i;
const ALLOWED_EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '💯', '😍', '🥰', '😎', '🤩', '😭', '🤣', '👌', '🙌', '💪', '🤝', '✨', '💖', '😘', '😡'];
const MAX_EMOJI = 8;

// bagi jumlah reaksi rata ke emoji terpilih (sisa dibagi dari emoji pertama)
function splitReactions(emojis, qty) {
  const n = emojis.length || 1;
  const base = Math.floor(qty / n);
  let rest = qty - base * n;
  return emojis.map((e) => ({ emoji: e, count: base + (rest-- > 0 ? 1 : 0) }));
}

function refreshOrder(o) {
  if (o.mode === 'sim' && !['completed', 'failed', 'canceled'].includes(o.status)) {
    const el = now() - o.created_at;
    const p = Math.min(1, el / o.duration_ms);
    o.delivered = Math.floor(o.quantity * p);
    const st = p >= 1 ? 'completed' : el < 3000 ? 'pending' : 'processing';
    if (st !== o.status || o.delivered !== o.delivered_saved) {
      o.status = st;
      o.delivered_saved = o.delivered;
      if (st === 'completed') save();
    }
  }
  return o;
}
function viewOrder(o) {
  refreshOrder(o);
  return {
    id: o.id,
    service_id: o.service_id,
    service: o.service_name,
    link: o.link,
    emojis: o.emojis,
    reactions: splitReactions(o.emojis, o.quantity),
    quantity: o.quantity,
    delivered: o.delivered || 0,
    cost: o.cost,
    status: o.status,
    source: o.source,
    created_at: o.created_at
  };
}

async function dispatchUpstream(order, service) {
  const s = load().settings;
  if (!s.upstream_url) return { mode: 'sim' };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(s.upstream_url, {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + s.upstream_key, 'x-api-key': s.upstream_key },
      body: JSON.stringify({
        order_id: order.id,
        service: service.upstream_id || service.name,
        link: order.link,
        emojis: order.emojis,
        quantity: order.quantity
      })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'upstream HTTP ' + r.status);
    return { mode: 'upstream', ref: String(j.order_id || j.id || '') };
  } finally {
    clearTimeout(t);
  }
}

async function createOrder(user, body, source) {
  const db = load();
  const service = db.services.find((s) => s.id === Number(body.service_id) && s.active);
  if (!service) return { err: [404, 'Layanan tidak ditemukan'] };
  const link = String(body.link || '').trim();
  if (!LINK_RE.test(link)) return { err: [400, 'Link harus berupa postingan Channel WhatsApp: https://whatsapp.com/channel/<id>/<pesan>'] };
  const qty = Math.floor(Number(body.quantity));
  if (!qty || qty < service.min || qty > service.max) return { err: [400, `Jumlah harus ${service.min} - ${service.max}`] };
  let emojis = Array.isArray(body.emojis) ? body.emojis : body.emoji ? [body.emoji] : [];
  emojis = [...new Set(emojis)].filter((e) => ALLOWED_EMOJI.includes(e)).slice(0, MAX_EMOJI);
  if (!emojis.length) emojis = ['👍'];
  const cost = Math.ceil(service.price * qty);
  if (user.balance < cost) return { err: [402, `Saldo koin tidak cukup (butuh ${cost}, saldo ${user.balance})`] };

  user.balance -= cost;
  const order = {
    id: nextId('order'),
    user_id: user.id,
    service_id: service.id,
    service_name: service.name,
    link,
    emojis,
    quantity: qty,
    delivered: 0,
    cost,
    status: 'pending',
    mode: 'sim',
    source,
    created_at: now(),
    duration_ms: 15000 + qty * 40
  };
  db.orders.push(order);
  save();
  try {
    const d = await dispatchUpstream(order, service);
    order.mode = d.mode;
    if (d.mode === 'upstream') {
      order.status = 'processing';
      order.upstream_ref = d.ref;
    }
    save();
  } catch (e) {
    user.balance += cost;
    order.status = 'failed';
    order.refunded = true;
    save();
    return { err: [502, 'Provider tidak merespons, saldo dikembalikan: ' + e.message] };
  }
  return { order };
}

// ---------- topup logic ----------
function expireTopups() {
  const t = now();
  let ch = false;
  for (const tp of load().topups)
    if (tp.status === 'pending' && tp.expires_at < t) {
      tp.status = 'expired';
      ch = true;
    }
  if (ch) save();
}
function markPaid(tp, by) {
  if (tp.status !== 'pending') return false;
  const db = load();
  const u = db.users.find((x) => x.id === tp.user_id);
  if (!u) return false;
  u.balance += tp.coins;
  tp.status = 'paid';
  tp.paid_at = now();
  tp.paid_by = by;
  save();
  return true;
}
const viewTopup = (tp, full) => ({
  id: tp.id,
  amount: tp.amount,
  unique: tp.unique,
  total: tp.total,
  coins: tp.coins,
  status: tp.status,
  created_at: tp.created_at,
  expires_at: tp.expires_at,
  paid_at: tp.paid_at || null,
  qris: full ? tp.qris : undefined,
  qr_svg: full ? qrSvg(tp.qris) : undefined
});

// ---------- public ----------
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key, x-webhook-secret');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/api/health', (req, res) => ok(res, { uptime: process.uptime(), time: now() }));

app.get('/api/config', (req, res) => {
  const s = load().settings;
  ok(res, {
    site_name: s.site_name,
    rupiah_per_coin: s.rupiah_per_coin,
    min_topup: s.min_topup,
    max_topup: s.max_topup,
    emojis: ALLOWED_EMOJI,
    max_emoji: MAX_EMOJI,
    qris_ready: !!s.qris_static
  });
});

app.get('/api/services', (req, res) =>
  ok(res, load().services.filter((s) => s.active).map(({ id, name, description, price, min, max }) => ({ id, name, description, price, min, max })))
);

// ---------- auth ----------
app.post('/api/auth/register', limiter(10, 60000), wrap(async (req, res) => {
  const db = load();
  const username = String(req.body.username || '').trim().toLowerCase();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail(res, 400, 'Username 3-20 karakter (huruf kecil, angka, _)');
  if (!/^\S+@\S+\.\S+$/.test(email)) return fail(res, 400, 'Email tidak valid');
  if (password.length < 6) return fail(res, 400, 'Password minimal 6 karakter');
  if (db.users.some((u) => u.username === username)) return fail(res, 409, 'Username sudah dipakai');
  if (db.users.some((u) => u.email === email)) return fail(res, 409, 'Email sudah terdaftar');
  const u = {
    id: nextId('user'),
    username,
    email,
    password: hashPw(password),
    role: 'user',
    balance: Number(db.settings.register_bonus) || 0,
    apikey: newApiKey(),
    banned: false,
    created_at: now()
  };
  db.users.push(u);
  save();
  ok(res, { token: sign({ uid: u.id, exp: now() + 7 * 864e5 }), user: publicUser(u) });
}));

app.post('/api/auth/login', limiter(15, 60000), wrap(async (req, res) => {
  const id = String(req.body.username || '').trim().toLowerCase();
  const u = load().users.find((x) => x.username === id || x.email === id);
  if (!u || !checkPw(String(req.body.password || ''), u.password)) return fail(res, 401, 'Username atau password salah');
  if (u.banned) return fail(res, 403, 'Akun diblokir');
  ok(res, { token: sign({ uid: u.id, exp: now() + 7 * 864e5 }), user: publicUser(u) });
}));

app.get('/api/me', sessionAuth, (req, res) => {
  const db = load();
  const orders = db.orders.filter((o) => o.user_id === req.user.id);
  ok(res, {
    user: publicUser(req.user),
    stats: {
      orders: orders.length,
      spent: orders.filter((o) => o.status !== 'failed' && o.status !== 'canceled').reduce((a, o) => a + o.cost, 0),
      reactions: orders.reduce((a, o) => a + (refreshOrder(o).delivered || 0), 0)
    }
  });
});

app.post('/api/me/apikey', sessionAuth, (req, res) => {
  req.user.apikey = newApiKey();
  save();
  ok(res, { apikey: req.user.apikey });
});

app.post('/api/me/password', sessionAuth, (req, res) => {
  if (!checkPw(String(req.body.old_password || ''), req.user.password)) return fail(res, 400, 'Password lama salah');
  if (String(req.body.new_password || '').length < 6) return fail(res, 400, 'Password baru minimal 6 karakter');
  req.user.password = hashPw(String(req.body.new_password));
  save();
  ok(res, { changed: true });
});

// ---------- user: orders ----------
app.get('/api/orders', sessionAuth, (req, res) =>
  ok(res, load().orders.filter((o) => o.user_id === req.user.id).sort((a, b) => b.id - a.id).slice(0, 200).map(viewOrder))
);
app.post('/api/orders', sessionAuth, wrap(async (req, res) => {
  const r = await createOrder(req.user, req.body, 'web');
  if (r.err) return fail(res, r.err[0], r.err[1]);
  ok(res, { order: viewOrder(r.order), balance: req.user.balance });
}));
app.get('/api/orders/:id', sessionAuth, (req, res) => {
  const o = load().orders.find((x) => x.id === Number(req.params.id) && x.user_id === req.user.id);
  if (!o) return fail(res, 404, 'Order tidak ditemukan');
  ok(res, viewOrder(o));
});

// ---------- user: topup QRIS ----------
app.get('/api/topups', sessionAuth, (req, res) => {
  expireTopups();
  ok(res, load().topups.filter((t) => t.user_id === req.user.id).sort((a, b) => b.id - a.id).slice(0, 100).map((t) => viewTopup(t)));
});
app.post('/api/topups', sessionAuth, limiter(10, 60000), (req, res) => {
  const db = load();
  const s = db.settings;
  expireTopups();
  if (!s.qris_static) return fail(res, 503, 'QRIS belum diatur oleh owner');
  const amount = Math.floor(Number(req.body.amount));
  if (!amount || amount < s.min_topup || amount > s.max_topup) return fail(res, 400, `Nominal top up Rp${s.min_topup} - Rp${s.max_topup}`);
  if (db.topups.filter((t) => t.user_id === req.user.id && t.status === 'pending').length >= 3)
    return fail(res, 429, 'Masih ada 3 top up menunggu pembayaran');
  // kode unik 1-99 agar tiap tagihan punya total berbeda (untuk pencocokan otomatis)
  const pending = new Set(db.topups.filter((t) => t.status === 'pending').map((t) => t.total));
  let unique = 0,
    total = 0;
  for (let i = 0; i < 200; i++) {
    unique = 1 + crypto.randomInt(99);
    total = amount + unique;
    if (!pending.has(total)) break;
  }
  let qris;
  try {
    qris = toDynamic(s.qris_static, total);
  } catch (e) {
    return fail(res, 500, 'QRIS owner tidak valid: ' + e.message);
  }
  const tp = {
    id: nextId('topup'),
    user_id: req.user.id,
    amount,
    unique,
    total,
    coins: Math.floor(amount / s.rupiah_per_coin),
    qris,
    status: 'pending',
    created_at: now(),
    expires_at: now() + s.topup_expire_min * 60000
  };
  db.topups.push(tp);
  save();
  ok(res, viewTopup(tp, true));
});
app.get('/api/topups/:id', sessionAuth, (req, res) => {
  expireTopups();
  const tp = load().topups.find((x) => x.id === Number(req.params.id) && x.user_id === req.user.id);
  if (!tp) return fail(res, 404, 'Top up tidak ditemukan');
  ok(res, viewTopup(tp, tp.status === 'pending'), { balance: req.user.balance });
});

// ---------- webhook pembayaran & callback provider ----------
// Dipanggil oleh sistem mutasi/notifikasi QRIS provider sendiri.
// Header: x-webhook-secret. Body: { total: 15042 }  atau { topup_id: 7 }
app.post('/api/payment/webhook', wrap(async (req, res) => {
  const s = load().settings;
  if (!safeEq(req.headers['x-webhook-secret'], s.webhook_secret)) return fail(res, 401, 'Secret tidak valid');
  expireTopups();
  const tp = req.body.topup_id
    ? load().topups.find((t) => t.id === Number(req.body.topup_id))
    : load().topups.find((t) => t.status === 'pending' && t.total === Math.floor(Number(req.body.total)));
  if (!tp) return fail(res, 404, 'Tagihan tidak ditemukan / sudah tidak pending');
  if (!markPaid(tp, 'webhook')) return fail(res, 409, 'Tagihan tidak dapat diproses');
  ok(res, { topup_id: tp.id, coins: tp.coins });
}));

// Provider worker memperbarui status order: { order_id, status, delivered }
app.post('/api/provider/callback', wrap(async (req, res) => {
  const s = load().settings;
  if (!safeEq(req.headers['x-webhook-secret'], s.webhook_secret)) return fail(res, 401, 'Secret tidak valid');
  const o = load().orders.find((x) => x.id === Number(req.body.order_id));
  if (!o) return fail(res, 404, 'Order tidak ditemukan');
  applyOrderStatus(o, req.body.status, req.body.delivered);
  ok(res, viewOrder(o));
}));

function applyOrderStatus(o, status, delivered) {
  const valid = ['pending', 'processing', 'completed', 'failed', 'canceled'];
  if (!valid.includes(status)) return;
  if (['failed', 'canceled'].includes(status) && !o.refunded && !['failed', 'canceled'].includes(o.status)) {
    const u = load().users.find((x) => x.id === o.user_id);
    const left = Math.ceil((o.cost * (o.quantity - (Number(delivered) || 0))) / o.quantity);
    if (u) u.balance += left;
    o.refunded = true;
  }
  o.status = status;
  o.mode = o.mode === 'sim' ? 'manual' : o.mode;
  if (delivered != null) o.delivered = Math.min(o.quantity, Math.max(0, Math.floor(Number(delivered))));
  if (status === 'completed') o.delivered = o.quantity;
  save();
}

// ---------- API provider (pakai API key) ----------
const v1 = express.Router();
v1.use(apiKeyAuth);
v1.get('/balance', (req, res) => ok(res, { username: req.user.username, balance: req.user.balance }));
v1.get('/services', (req, res) =>
  ok(res, load().services.filter((s) => s.active).map(({ id, name, description, price, min, max }) => ({ id, name, description, price, min, max })))
);
v1.post('/reaction', wrap(async (req, res) => {
  const r = await createOrder(req.user, req.body, 'api');
  if (r.err) return fail(res, r.err[0], r.err[1]);
  ok(res, { order: viewOrder(r.order), balance: req.user.balance });
}));
v1.get('/reaction/:id', (req, res) => {
  const o = load().orders.find((x) => x.id === Number(req.params.id) && x.user_id === req.user.id);
  if (!o) return fail(res, 404, 'Order tidak ditemukan');
  ok(res, viewOrder(o));
});
v1.get('/history', (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  ok(res, load().orders.filter((o) => o.user_id === req.user.id).sort((a, b) => b.id - a.id).slice(0, limit).map(viewOrder));
});
app.use('/api/v1', v1);

// ---------- owner ----------
const owner = express.Router();
owner.use(sessionAuth, ownerOnly);

owner.get('/stats', (req, res) => {
  expireTopups();
  const db = load();
  const paid = db.topups.filter((t) => t.status === 'paid');
  ok(res, {
    users: db.users.length,
    orders: db.orders.length,
    revenue_rp: paid.reduce((a, t) => a + t.amount, 0),
    coins_sold: paid.reduce((a, t) => a + t.coins, 0),
    coins_spent: db.orders.filter((o) => !['failed', 'canceled'].includes(o.status)).reduce((a, o) => a + o.cost, 0),
    pending_topups: db.topups.filter((t) => t.status === 'pending').length
  });
});

owner.get('/users', (req, res) => ok(res, load().users.map(publicUser).sort((a, b) => b.id - a.id)));
owner.patch('/users/:id', (req, res) => {
  const u = load().users.find((x) => x.id === Number(req.params.id));
  if (!u) return fail(res, 404, 'User tidak ditemukan');
  if (req.body.balance_add != null) {
    const n = Math.floor(Number(req.body.balance_add));
    if (!Number.isFinite(n)) return fail(res, 400, 'Nominal tidak valid');
    u.balance = Math.max(0, u.balance + n);
  }
  if (req.body.banned != null && u.role !== 'owner') u.banned = !!req.body.banned;
  save();
  ok(res, publicUser(u));
});

owner.get('/services', (req, res) => ok(res, load().services));
owner.post('/services', (req, res) => {
  const b = req.body;
  if (!b.name || !(Number(b.price) > 0)) return fail(res, 400, 'Nama dan harga wajib');
  const sv = {
    id: nextId('service'),
    name: String(b.name).slice(0, 80),
    description: String(b.description || '').slice(0, 200),
    price: Number(b.price),
    min: Math.max(1, Math.floor(Number(b.min) || 10)),
    max: Math.max(1, Math.floor(Number(b.max) || 10000)),
    active: b.active !== false,
    upstream_id: String(b.upstream_id || '')
  };
  load().services.push(sv);
  save();
  ok(res, sv);
});
owner.put('/services/:id', (req, res) => {
  const sv = load().services.find((x) => x.id === Number(req.params.id));
  if (!sv) return fail(res, 404, 'Layanan tidak ditemukan');
  const b = req.body;
  if (b.name != null) sv.name = String(b.name).slice(0, 80);
  if (b.description != null) sv.description = String(b.description).slice(0, 200);
  if (b.price != null && Number(b.price) > 0) sv.price = Number(b.price);
  if (b.min != null) sv.min = Math.max(1, Math.floor(Number(b.min)));
  if (b.max != null) sv.max = Math.max(sv.min, Math.floor(Number(b.max)));
  if (b.active != null) sv.active = !!b.active;
  if (b.upstream_id != null) sv.upstream_id = String(b.upstream_id);
  save();
  ok(res, sv);
});
owner.delete('/services/:id', (req, res) => {
  const db = load();
  db.services = db.services.filter((x) => x.id !== Number(req.params.id));
  save();
  ok(res, { deleted: true });
});

owner.get('/topups', (req, res) => {
  expireTopups();
  const db = load();
  ok(res, db.topups.slice().sort((a, b) => b.id - a.id).slice(0, 200).map((t) => ({
    ...viewTopup(t),
    username: (db.users.find((u) => u.id === t.user_id) || {}).username
  })));
});
owner.post('/topups/:id/approve', (req, res) => {
  const tp = load().topups.find((x) => x.id === Number(req.params.id));
  if (!tp) return fail(res, 404, 'Top up tidak ditemukan');
  if (tp.status === 'expired') tp.status = 'pending'; // owner boleh menyetujui yang sudah terbayar tapi kedaluwarsa
  if (!markPaid(tp, 'owner')) return fail(res, 409, 'Tidak dapat diproses');
  ok(res, viewTopup(tp));
});
owner.post('/topups/:id/reject', (req, res) => {
  const tp = load().topups.find((x) => x.id === Number(req.params.id));
  if (!tp || tp.status !== 'pending') return fail(res, 409, 'Tidak dapat ditolak');
  tp.status = 'rejected';
  save();
  ok(res, viewTopup(tp));
});

owner.get('/orders', (req, res) => {
  const db = load();
  ok(res, db.orders.slice().sort((a, b) => b.id - a.id).slice(0, 300).map((o) => ({
    ...viewOrder(o),
    username: (db.users.find((u) => u.id === o.user_id) || {}).username,
    mode: o.mode
  })));
});
owner.patch('/orders/:id', (req, res) => {
  const o = load().orders.find((x) => x.id === Number(req.params.id));
  if (!o) return fail(res, 404, 'Order tidak ditemukan');
  applyOrderStatus(o, req.body.status, req.body.delivered);
  ok(res, viewOrder(o));
});

owner.get('/settings', (req, res) => ok(res, load().settings));
owner.put('/settings', (req, res) => {
  const s = load().settings;
  const b = req.body;
  const str = ['site_name', 'qris_static', 'qris_merchant', 'upstream_url', 'upstream_key', 'webhook_secret'];
  const num = ['rupiah_per_coin', 'min_topup', 'max_topup', 'topup_expire_min', 'register_bonus'];
  for (const k of str) if (b[k] != null) s[k] = String(b[k]).trim();
  for (const k of num) if (b[k] != null && Number.isFinite(Number(b[k])) && Number(b[k]) >= 0) s[k] = Number(b[k]);
  if (s.rupiah_per_coin < 1) s.rupiah_per_coin = 1;
  let info = null;
  if (s.qris_static) {
    try {
      toDynamic(s.qris_static, 10000);
      info = qrisInfo(s.qris_static);
    } catch (e) {
      return fail(res, 400, 'QRIS statis tidak valid: ' + e.message);
    }
  }
  save();
  ok(res, s, { qris_info: info });
});

// Periksa QRIS + pratinjau QR dinamis Rp10.000 untuk uji scan
owner.post('/qris/inspect', (req, res) => {
  try {
    const raw = String(req.body.qris || '').trim();
    const info = qrisInfo(raw);
    const dyn = toDynamic(raw, 10000);
    ok(res, { info, sample_total: 10000, sample_qris: dyn, sample_svg: qrSvg(dyn) });
  } catch (e) {
    fail(res, 400, e.message);
  }
});
app.use('/api/owner', owner);

// ---------- static ----------
app.use('/api', (req, res) => fail(res, 404, 'Endpoint tidak ditemukan'));
app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

module.exports = app;
