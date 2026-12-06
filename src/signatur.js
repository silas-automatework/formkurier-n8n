const GEHEIMNIS = 'whsec_HIER_EINTRAGEN';
const TOLERANZ_SEKUNDEN = 300;

const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256(bytes) {
  const laenge = bytes.length;
  const bloecke = Math.ceil((laenge + 9) / 64) * 64;
  const m = new Uint8Array(bloecke);
  m.set(bytes);
  m[laenge] = 0x80;
  const bits = laenge * 8;
  m[bloecke - 4] = (bits >>> 24) & 0xff;
  m[bloecke - 3] = (bits >>> 16) & 0xff;
  m[bloecke - 2] = (bits >>> 8) & 0xff;
  m[bloecke - 1] = bits & 0xff;
  m[bloecke - 5] = Math.floor(laenge / 0x20000000) & 0xff;
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < bloecke; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = (m[o + 4 * i] << 24) | (m[o + 4 * i + 1] << 16) | (m[o + 4 * i + 2] << 8) | m[o + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
  }
  const aus = new Uint8Array(32);
  h.forEach((x, i) => { aus[4 * i] = x >>> 24; aus[4 * i + 1] = (x >>> 16) & 0xff; aus[4 * i + 2] = (x >>> 8) & 0xff; aus[4 * i + 3] = x & 0xff; });
  return aus;
}

function utf8(text) {
  return new TextEncoder().encode(text);
}

function hmacSha256Hex(schluessel, nachricht) {
  let k = schluessel.length > 64 ? sha256(schluessel) : schluessel;
  const block = new Uint8Array(64);
  block.set(k);
  const innen = new Uint8Array(64 + nachricht.length);
  const aussen = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) { innen[i] = block[i] ^ 0x36; aussen[i] = block[i] ^ 0x5c; }
  innen.set(nachricht, 64);
  aussen.set(sha256(innen), 64);
  return Array.from(sha256(aussen), (b) => b.toString(16).padStart(2, '0')).join('');
}

function gleich(a, b) {
  if (a.length !== b.length) return false;
  let unterschied = 0;
  for (let i = 0; i < a.length; i++) unterschied |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return unterschied === 0;
}

function pruefen(kopf, roh, jetzt) {
  if (!GEHEIMNIS.startsWith('whsec_') || GEHEIMNIS === 'whsec_HIER_EINTRAGEN') return 'Geheimnis fehlt im Node „Signatur prüfen“';
  const zeit = String(kopf['x-formkurier-timestamp'] ?? '');
  const signatur = String(kopf['x-formkurier-signature'] ?? '').trim().toLowerCase();
  if (!/^\d{10}$/.test(zeit) || !signatur) return 'Header fehlen';
  if (Math.abs(jetzt - Number(zeit)) > TOLERANZ_SEKUNDEN) return 'Zeitstempel zu alt';
  const vorne = utf8(`${zeit}.`);
  const nachricht = new Uint8Array(vorne.length + roh.length);
  nachricht.set(vorne);
  nachricht.set(roh, vorne.length);
  return gleich(`sha256=${hmacSha256Hex(utf8(GEHEIMNIS), nachricht)}`, signatur) ? null : 'Signatur falsch';
}

const eingang = $input.first();
const roh = new Uint8Array(await this.helpers.getBinaryDataBuffer(0, 'data'));
const fehler = pruefen(eingang.json.headers ?? {}, roh, Math.floor(Date.now() / 1000));
if (fehler) return [{ json: { gueltig: false, grund: fehler } }];
const ereignis = JSON.parse(new TextDecoder().decode(roh));
return [{ json: { gueltig: true, ...ereignis } }];
