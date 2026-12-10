'use strict';
// Render QR code menjadi SVG di server (tanpa CDN). Encoder: Kazuhiko Arase (MIT), via lib/vendor/qrcode.
const QRCode = require('./vendor/qrcode');
const ECL = require('./vendor/qrcode/QRErrorCorrectLevel');

function qrSvg(text, quiet = 4) {
  const qr = new QRCode(-1, ECL.L); // versi otomatis, koreksi L => modul lebih besar, lebih mudah discan dari layar
  qr.addData(String(text));
  qr.make();
  const n = qr.getModuleCount();
  const size = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (qr.isDark(r, c)) {
        let w = 1;
        while (c + w < n && qr.isDark(r, c + w)) w++;
        d += `M${c + quiet} ${r + quiet}h${w}v1h-${w}z`;
        c += w;
      } else c++;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QRIS"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
module.exports = { qrSvg };
