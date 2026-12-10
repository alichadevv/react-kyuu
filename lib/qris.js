'use strict';
// Mengubah QRIS statis milik provider menjadi QRIS dinamis (nominal terisi) + CRC16.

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

function toDynamic(staticQris, amount) {
  let s = String(staticQris || '').trim();
  if (!s.startsWith('000201')) throw new Error('Format QRIS statis tidak valid');
  s = s.replace(/6304[0-9A-Fa-f]{4}$/, '');
  s = s.replace('010211', '010212'); // statis -> dinamis
  const amt = String(Math.round(Number(amount)));
  const tag54 = '54' + String(amt.length).padStart(2, '0') + amt;
  const idx = s.indexOf('5802ID');
  if (idx < 0) throw new Error('QRIS tidak memuat kode negara 5802ID');
  s = s.slice(0, idx) + tag54 + s.slice(idx);
  s += '6304';
  return s + crc16(s);
}

module.exports = { crc16, toDynamic };
