const ereignis = $input.first().json;
const daten = ereignis.data ?? {};

const istDatei = (wert) => Array.isArray(wert) && wert.length > 0 && wert.every((d) => d && typeof d === 'object' && 'filename' in d);
const alsText = (wert) => {
  if (wert === null || wert === undefined) return '';
  if (istDatei(wert)) return wert.map((d) => d.filename).join(', ');
  if (Array.isArray(wert)) return wert.map(alsText).join(', ');
  if (typeof wert === 'object') return JSON.stringify(wert);
  return String(wert);
};

const felder = Object.entries(daten).map(([key, wert]) => ({ key, wert: alsText(wert) }));
const suche = (muster) => felder.find((f) => muster.test(f.key) && f.wert)?.wert ?? '';
const email = suche(/e-?mail/i) || (felder.find((f) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.wert))?.wert ?? '');
let vorname = suche(/^(vorname|first_?name|firstname)$/i);
let nachname = suche(/^(nachname|last_?name|lastname|familienname)$/i);
const name = suche(/^(name|voller_?name|full_?name|ihr_?name)$/i);
if (!vorname && !nachname && name) {
  const teile = name.trim().split(/\s+/);
  nachname = teile.length > 1 ? teile.pop() : teile[0];
  vorname = teile.length ? teile.join(' ') : '';
}

const anhaenge = {};
for (const [key, wert] of Object.entries(daten)) {
  if (!istDatei(wert)) continue;
  wert.forEach((datei, i) => {
    if (typeof datei.data !== 'string') return;
    anhaenge[`${key}_${i + 1}`] = { data: datei.data, mimeType: datei.mimeType || 'application/octet-stream', fileName: datei.filename };
  });
}

const html = (text) => text.replace(/[&<>"]/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[z]);
const zellen = 'style="border-bottom:1px solid #ddd;padding:6px 12px 6px 0;vertical-align:top;text-align:left"';
const tabelle = felder.map((f) => `<tr><th ${zellen}>${html(f.key)}</th><td ${zellen}>${html(f.wert).replace(/\n/g, '<br>')}</td></tr>`).join('');

const eingangZeit = new Date(ereignis.createdAt ?? Date.now());
return [{
  json: {
    eventId: ereignis.eventId,
    eingang: eingangZeit.toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }),
    formular: ereignis.form?.name ?? '',
    formularId: ereignis.form?.id ?? '',
    kontakt: {
      email,
      vorname,
      nachname,
      telefon: suche(/tel|phone|handy|mobil/i),
      firma: suche(/^(firma|unternehmen|company|praxis|kanzlei)$/i),
      nachricht: suche(/nachricht|anliegen|message|kommentar|bemerkung/i),
    },
    felder,
    zeile: Object.fromEntries(felder.map((f) => [f.key, f.wert])),
    html: `<p>Neue Antwort auf <b>${html(ereignis.form?.name ?? '')}</b>, eingegangen ${html(eingangZeit.toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }))}.</p><table style="border-collapse:collapse">${tabelle}</table><p style="color:#777">Sendungsnummer ${html(String(ereignis.eventId ?? ''))}</p>`,
    text: felder.map((f) => `${f.key}: ${f.wert}`).join('\n'),
  },
  binary: anhaenge,
}];
