import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [, , ziel, geheimnis, smtpHost = '127.0.0.1', smtpPort = '2525'] = process.argv;
if (!ziel || !geheimnis) {
  console.error('vorbereiten.mjs <zielordner> <whsec_…> [smtp-host] [smtp-port]');
  process.exit(2);
}
const wurzel = new URL('..', import.meta.url).pathname;
mkdirSync(join(ziel, 'workflows'), { recursive: true });

const zugaenge = [
  { id: 'fkTestSmtp000001', name: 'Test-SMTP', type: 'smtp', data: { user: '', password: '', host: smtpHost, port: Number(smtpPort), secure: false, disableStartTls: true } },
  { id: 'fkTestHubspot001', name: 'Test-HubSpot', type: 'hubspotAppToken', data: { appToken: 'pat-test' } },
  {
    id: 'fkTestSheets0001',
    name: 'Test-Google',
    type: 'googleSheetsOAuth2Api',
    data: {
      clientId: 'test',
      clientSecret: 'test',
      oauthTokenData: { access_token: 'test', refresh_token: 'test', token_type: 'Bearer', expires_in: 3600, expiry_date: Date.now() + 86400000 },
    },
  },
];
writeFileSync(join(ziel, 'zugaenge.json'), JSON.stringify(zugaenge, null, 2));

const plan = [
  ['formkurier-mail.json', 'fkTestMail000001', { 'Mail senden': { smtp: zugaenge[0] } }],
  ['formkurier-hubspot.json', 'fkTestHubspot001', { 'HubSpot-Kontakt': { hubspotAppToken: zugaenge[1] } }],
  ['formkurier-google-sheets.json', 'fkTestSheets0001', { 'Zeile in Google Sheets': { googleSheetsOAuth2Api: zugaenge[2] } }],
];

for (const [datei, id, zuordnung] of plan) {
  const wf = JSON.parse(readFileSync(join(wurzel, 'workflows', datei), 'utf8'));
  wf.id = id;
  wf.active = false;
  for (const node of wf.nodes) {
    if (node.name === 'Signatur prüfen') {
      const vorher = node.parameters.jsCode;
      node.parameters.jsCode = vorher.replace("'whsec_HIER_EINTRAGEN';", `'${geheimnis}';`);
      if (node.parameters.jsCode === vorher) throw new Error('Platzhalter für das Geheimnis fehlt');
    }
    if (node.name === 'Mail senden') {
      node.parameters.fromEmail = 'formulare@example.test';
      node.parameters.toEmail = 'team@example.test';
    }
    if (node.name === 'Zeile in Google Sheets') {
      node.parameters.documentId = { __rl: true, value: 'https://docs.google.com/spreadsheets/d/1TESTtestTESTtestTESTtestTESTtestTESTtest00/edit', mode: 'url' };
    }
    const zugang = zuordnung[node.name];
    if (zugang) {
      const [art, eintrag] = Object.entries(zugang)[0];
      node.credentials = { [art]: { id: eintrag.id, name: eintrag.name } };
    }
  }
  writeFileSync(join(ziel, 'workflows', datei), JSON.stringify(wf, null, 2));
}
console.log(plan.map((p) => p[1]).join(' '));
