'use strict';
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('id-ID');
  const rp = (n) => 'Rp' + num(n);
  const dt = (t) => (t ? new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
  const DEFAULT_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉', '👏', '💯', '😍', '🥰', '😎', '🤩', '😭', '🤣', '👌', '🙌', '💪', '🤝', '✨', '💖', '😘', '😡'];
  const st = { token: localStorage.getItem('rx_token') || '', user: null, stats: null, cfg: { emojis: [] } };
  let timers = [];
  const clearTimers = () => { timers.forEach(clearInterval); timers = []; };

  async function api(path, opt = {}) {
    const h = { 'Content-Type': 'application/json' };
    if (st.token) h.Authorization = 'Bearer ' + st.token;
    const r = await fetch('/api' + path, { method: opt.method || 'GET', headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined });
    const j = await r.json().catch(() => ({ status: false, message: 'Respons tidak valid' }));
    if (r.status === 401 && st.token) { logout(true); throw new Error(j.message); }
    if (!j.status) throw new Error(j.message || 'Gagal');
    return j;
  }
  function toast(msg, type = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + type; d.textContent = msg;
    $('#toasts').appendChild(d);
    setTimeout(() => d.remove(), 3600);
  }
  const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, 'err'); } };
  function badge(s) {
    const m = { completed: ['b-ok', 'Selesai'], paid: ['b-ok', 'Lunas'], processing: ['b-info', 'Diproses'], pending: ['b-warn', 'Menunggu'],
      failed: ['b-bad', 'Gagal'], canceled: ['b-bad', 'Batal'], expired: ['b-bad', 'Kedaluwarsa'], rejected: ['b-bad', 'Ditolak'] }[s] || ['b-info', s];
    return `<span class="badge ${m[0]}">${m[1]}</span>`;
  }
  function copy(text) { navigator.clipboard.writeText(text).then(() => toast('Disalin', 'good')).catch(() => toast('Gagal menyalin', 'err')); }
  function modal(html) {
    const m = $('#modal'); m.innerHTML = `<div class="glass">${html}</div>`; m.classList.remove('hidden');
    m.onclick = (e) => { if (e.target === m) closeModal(); };
  }
  function closeModal() { const m = $('#modal'); m.classList.add('hidden'); m.innerHTML = ''; clearInterval(window.__pay); }

  function logout(silent) {
    st.token = ''; st.user = null; localStorage.removeItem('rx_token');
    if (!silent) toast('Berhasil keluar', 'good');
    location.hash = '#/login'; render();
  }
  async function loadMe() {
    const j = await api('/me'); st.user = j.data.user; st.stats = j.data.stats;
  }

  // ---------- shell ----------
  const NAV = [['dashboard', '🏠', 'Beranda'], ['order', '💬', 'Pesan'], ['history', '🧾', 'Riwayat'], ['topup', '🪙', 'Top Up'], ['docs', '📘', 'API']];
  function shell(page, inner) {
    const items = NAV.concat(st.user.role === 'owner' ? [['owner', '👑', 'Owner']] : []);
    return `
    <div class="topbar glass">
      <div class="brand"><span class="logo">💬</span><span>${esc(st.cfg.site_name || 'ReactPay')}</span></div>
      <nav class="nav">${items.map((i) => `<a href="#/${i[0]}" class="${page === i[0] ? 'on' : ''}">${i[2]}</a>`).join('')}</nav>
      <div class="chip" style="margin-left:auto" title="Saldo koin">🪙 <span id="bal">${num(st.user.balance)}</span></div>
      <button class="btn ghost xs" id="logout">Keluar</button>
    </div>
    <div class="wrap">${inner}</div>
    <nav class="bottomnav glass">${items.map((i) => `<a href="#/${i[0]}" class="${page === i[0] ? 'on' : ''}"><b>${i[1]}</b>${i[2]}</a>`).join('')}</nav>`;
  }
  const mount = (html) => { $('#app').innerHTML = html; const l = $('#logout'); if (l) l.onclick = () => logout(); };

  // ---------- auth ----------
  function authPage(mode) {
    mount(`<div class="auth"><div class="glass box">
      <div class="logo" style="width:54px;height:54px;font-size:28px;border-radius:18px">💬</div>
      <h1>${esc(st.cfg.site_name || 'ReactPay')}</h1>
      <p class="muted" style="margin:0 0 20px">Layanan reaksi WhatsApp Channel dengan API key & saldo koin.</p>
      <div class="seg"><button class="${mode === 'login' ? 'on' : ''}" data-m="login">Masuk</button><button class="${mode === 'register' ? 'on' : ''}" data-m="register">Daftar</button></div>
      <form id="f">
        <div class="field"><label>${mode === 'login' ? 'USERNAME / EMAIL' : 'USERNAME'}</label><input name="username" autocomplete="username" required placeholder="username"></div>
        ${mode === 'register' ? '<div class="field"><label>EMAIL</label><input name="email" type="email" autocomplete="email" required placeholder="nama@email.com"></div>' : ''}
        <div class="field"><label>PASSWORD</label><input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required minlength="6" placeholder="••••••"></div>
        <button class="btn block" style="margin-top:6px">${mode === 'login' ? 'Masuk' : 'Buat Akun'}</button>
      </form></div></div>`);
    $$('.seg button').forEach((b) => (b.onclick = () => (location.hash = '#/' + b.dataset.m)));
    $('#f').onsubmit = guard(async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      const j = await api('/auth/' + mode, { method: 'POST', body });
      st.token = j.data.token; localStorage.setItem('rx_token', st.token); st.user = j.data.user;
      toast(mode === 'login' ? 'Selamat datang!' : 'Akun dibuat', 'good');
      location.hash = '#/dashboard'; render();
    });
  }

  // ---------- dashboard ----------
  async function dashboard() {
    await loadMe();
    const u = st.user, s = st.stats;
    mount(shell('dashboard', `
      <div class="title">Halo, ${esc(u.username)} 👋</div><div class="sub">Ringkasan akun dan API key kamu.</div>
      <div class="grid g3">
        <div class="glass card balance stat"><div class="l">Saldo Koin</div><div class="v">🪙 ${num(u.balance)}</div><a class="btn ghost xs" href="#/topup" style="display:inline-block;margin-top:10px">Top up</a></div>
        <div class="glass card stat"><div class="l">Total Order</div><div class="v">${num(s.orders)}</div></div>
        <div class="glass card stat"><div class="l">Reaksi Terkirim</div><div class="v">${num(s.reactions)}</div></div>
      </div>
      <div class="glass card mt"><h3>🔑 API Key</h3>
        <div class="key"><span class="mono" id="k" style="flex:1">${esc(u.apikey)}</span><button class="btn ghost xs" id="cp">Salin</button></div>
        <p class="muted small" style="margin:10px 0 12px">Kirim di header <span class="mono">x-api-key</span>. Jangan dibagikan. Membuat ulang akan menonaktifkan key lama.</p>
        <div class="row"><button class="btn ghost xs" id="regen">Buat ulang key</button><a class="btn ghost xs" href="#/docs">Lihat dokumentasi</a></div>
      </div>
      <div class="glass card mt"><h3>🔒 Ganti Password</h3>
        <form id="pw" class="grid g3" style="align-items:end">
          <div><label>PASSWORD LAMA</label><input type="password" name="old_password" required></div>
          <div><label>PASSWORD BARU</label><input type="password" name="new_password" minlength="6" required></div>
          <button class="btn">Simpan</button>
        </form></div>`));
    $('#cp').onclick = () => copy(u.apikey);
    $('#regen').onclick = guard(async () => {
      if (!confirm('Buat ulang API key? Key lama akan berhenti berfungsi.')) return;
      const j = await api('/me/apikey', { method: 'POST' }); toast('API key baru dibuat', 'good'); st.user.apikey = j.data.apikey; dashboard();
    });
    $('#pw').onsubmit = guard(async (e) => {
      e.preventDefault(); await api('/me/password', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      toast('Password diganti', 'good'); e.target.reset();
    });
  }

  // ---------- order ----------
  async function orderPage() {
    await loadMe();
    const sv = (await api('/services')).data;
    const EMO = st.cfg.emojis && st.cfg.emojis.length ? st.cfg.emojis : DEFAULT_EMOJIS;
    const MAXE = st.cfg.max_emoji || 8;
    let sel = new Set(['👍', '❤️', '😂']);
    mount(shell('order', `
      <div class="title">Pesan Reaksi</div><div class="sub">Kirim reaksi ke postingan Channel WhatsApp.</div>
      <div class="grid g2" style="align-items:start">
        <div class="glass card"><form id="of">
          <div class="field"><label>LAYANAN</label><select name="service_id" id="svc">${sv.map((s) => `<option value="${s.id}">${esc(s.name)} — 🪙${s.price}/reaksi</option>`).join('')}</select></div>
          <div class="field"><label>LINK POSTINGAN CHANNEL</label><input name="link" placeholder="https://whatsapp.com/channel/XXXX/123" required></div>
          <div class="field"><div class="row sp" style="margin-bottom:6px"><label style="margin:0">PILIH REAKSI (maks ${MAXE})</label>
            <div class="row" style="gap:6px"><button type="button" class="btn ghost xs" id="eall">Acak</button><button type="button" class="btn ghost xs" id="ereset">Reset</button></div></div>
            <div class="emoji-row" id="emo">${EMO.map((e) => `<button type="button" class="emo ${sel.has(e) ? 'on' : ''}" data-e="${e}">${e}</button>`).join('')}</div></div>
          <div class="glass card sm rpv" style="border-radius:18px;margin-bottom:14px"><div class="muted small" style="margin-bottom:8px">Pratinjau reaksi yang akan dikirim</div><div id="rchips" class="row" style="gap:6px"></div><div id="burst" class="burst"></div></div>
          <div class="field"><label>JUMLAH</label><input name="quantity" id="qty" type="number" inputmode="numeric" required placeholder="100">
            <div class="presets">${[50, 100, 500, 1000, 5000].map((n) => `<button type="button" data-q="${n}">${num(n)}</button>`).join('')}</div>
            <div class="muted small" id="rng" style="margin:8px 0 0 4px"></div></div>
          <div class="glass card sm" style="border-radius:18px;margin-bottom:14px"><div class="row sp"><span class="muted">Total biaya</span><b id="tot">🪙 0</b></div><div class="row sp small muted"><span>Saldo kamu</span><span>🪙 ${num(st.user.balance)}</span></div></div>
          <button class="btn block" ${sv.length ? '' : 'disabled'}>Pesan Sekarang</button>
        </form></div>
        <div class="glass card"><h3>ℹ️ Ketentuan</h3>
          <ul class="muted" style="padding-left:18px;margin:0;line-height:1.9;font-size:.9rem">
            <li>Gunakan link postingan Channel yang publik.</li>
            <li>Koin langsung dipotong saat order dibuat.</li>
            <li>Order gagal otomatis dikembalikan ke saldo.</li>
            <li>Pantau progres di menu Riwayat.</li>
          </ul></div>
      </div>`));
    const calc = () => {
      const s = sv.find((x) => x.id === Number($('#svc').value)); if (!s) return;
      $('#rng').textContent = `Min ${num(s.min)} · Maks ${num(s.max)}`;
      $('#tot').textContent = '🪙 ' + num(Math.ceil(s.price * (Number($('#qty').value) || 0)));
    };
    const paint = () => $$('#emo .emo').forEach((x) => x.classList.toggle('on', sel.has(x.dataset.e)));
    const preview = () => {
      const qty = Math.max(0, Math.floor(Number($('#qty').value) || 0)), arr = [...sel], n = arr.length || 1;
      const base = Math.floor(qty / n); let rest = qty - base * n;
      const parts = arr.map((e) => ({ e, c: base + (rest-- > 0 ? 1 : 0) }));
      $('#rchips').innerHTML = parts.map((p) => `<span class="badge b-info" style="font-size:.85rem">${p.e} ${qty ? num(p.c) : ''}</span>`).join('');
      // "hujan" emoji: tampilkan banyak reaksi sebanding jumlah (maks 48 ikon)
      const total = Math.min(48, Math.max(arr.length * 4, Math.ceil(Math.log10(qty + 1) * 12)));
      let h = '';
      for (let i = 0; i < total; i++) h += `<span style="--d:${((i * 37) % 30) / 10}s;--r:${(i * 53) % 40 - 20}deg">${arr[i % arr.length]}</span>`;
      $('#burst').innerHTML = h;
    };
    const refresh = () => { calc(); preview(); };
    $('#svc').onchange = refresh; $('#qty').oninput = refresh; refresh();
    $$('#emo .emo').forEach((b) => (b.onclick = () => {
      const e = b.dataset.e;
      if (sel.has(e)) { if (sel.size > 1) sel.delete(e); } else if (sel.size < MAXE) sel.add(e); else return toast(`Maksimal ${MAXE} reaksi`, 'err');
      paint(); preview();
    }));
    $('#eall').onclick = () => { sel = new Set([...EMO].sort(() => Math.random() - 0.5).slice(0, Math.min(MAXE, 6))); paint(); preview(); };
    $('#ereset').onclick = () => { sel = new Set(['👍']); paint(); preview(); };
    $$('.presets button').forEach((b) => (b.onclick = () => { $('#qty').value = b.dataset.q; refresh(); }));
    $('#of').onsubmit = guard(async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const j = await api('/orders', { method: 'POST', body: { service_id: Number(f.service_id), link: f.link, quantity: Number(f.quantity), emojis: [...sel] } });
      toast(`Order #${j.data.order.id} dibuat`, 'good'); location.hash = '#/history';
    });
  }

  // ---------- history ----------
  async function historyPage() {
    await loadMe();
    const draw = async () => {
      const [o, t] = await Promise.all([api('/orders'), api('/topups')]);
      const box = $('#hbody'); if (!box) return;
      box.innerHTML = tab === 'orders'
        ? (o.data.length ? `<div class="scroll"><table class="tbl"><tr><th>#</th><th>Layanan</th><th>Target</th><th>Progres</th><th>Biaya</th><th>Status</th><th>Waktu</th></tr>${o.data.map((x) => `
          <tr><td>${x.id}</td><td>${esc(x.service)}<div class="small" style="margin-top:3px">${(x.reactions || []).map((r) => `<span class="badge b-info" style="margin:0 3px 3px 0">${r.emoji} ${num(r.count)}</span>`).join('')}</div><div class="muted small">${x.source === 'api' ? 'API' : 'Web'}</div></td>
          <td class="mono small" style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(x.link)}">${esc(x.link.replace('https://whatsapp.com/channel/', '…/'))}</td>
          <td style="min-width:110px"><div class="small">${num(x.delivered)}/${num(x.quantity)}</div><div class="bar"><i style="width:${Math.round((x.delivered / x.quantity) * 100)}%"></i></div></td>
          <td>🪙 ${num(x.cost)}</td><td>${badge(x.status)}</td><td class="small muted">${dt(x.created_at)}</td></tr>`).join('')}</table></div>` : '<div class="empty">Belum ada pesanan.</div>')
        : (t.data.length ? `<div class="scroll"><table class="tbl"><tr><th>#</th><th>Nominal</th><th>Total bayar</th><th>Koin</th><th>Status</th><th>Waktu</th><th></th></tr>${t.data.map((x) => `
          <tr><td>${x.id}</td><td>${rp(x.amount)}</td><td>${rp(x.total)}</td><td>🪙 ${num(x.coins)}</td><td>${badge(x.status)}</td><td class="small muted">${dt(x.created_at)}</td>
          <td>${x.status === 'pending' ? `<button class="btn ghost xs" data-pay="${x.id}">Bayar</button>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty">Belum ada top up.</div>');
      $$('[data-pay]').forEach((b) => (b.onclick = guard(async () => showPay((await api('/topups/' + b.dataset.pay)).data))));
    };
    let tab = 'orders';
    mount(shell('history', `<div class="title">Riwayat</div><div class="sub">Pembelian reaksi dan pembayaran QRIS kamu.</div>
      <div class="seg"><button data-t="orders" class="on">Pembelian Reaksi</button><button data-t="topups">Pembayaran QRIS</button></div>
      <div class="glass card" id="hbody"><div class="empty">Memuat…</div></div>`));
    $$('.seg button').forEach((b) => (b.onclick = () => { tab = b.dataset.t; $$('.seg button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
    await draw();
    timers.push(setInterval(() => guard(draw)(), 5000));
  }

  // ---------- topup ----------
  async function topupPage() {
    await loadMe();
    const c = st.cfg;
    mount(shell('topup', `
      <div class="title">Top Up Saldo Koin</div><div class="sub">Bayar via QRIS, koin masuk otomatis setelah pembayaran terkonfirmasi.</div>
      <div class="grid g2" style="align-items:start">
        <div class="glass card"><form id="tf">
          <div class="field"><label>NOMINAL (RUPIAH)</label><input name="amount" id="amt" type="number" inputmode="numeric" min="${c.min_topup}" max="${c.max_topup}" placeholder="${c.min_topup}" required>
            <div class="presets">${[5000, 10000, 25000, 50000, 100000].map((n) => `<button type="button" data-a="${n}">${rp(n)}</button>`).join('')}</div></div>
          <div class="glass card sm" style="border-radius:18px;margin-bottom:14px"><div class="row sp"><span class="muted">Kamu dapat</span><b id="coins">🪙 0</b></div><div class="row sp small muted"><span>Kurs</span><span>${rp(c.rupiah_per_coin)} = 🪙 1</span></div></div>
          <button class="btn block" ${c.qris_ready ? '' : 'disabled'}>${c.qris_ready ? 'Buat QRIS' : 'QRIS belum tersedia'}</button>
          <p class="muted small" style="margin:12px 0 0">Total bayar ditambah kode unik 1–99 agar pembayaran dapat dicocokkan otomatis.</p>
        </form></div>
        <div class="glass card"><h3>Cara bayar</h3><ol class="muted" style="padding-left:18px;margin:0;line-height:1.9;font-size:.9rem">
          <li>Masukkan nominal lalu tekan Buat QRIS.</li><li>Scan dengan e-wallet / m-banking apa pun.</li><li>Bayar <b>tepat sesuai total</b> yang tampil.</li><li>Saldo bertambah otomatis.</li></ol></div>
      </div>`));
    $$('.presets button').forEach((b) => (b.onclick = () => { $('#amt').value = b.dataset.a; $('#amt').dispatchEvent(new Event('input')); }));
    $('#amt').oninput = () => { $('#coins').textContent = '🪙 ' + num(Math.floor((Number($('#amt').value) || 0) / c.rupiah_per_coin)); };
    $('#tf').onsubmit = guard(async (e) => {
      e.preventDefault();
      const j = await api('/topups', { method: 'POST', body: { amount: Number($('#amt').value) } });
      showPay(j.data);
    });
  }
  function showPay(t) {
    modal(`<h3 style="margin-bottom:4px">Bayar dengan QRIS</h3><div class="muted small">Tagihan #${t.id}</div>
      <div class="qrbox"><div id="qr"></div></div>
      <div class="row sp"><span class="muted">Total bayar</span><b style="font-size:1.3rem">${rp(t.total)}</b></div>
      <div class="row sp small muted"><span>Nominal + kode unik</span><span>${rp(t.amount)} + ${t.unique}</span></div>
      <div class="row sp small muted"><span>Koin diterima</span><span>🪙 ${num(t.coins)}</span></div>
      <div class="row sp" style="margin-top:10px"><span class="muted">Status</span><span id="ps">${badge('pending')}</span></div>
      <div class="row sp small muted"><span>Berlaku</span><b id="cd"></b></div>
      <div class="row" style="margin-top:16px"><button class="btn ghost block" id="cl">Tutup</button></div>`);
    $('#qr').innerHTML = t.qr_svg || `<div class="mono small" style="color:#111;max-width:230px;word-break:break-all">${esc(t.qris || '')}</div>`;
    $('#cl').onclick = closeModal;
    const tick = () => { const s = Math.max(0, Math.floor((t.expires_at - Date.now()) / 1000)); $('#cd') && ($('#cd').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); };
    tick();
    clearInterval(window.__pay);
    window.__pay = setInterval(async () => {
      tick();
      try {
        const j = await api('/topups/' + t.id);
        if (j.data.status !== 'pending') {
          clearInterval(window.__pay);
          $('#ps').innerHTML = badge(j.data.status);
          if (j.data.status === 'paid') { toast(`Pembayaran diterima! +${num(j.data.coins)} koin`, 'good'); const b = $('#bal'); if (b) b.textContent = num(j.balance); st.user.balance = j.balance; }
        }
      } catch (e) { /* abaikan */ }
    }, 3000);
  }

  // ---------- docs ----------
  async function docsPage() {
    await loadMe();
    const base = location.origin, k = st.user.apikey;
    const ep = (m, p, d, body, res) => `<div class="glass card mt"><div><span class="method m-${m.toLowerCase()}">${m}</span><b class="mono">${p}</b></div><p class="muted small" style="margin:8px 0 0">${d}</p>
      <pre class="code">curl ${m === 'POST' ? '-X POST ' : ''}"${base}${p.replace(':id', '1')}" \\\n  -H "x-api-key: ${esc(k)}"${body ? ` \\\n  -H "Content-Type: application/json" \\\n  -d '${esc(body)}'` : ''}</pre>${res ? `<pre class="code">${esc(res)}</pre>` : ''}</div>`;
    mount(shell('docs', `<div class="title">Dokumentasi API</div><div class="sub">Base URL: <span class="mono">${esc(base)}/api/v1</span> · Autentikasi dengan header <span class="mono">x-api-key</span>.</div>
      <div class="glass card"><h3>Format respons</h3><pre class="code">{ "status": true, "data": { ... } }\n{ "status": false, "message": "alasan error" }</pre></div>
      ${ep('GET', '/api/v1/balance', 'Cek saldo koin.', '', '{ "status": true, "data": { "username": "' + esc(st.user.username) + '", "balance": 1200 } }')}
      ${ep('GET', '/api/v1/services', 'Daftar layanan aktif beserta harga per reaksi (koin).', '', '')}
      ${ep('POST', '/api/v1/reaction', 'Buat order reaksi. Emoji yang didukung: ' + st.cfg.emojis.join(' '), '{"service_id":1,"link":"https://whatsapp.com/channel/XXXX/123","emojis":["👍","❤️"],"quantity":100}', '{ "status": true, "data": { "order": { "id": 12, "status": "pending", "quantity": 100, "cost": 100, ... }, "balance": 1100 } }')}
      ${ep('GET', '/api/v1/reaction/:id', 'Cek status & progres order.', '', '')}
      ${ep('GET', '/api/v1/history?limit=20', 'Riwayat order (maks 100).', '', '')}
      <div class="glass card mt"><h3>Kode error</h3><div class="muted small" style="line-height:1.9">400 input salah · 401 API key salah · 402 saldo tidak cukup · 403 akun diblokir · 404 tidak ditemukan · 429 terlalu banyak request · 502 provider gagal (saldo dikembalikan)</div></div>`));
  }

  // ---------- owner ----------
  let otab = 'stats';
  async function ownerPage() {
    await loadMe();
    if (st.user.role !== 'owner') { location.hash = '#/dashboard'; return; }
    const tabs = [['stats', 'Ringkasan'], ['users', 'Pengguna'], ['services', 'Layanan'], ['topups', 'Top Up'], ['orders', 'Order'], ['settings', 'Pengaturan']];
    mount(shell('owner', `<div class="title">Panel Owner 👑</div><div class="sub">Kelola pengguna, layanan, pembayaran, dan pengaturan provider.</div>
      <div class="seg" id="otabs">${tabs.map((t) => `<button data-t="${t[0]}" class="${otab === t[0] ? 'on' : ''}">${t[1]}</button>`).join('')}</div><div id="obody"></div>`));
    $$('#otabs button').forEach((b) => (b.onclick = () => { otab = b.dataset.t; ownerPage(); }));
    const body = $('#obody');
    const reload = () => ownerPage();

    if (otab === 'stats') {
      const s = (await api('/owner/stats')).data;
      const card = (l, v) => `<div class="glass card stat"><div class="l">${l}</div><div class="v">${v}</div></div>`;
      body.innerHTML = `<div class="grid g3">${card('Pengguna', num(s.users))}${card('Total Order', num(s.orders))}${card('Pendapatan', rp(s.revenue_rp))}${card('Koin Terjual', '🪙 ' + num(s.coins_sold))}${card('Koin Terpakai', '🪙 ' + num(s.coins_spent))}${card('Top Up Pending', num(s.pending_topups))}</div>`;
    }
    if (otab === 'users') {
      const u = (await api('/owner/users')).data;
      body.innerHTML = `<div class="glass card"><div class="scroll"><table class="tbl"><tr><th>#</th><th>User</th><th>Email</th><th>Saldo</th><th>Role</th><th>Aksi</th></tr>${u.map((x) => `
        <tr><td>${x.id}</td><td><b>${esc(x.username)}</b>${x.banned ? ' ' + badge('failed').replace('Gagal', 'Blokir') : ''}</td><td class="small muted">${esc(x.email)}</td><td>🪙 ${num(x.balance)}</td><td>${x.role}</td>
        <td><div class="row"><button class="btn ghost xs" data-add="${x.id}">± Koin</button>${x.role !== 'owner' ? `<button class="btn ${x.banned ? 'ghost' : 'bad'} xs" data-ban="${x.id}" data-v="${x.banned ? 0 : 1}">${x.banned ? 'Buka blokir' : 'Blokir'}</button>` : ''}</div></td></tr>`).join('')}</table></div></div>`;
      $$('[data-add]').forEach((b) => (b.onclick = guard(async () => {
        const v = prompt('Tambah/kurangi koin (contoh 500 atau -200):'); if (v === null) return;
        await api('/owner/users/' + b.dataset.add, { method: 'PATCH', body: { balance_add: Number(v) } }); toast('Saldo diperbarui', 'good'); reload();
      })));
      $$('[data-ban]').forEach((b) => (b.onclick = guard(async () => { await api('/owner/users/' + b.dataset.ban, { method: 'PATCH', body: { banned: b.dataset.v === '1' } }); reload(); })));
    }
    if (otab === 'services') {
      const s = (await api('/owner/services')).data;
      body.innerHTML = `<div class="glass card"><div class="row sp"><h3 style="margin:0">Layanan</h3><button class="btn xs" id="sadd">+ Tambah</button></div><div class="scroll mt"><table class="tbl"><tr><th>#</th><th>Nama</th><th>Harga/reaksi</th><th>Min–Maks</th><th>Aktif</th><th></th></tr>${s.map((x) => `
        <tr><td>${x.id}</td><td>${esc(x.name)}<div class="muted small">${esc(x.description)}</div></td><td>🪙 ${x.price}</td><td>${num(x.min)}–${num(x.max)}</td><td>${x.active ? badge('completed').replace('Selesai', 'Ya') : badge('failed').replace('Gagal', 'Tidak')}</td>
        <td><div class="row"><button class="btn ghost xs" data-e="${x.id}">Edit</button><button class="btn bad xs" data-d="${x.id}">Hapus</button></div></td></tr>`).join('')}</table></div></div>`;
      const form = (x = {}) => modal(`<h3>${x.id ? 'Edit' : 'Tambah'} Layanan</h3><form id="sf" class="mt">
        <div class="field"><label>NAMA</label><input name="name" value="${esc(x.name || '')}" required></div>
        <div class="field"><label>DESKRIPSI</label><input name="description" value="${esc(x.description || '')}"></div>
        <div class="grid g3"><div class="field"><label>HARGA (KOIN)</label><input name="price" type="number" step="0.01" value="${x.price ?? 1}" required></div>
        <div class="field"><label>MIN</label><input name="min" type="number" value="${x.min ?? 10}"></div><div class="field"><label>MAKS</label><input name="max" type="number" value="${x.max ?? 10000}"></div></div>
        <div class="field"><label>ID LAYANAN UPSTREAM (opsional)</label><input name="upstream_id" value="${esc(x.upstream_id || '')}"></div>
        <div class="field"><label>STATUS</label><select name="active"><option value="1" ${x.active !== false ? 'selected' : ''}>Aktif</option><option value="0" ${x.active === false ? 'selected' : ''}>Nonaktif</option></select></div>
        <div class="row"><button class="btn">Simpan</button><button type="button" class="btn ghost" id="x">Batal</button></div></form>`);
      $('#sadd').onclick = () => { form(); wire(); };
      $$('[data-e]').forEach((b) => (b.onclick = () => { form(s.find((x) => x.id === Number(b.dataset.e))); wire(b.dataset.e); }));
      $$('[data-d]').forEach((b) => (b.onclick = guard(async () => { if (!confirm('Hapus layanan ini?')) return; await api('/owner/services/' + b.dataset.d, { method: 'DELETE' }); reload(); })));
      function wire(id) {
        $('#x').onclick = closeModal;
        $('#sf').onsubmit = guard(async (e) => {
          e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); f.active = f.active === '1';
          await api('/owner/services' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body: f }); closeModal(); reload();
        });
      }
    }
    if (otab === 'topups') {
      const t = (await api('/owner/topups')).data;
      body.innerHTML = `<div class="glass card"><h3>Pembayaran QRIS</h3>${t.length ? `<div class="scroll"><table class="tbl"><tr><th>#</th><th>User</th><th>Total bayar</th><th>Koin</th><th>Status</th><th>Waktu</th><th></th></tr>${t.map((x) => `
        <tr><td>${x.id}</td><td>${esc(x.username)}</td><td>${rp(x.total)}</td><td>🪙 ${num(x.coins)}</td><td>${badge(x.status)}</td><td class="small muted">${dt(x.created_at)}</td>
        <td>${['pending', 'expired'].includes(x.status) ? `<div class="row"><button class="btn xs" data-ok="${x.id}">Setujui</button>${x.status === 'pending' ? `<button class="btn bad xs" data-no="${x.id}">Tolak</button>` : ''}</div>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty">Belum ada top up.</div>'}</div>`;
      $$('[data-ok]').forEach((b) => (b.onclick = guard(async () => { if (!confirm('Konfirmasi pembayaran sudah diterima?')) return; await api(`/owner/topups/${b.dataset.ok}/approve`, { method: 'POST' }); toast('Koin ditambahkan', 'good'); reload(); })));
      $$('[data-no]').forEach((b) => (b.onclick = guard(async () => { await api(`/owner/topups/${b.dataset.no}/reject`, { method: 'POST' }); reload(); })));
    }
    if (otab === 'orders') {
      const o = (await api('/owner/orders')).data;
      body.innerHTML = `<div class="glass card"><h3>Semua Order</h3>${o.length ? `<div class="scroll"><table class="tbl"><tr><th>#</th><th>User</th><th>Layanan</th><th>Progres</th><th>Biaya</th><th>Mode</th><th>Status</th><th></th></tr>${o.map((x) => `
        <tr><td>${x.id}</td><td>${esc(x.username)}</td><td>${esc(x.service)}<div class="muted small mono" title="${esc(x.link)}">${esc(x.link.slice(-28))}</div></td><td>${num(x.delivered)}/${num(x.quantity)}</td><td>🪙 ${num(x.cost)}</td><td class="small">${x.mode}</td><td>${badge(x.status)}</td>
        <td>${!['completed', 'failed', 'canceled'].includes(x.status) ? `<div class="row"><button class="btn xs" data-c="${x.id}">Selesai</button><button class="btn bad xs" data-f="${x.id}">Gagal</button></div>` : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty">Belum ada order.</div>'}</div>`;
      $$('[data-c]').forEach((b) => (b.onclick = guard(async () => { await api('/owner/orders/' + b.dataset.c, { method: 'PATCH', body: { status: 'completed' } }); reload(); })));
      $$('[data-f]').forEach((b) => (b.onclick = guard(async () => { if (!confirm('Tandai gagal dan kembalikan koin?')) return; await api('/owner/orders/' + b.dataset.f, { method: 'PATCH', body: { status: 'failed', delivered: 0 } }); reload(); })));
    }
    if (otab === 'settings') {
      const s = (await api('/owner/settings')).data;
      const base = location.origin;
      body.innerHTML = `<div class="grid g2" style="align-items:start"><div class="glass card"><form id="sf2">
        <div class="field"><label>NAMA SITUS</label><input name="site_name" value="${esc(s.site_name)}"></div>
        <div class="grid g2"><div class="field"><label>RUPIAH PER 1 KOIN</label><input type="number" name="rupiah_per_coin" value="${s.rupiah_per_coin}"></div>
        <div class="field"><label>BONUS DAFTAR (KOIN)</label><input type="number" name="register_bonus" value="${s.register_bonus}"></div>
        <div class="field"><label>MIN TOP UP (Rp)</label><input type="number" name="min_topup" value="${s.min_topup}"></div>
        <div class="field"><label>MAKS TOP UP (Rp)</label><input type="number" name="max_topup" value="${s.max_topup}"></div></div>
        <div class="field"><label>MASA BERLAKU TAGIHAN (MENIT)</label><input type="number" name="topup_expire_min" value="${s.topup_expire_min}"></div>
        <div class="field"><label>QRIS STATIS MILIK PROVIDER (teks 000201…)</label><textarea name="qris_static" placeholder="00020101021126...6304XXXX">${esc(s.qris_static)}</textarea></div>
        <div class="field"><label>UPSTREAM URL WORKER REAKSI (opsional)</label><input name="upstream_url" value="${esc(s.upstream_url)}" placeholder="https://worker-kamu.example/reaction"></div>
        <div class="field"><label>UPSTREAM KEY</label><input name="upstream_key" value="${esc(s.upstream_key)}"></div>
        <div class="field"><label>WEBHOOK SECRET</label><input name="webhook_secret" value="${esc(s.webhook_secret)}"></div>
        <div class="row"><button class="btn" style="flex:1">Simpan Pengaturan</button><button type="button" class="btn ghost" id="qtest">Uji QRIS</button></div></form></div>
        <div class="glass card"><h3>Integrasi</h3>
        <p class="muted small">Webhook konfirmasi pembayaran (dipanggil oleh sistem mutasi QRIS kamu):</p>
        <pre class="code">POST ${esc(base)}/api/payment/webhook\nx-webhook-secret: &lt;secret&gt;\n{ "total": 15042 }</pre>
        <p class="muted small mt">Callback status order dari worker reaksi:</p>
        <pre class="code">POST ${esc(base)}/api/provider/callback\nx-webhook-secret: &lt;secret&gt;\n{ "order_id": 12, "status": "completed", "delivered": 100 }</pre>
        <p class="muted small mt">Tanpa Upstream URL, order berjalan dalam <b>mode simulasi</b> (progres otomatis, tidak mengirim reaksi sungguhan).</p></div></div>`;
      $('#qtest').onclick = guard(async () => {
        const j = await api('/owner/qris/inspect', { method: 'POST', body: { qris: $('#sf2 [name=qris_static]').value } });
        const i = j.data.info;
        const row = (l, v) => `<div class="row sp small"><span class="muted">${l}</span><b>${esc(v || '-')}</b></div>`;
        modal(`<h3>Uji QRIS</h3><div class="muted small" style="margin-bottom:8px">Pratinjau tagihan Rp10.000 — scan dengan e-wallet <b>lain</b> (bukan akun pemilik QRIS), jangan dibayar.</div>
          <div class="qrbox">${j.data.sample_svg}</div>
          ${row('CRC valid', i.crc_ok ? 'Ya' : 'TIDAK')}${row('Tipe asli', i.type)}${row('Merchant', i.merchant)}${row('Kota', i.city)}${row('Penerbit', i.accounts.map((a) => a.domain).filter(Boolean).join(', '))}${row('Panjang', i.length + ' karakter')}
          ${i.has_amount ? '<p class="small" style="color:var(--warn)">QRIS ini sudah berisi nominal; nominal lama dibuang dan diganti saat tagihan dibuat.</p>' : ''}
          <div class="row" style="margin-top:14px"><button class="btn ghost block" id="cl">Tutup</button></div>`);
        $('#cl').onclick = closeModal;
      });
      $('#sf2').onsubmit = guard(async (e) => {
        e.preventDefault(); const r = await api('/owner/settings', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) });
        toast('Pengaturan disimpan', 'good'); st.cfg = Object.assign(st.cfg, (await api('/config')).data);
      });
    }
  }

  // ---------- router ----------
  async function render() {
    clearTimers(); closeModal();
    const page = (location.hash.replace(/^#\//, '') || '').split('?')[0];
    try {
      if (!st.token) return authPage(page === 'register' ? 'register' : 'login');
      if (!st.user) await loadMe();
      const routes = { dashboard, order: orderPage, history: historyPage, topup: topupPage, docs: docsPage, owner: ownerPage };
      if (['', 'login', 'register'].includes(page)) { location.hash = '#/dashboard'; return; }
      await (routes[page] || dashboard)();
    } catch (e) {
      if (st.token) toast(e.message, 'err');
    }
  }
  window.addEventListener('hashchange', render);
  (async () => {
    try { st.cfg = (await api('/config')).data; document.title = st.cfg.site_name + ' - Reaksi WhatsApp Channel'; } catch (e) { /* abaikan */ }
    render();
  })();
})();
