import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const BASIS = process.env.N8N_URL ?? 'http://127.0.0.1:5679';
const GEHEIMNIS = process.env.FK_GEHEIMNIS;
const PROTOKOLL = process.env.ATTRAPPE_PROTOKOLL;
const POSTFACH = process.env.POSTFACH;
assert.ok(GEHEIMNIS && PROTOKOLL && POSTFACH, 'FK_GEHEIMNIS, ATTRAPPE_PROTOKOLL und POSTFACH setzen');

const PFADE = { mail: 'formkurier-mail', hubspot: 'formkurier-hubspot', tabelle: 'formkurier-tabelle' };
const PDF = Buffer.from('%PDF-1.4\n% Formkurier Test\n').toString('base64');

function ereignis(type = 'submission.created') {
  return {
    type,
    eventId: `evt_test_${randomUUID()}`,
    createdAt: new Date().toISOString(),
    form: { id: 'frm_test', name: 'Rückruf <Praxis>', version: 3 },
    data: {
      name: 'Jana Beispiel',
      email: 'jana@example.test',
      telefon: '06331 000000',
      zeit: 'Vormittags',
      themen: ['Termin', 'Rezept'],
      anliegen: 'Bitte zurückrufen.\nGern ab 9 Uhr.',
      befund: [{ filename: 'befund.pdf', mimeType: 'application/pdf', size: 27, data: PDF }],
    },
  };
}

async function senden(pfad, koerper, { geheimnis = GEHEIMNIS, zeit = Math.floor(Date.now() / 1000), ohneSignatur = false } = {}) {
  const roh = JSON.stringify(koerper);
  const kopf = { 'Content-Type': 'application/json', 'X-Formkurier-Timestamp': String(zeit), 'X-Formkurier-Event-Id': koerper.eventId };
  if (!ohneSignatur) kopf['X-Formkurier-Signature'] = `sha256=${createHmac('sha256', geheimnis).update(`${zeit}.${roh}`).digest('hex')}`;
  const r = await fetch(`${BASIS}/webhook/${pfad}`, { method: 'POST', headers: kopf, body: roh, signal: AbortSignal.timeout(10_000) });
  return { status: r.status, body: await r.text() };
}

const anfragen = () => (existsSync(PROTOKOLL) ? readFileSync(PROTOKOLL, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)) : []);
const mails = () => (existsSync(join(POSTFACH, 'new')) ? readdirSync(join(POSTFACH, 'new')).map((d) => readFileSync(join(POSTFACH, 'new', d), 'utf8')) : []);

const ergebnisse = [];
async function fall(name, fn) {
  try {
    await fn();
    ergebnisse.push(`ok    ${name}`);
  } catch (fehler) {
    ergebnisse.push(`FEHLER ${name}: ${fehler.message}`);
  }
}

for (const [ziel, pfad] of Object.entries(PFADE)) {
  await fall(`${ziel}: falsches Geheimnis → 401`, async () => {
    const r = await senden(pfad, ereignis(), { geheimnis: 'whsec_falsch' });
    assert.equal(r.status, 401, r.body);
  });
  await fall(`${ziel}: ohne Signatur → 401`, async () => {
    assert.equal((await senden(pfad, ereignis(), { ohneSignatur: true })).status, 401);
  });
  await fall(`${ziel}: Zeitstempel 10 min alt → 401`, async () => {
    assert.equal((await senden(pfad, ereignis(), { zeit: Math.floor(Date.now() / 1000) - 600 })).status, 401);
  });
  await fall(`${ziel}: Testzustellung → 200 ohne Weitergabe`, async () => {
    const vorher = anfragen().length + mails().length;
    const r = await senden(pfad, ereignis('webhook.test'));
    assert.equal(r.status, 200, r.body);
    assert.equal(anfragen().length + mails().length, vorher);
  });
}

const neu = ereignis();
await fall('mail: Antwort → Mail mit Tabelle und PDF-Anhang', async () => {
  const vorher = new Set(mails());
  const r = await senden(PFADE.mail, neu);
  assert.equal(r.status, 200, r.body);
  const dazu = mails().filter((m) => !vorher.has(m));
  assert.equal(dazu.length, 1);
  const mail = dazu[0];
  assert.match(mail.replace(/=\r?\n/g, ''), new RegExp(neu.eventId));
  assert.match(mail, /To: team@example\.test/);
  assert.match(mail, /Reply-To: jana@example\.test/);
  assert.match(mail, /befund\.pdf/);
  assert.match(mail, /Content-Type: application\/pdf/);
  assert.match(mail, /R=C3=BCckruf &lt;Praxis&gt;|Rückruf &lt;Praxis&gt;/);
});

await fall('hubspot: Antwort → Kontakt anlegen/aktualisieren', async () => {
  const vorher = anfragen().length;
  const r = await senden(PFADE.hubspot, neu);
  assert.equal(r.status, 200, r.body);
  const neue = anfragen().slice(vorher);
  const upsert = neue.find((a) => a.host === 'api.hubapi.com' && a.method === 'POST' && /jana(%40|@)example\.test/.test(a.path + a.body));
  assert.ok(upsert, JSON.stringify(neue));
  const werte = Object.fromEntries(JSON.parse(upsert.body).properties.map((p) => [p.property, p.value]));
  assert.equal(werte.firstname, 'Jana');
  assert.equal(werte.lastname, 'Beispiel');
  assert.equal(werte.phone, '06331 000000');
  assert.match(werte.message, /befund: befund\.pdf/);
});

await fall('tabelle: Antwort → eine Zeile, zweite Zustellung derselben Antwort verdoppelt nicht', async () => {
  assert.equal((await senden(PFADE.tabelle, neu)).status, 200);
  const zweites = ereignis();
  assert.equal((await senden(PFADE.tabelle, zweites)).status, 200);
  assert.equal((await senden(PFADE.tabelle, neu)).status, 200);
  const tabelle = JSON.parse(readFileSync(`${PROTOKOLL}.tabelle.json`, 'utf8'));
  const kopf = tabelle[0];
  for (const spalte of ['eventId', 'Eingang', 'Formular', 'name', 'email', 'themen', 'befund']) assert.ok(kopf.includes(spalte), `Spalte ${spalte} fehlt: ${kopf}`);
  const spalte = (zeile, name) => zeile[kopf.indexOf(name)];
  const zeilen = tabelle.slice(1).filter((z) => z.some(Boolean));
  assert.equal(zeilen.filter((z) => spalte(z, 'eventId') === neu.eventId).length, 1, JSON.stringify(tabelle));
  assert.equal(zeilen.filter((z) => spalte(z, 'eventId') === zweites.eventId).length, 1, JSON.stringify(tabelle));
  const zeile = zeilen.find((z) => spalte(z, 'eventId') === neu.eventId);
  assert.equal(spalte(zeile, 'name'), 'Jana Beispiel');
  assert.equal(spalte(zeile, 'themen'), 'Termin, Rezept');
  assert.equal(spalte(zeile, 'befund'), 'befund.pdf');
});

console.log(ergebnisse.join('\n'));
process.exit(ergebnisse.some((e) => e.startsWith('FEHLER')) ? 1 : 0);
