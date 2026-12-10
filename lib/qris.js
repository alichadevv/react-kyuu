'use strict';
// QRIS (EMV QR) : parse TLV, validasi CRC, ubah QRIS statis -> dinamis (nominal terisi).

function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTLV(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    if (i + 4 > s.length) throw new Error('Struktur QRIS terpotong');
    const tag = s.substr(i, 2);
    const len = parseInt(s.substr(i + 2, 2), 10);
    if (!/^\d{2}$/.test(tag) || !Number.isInteger(len) || !/^\d{2}$/.test(s.substr(i + 2, 2))) throw new Error('Struktur QRIS tidak valid di posisi ' + i);
    const value = s.substr(i + 4, len);
    if (value.length !== len) throw new Error('Panjang data tag ' + tag + ' tidak sesuai (QRIS terpotong?)');
    out.push({ tag, value });
    i += 4 + len;
  }
  return out;
}
const ser = (items) => items.map((x) => x.tag + String(x.value.length).padStart(2, '0') + x.value).join('');
const clean = (s) => String(s || '').replace(/[\r\n\t]+/g, '').trim();

function inspect(raw) {
  const s = clean(raw);
  if (!s.startsWith('000201')) throw new Error('Bukan format QRIS (harus diawali 000201)');
  const items = parseTLV(s);
  const last = items[items.length - 1];
  if (!last || last.tag !== '63' || !/^[0-9A-Fa-f]{4}$/.test(last.value)) throw new Error('Tag CRC (63) tidak ditemukan di akhir QRIS');
  const get = (t) => (items.find((x) => x.tag === t) || {}).value;
  const accounts = items
    .filter((x) => +x.tag >= 26 && +x.tag <= 51)
    .map((x) => {
      let sub = [];
      try { sub = parseTLV(x.value); } catch (e) { /* abaikan */ }
      const g = (t) => (sub.find((y) => y.tag === t) || {}).value;
      return { tag: x.tag, domain: g('00') || '', id: g('01') || g('02') || '' };
    });
  return {
    crc_ok: crc16(s.slice(0, -4)) === last.value.toUpperCase(),
    type: get('01') === '11' ? 'statis' : get('01') === '12' ? 'dinamis' : 'tidak diketahui',
    has_amount: items.some((x) => x.tag === '54'),
    amount: get('54') || null,
    merchant: get('59') || '',
    city: get('60') || '',
    mcc: get('52') || '',
    currency: get('53') || '',
    country: get('58') || '',
    accounts,
    length: s.length,
    _items: items,
    _clean: s
  };
}

function toDynamic(staticQris, amount) {
  const n = Math.round(Number(amount));
  if (!Number.isFinite(n) || n <= 0) throw new Error('Nominal tidak valid');
  const info = inspect(staticQris);
  if (!info.crc_ok) throw new Error('CRC QRIS tidak cocok - string QRIS rusak/terpotong saat disalin. Salin ulang utuh.');
  if (info.currency !== '360') throw new Error('Mata uang QRIS bukan IDR (360)');
  // buang tag 54 (nominal lama) dan 63 (CRC), set tipe jadi dinamis (12)
  let items = info._items.filter((x) => x.tag !== '54' && x.tag !== '63').map((x) => (x.tag === '01' ? { tag: '01', value: '12' } : x));
  // sisipkan tag 54 pada urutan benar (sebelum tag pertama yang > 54)
  let pos = items.findIndex((x) => +x.tag > 54);
  if (pos < 0) pos = items.length;
  items.splice(pos, 0, { tag: '54', value: String(n) });
  const body = ser(items) + '6304';
  return body + crc16(body);
}

module.exports = { crc16, parseTLV, inspect, toDynamic };
