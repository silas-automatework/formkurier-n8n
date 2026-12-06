import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const hier = dirname(fileURLToPath(import.meta.url));
const ausgabe = join(hier, '..', 'workflows');
const signaturCode = readFileSync(join(hier, 'signatur.js'), 'utf8');
const aufbereitenCode = readFileSync(join(hier, 'aufbereiten.js'), 'utf8');

const uuid = (text) => {
  const h = createHash('sha256').update(text).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const registrieren = (kampagne) =>
  `https://app.formkurier.com/registrieren?utm_source=n8n&utm_medium=vorlage&utm_campaign=${kampagne}`;

function vorlage({ kennung, name, pfad, ziel, zielNodes, hinweis }) {
  const id = (n) => uuid(`${kennung}:${n}`);
  const nodes = [
    {
      parameters: {
        content: hinweis,
        height: 520,
        width: 420,
        color: 4,
      },
      id: id('hinweis'),
      name: 'So richtest du es ein',
      type: 'n8n-nodes-base.stickyNote',
      typeVersion: 1,
      position: [-520, -160],
    },
    {
      parameters: {
        httpMethod: 'POST',
        path: pfad,
        responseMode: 'responseNode',
        options: { rawBody: true },
      },
      id: id('webhook'),
      name: 'Formkurier-Webhook',
      type: 'n8n-nodes-base.webhook',
      typeVersion: 2,
      position: [0, 0],
      webhookId: id('webhook-pfad'),
    },
    {
      parameters: { jsCode: signaturCode },
      id: id('signatur'),
      name: 'Signatur prüfen',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [220, 0],
    },
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
          conditions: [
            {
              id: id('bedingung-echt'),
              leftValue: '={{ $json.gueltig }}',
              rightValue: '',
              operator: { type: 'boolean', operation: 'true', singleValue: true },
            },
          ],
          combinator: 'and',
        },
        options: {},
      },
      id: id('echt'),
      name: 'Echt?',
      type: 'n8n-nodes-base.if',
      typeVersion: 2.2,
      position: [440, 0],
    },
    {
      parameters: {
        respondWith: 'json',
        responseBody: '={{ { "error": "invalid_signature", "grund": $json.grund } }}',
        options: { responseCode: 401 },
      },
      id: id('abgelehnt'),
      name: 'Ablehnen (401)',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.1,
      position: [660, 200],
    },
    {
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
          conditions: [
            {
              id: id('bedingung-test'),
              leftValue: '={{ $json.type }}',
              rightValue: 'submission.created',
              operator: { type: 'string', operation: 'equals' },
            },
          ],
          combinator: 'and',
        },
        options: {},
      },
      id: id('antwort'),
      name: 'Neue Antwort?',
      type: 'n8n-nodes-base.if',
      typeVersion: 2.2,
      position: [660, -100],
    },
    {
      parameters: {
        respondWith: 'json',
        responseBody: '={{ { "ok": true, "type": $json.type } }}',
        options: {},
      },
      id: id('test-ok'),
      name: 'Testzustellung bestätigen',
      type: 'n8n-nodes-base.respondToWebhook',
      typeVersion: 1.1,
      position: [880, 60],
    },
    {
      parameters: { jsCode: aufbereitenCode },
      id: id('aufbereiten'),
      name: 'Antwort aufbereiten',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [880, -200],
    },
  ];
  const kette = zielNodes(id);
  kette.forEach((node, i) => {
    node.position = [1100 + 220 * i, -200];
  });
  const bestaetigen = {
    parameters: {
      respondWith: 'json',
      responseBody: `={{ { "ok": true, "eventId": $('Antwort aufbereiten').first().json.eventId, "ziel": "${ziel}" } }}`,
      options: {},
    },
    id: id('ok'),
    name: 'Zustellung bestätigen',
    type: 'n8n-nodes-base.respondToWebhook',
    typeVersion: 1.1,
    position: [1100 + 220 * kette.length, -200],
  };
  nodes.push(...kette, bestaetigen);

  const verbindungen = {};
  const verbinde = (von, nach, ausgang = 0) => {
    verbindungen[von] ??= { main: [] };
    while (verbindungen[von].main.length <= ausgang) verbindungen[von].main.push([]);
    verbindungen[von].main[ausgang].push({ node: nach, type: 'main', index: 0 });
  };
  verbinde('Formkurier-Webhook', 'Signatur prüfen');
  verbinde('Signatur prüfen', 'Echt?');
  verbinde('Echt?', 'Neue Antwort?', 0);
  verbinde('Echt?', 'Ablehnen (401)', 1);
  verbinde('Neue Antwort?', 'Antwort aufbereiten', 0);
  verbinde('Neue Antwort?', 'Testzustellung bestätigen', 1);
  const reihe = ['Antwort aufbereiten', ...kette.map((n) => n.name), bestaetigen.name];
  for (let i = 0; i + 1 < reihe.length; i++) verbinde(reihe[i], reihe[i + 1]);

  return {
    name,
    nodes,
    connections: verbindungen,
    settings: { executionOrder: 'v1' },
    meta: { templateCredsSetupCompleted: false },
    tags: [],
  };
}

const gemeinsam = (schritte, kampagne) =>
  [
    '## Formkurier-Antworten in n8n',
    '',
    '1. Workflow speichern und **aktivieren**. Die **Production URL** aus „Formkurier-Webhook“ kopieren.',
    '2. In Formkurier beim Formular unter **Zustellung** diese Adresse als Webhook eintragen (oder `PUT /api/v1/forms/{id}/webhook`).',
    '3. Erst danach das Geheimnis (`whsec_…`) in Formkurier anzeigen und im Node **„Signatur prüfen“** in der ersten Zeile eintragen. Jede neue Adresse bekommt ein neues Geheimnis.',
    ...schritte,
    '',
    'Nur Anfragen mit gültiger Signatur kommen durch, alles andere bekommt 401. Testzustellungen aus Formkurier werden bestätigt, aber nicht weitergereicht.',
    '',
    `Noch kein Formkurier? [7 Tage kostenlos testen](${registrieren(kampagne)}) · [Doku](https://app.formkurier.com/llms.txt?utm_source=n8n&utm_medium=vorlage&utm_campaign=${kampagne})`,
  ].join('\n');

const workflows = [
  vorlage({
    kennung: 'crm-hubspot',
    name: 'Formkurier → HubSpot (Kontakt anlegen oder aktualisieren)',
    pfad: 'formkurier-hubspot',
    ziel: 'hubspot',
    hinweis: gemeinsam(
      [
        '4. Im Node **„HubSpot-Kontakt“** einen HubSpot-Zugang wählen (Private App Token mit `crm.objects.contacts.write`).',
        '5. Die Zuordnung prüfen: E-Mail, Vorname, Nachname, Telefon und Firma erkennt „Antwort aufbereiten“ an üblichen Feld-Keys; alle Antworten landen im Feld *Message*.',
      ],
      'crm-hubspot',
    ),
    zielNodes: (id) => [
      {
        parameters: {
          authentication: 'appToken',
          resource: 'contact',
          operation: 'upsert',
          email: '={{ $json.kontakt.email }}',
          additionalFields: {
            firstName: '={{ $json.kontakt.vorname }}',
            lastName: '={{ $json.kontakt.nachname }}',
            phoneNumber: '={{ $json.kontakt.telefon }}',
            companyName: '={{ $json.kontakt.firma }}',
            message: '={{ "Formkurier: " + $json.formular + " (" + $json.eingang + ")\\n\\n" + $json.text }}',
          },
        },
        id: id('hubspot'),
        name: 'HubSpot-Kontakt',
        type: 'n8n-nodes-base.hubspot',
        typeVersion: 2.1,
        position: [0, 0],
      },
    ],
  }),
  vorlage({
    kennung: 'mail',
    name: 'Formkurier → E-Mail (Antwort mit Anhängen weiterleiten)',
    pfad: 'formkurier-mail',
    ziel: 'mail',
    hinweis: gemeinsam(
      [
        '4. Im Node **„Mail senden“** einen SMTP-Zugang wählen und **Von** und **An** auf eure Adressen setzen.',
        '5. Antworten kommt als Tabelle, hochgeladene Dateien als Anhang. Hat das Formular ein E-Mail-Feld, geht „Antworten“ direkt an die Person.',
      ],
      'mail',
    ),
    zielNodes: (id) => [
      {
        parameters: {
          fromEmail: 'formulare@example.com',
          toEmail: 'team@example.com',
          subject: '={{ "Neue Antwort: " + $json.formular }}',
          emailFormat: 'html',
          html: '={{ $json.html }}',
          options: {
            appendAttribution: false,
            attachments: '={{ Object.keys($binary ?? {}).join(",") }}',
            replyTo: '={{ $json.kontakt.email }}',
          },
        },
        id: id('mail'),
        name: 'Mail senden',
        type: 'n8n-nodes-base.emailSend',
        typeVersion: 2.1,
        position: [0, 0],
        webhookId: id('mail-webhook'),
      },
    ],
  }),
  vorlage({
    kennung: 'tabelle-google-sheets',
    name: 'Formkurier → Google Sheets (eine Zeile je Antwort)',
    pfad: 'formkurier-tabelle',
    ziel: 'google-sheets',
    hinweis: gemeinsam(
      [
        '4. Im Node **„Zeile in Google Sheets“** einen Google-Zugang wählen und die Tabelle per Link auswählen (erstes Blatt).',
        '5. Die Tabelle darf leer sein: Spalten legt der Workflow selbst an, je Feld-Key eine. Eine zweite Zustellung derselben Antwort aktualisiert die Zeile statt sie zu verdoppeln (Spalte `eventId`).',
      ],
      'tabelle-google-sheets',
    ),
    zielNodes: (id) => [
      {
        parameters: {
          jsCode:
            "return $input.all().map((eintrag) => ({ json: { eventId: eintrag.json.eventId, Eingang: eintrag.json.eingang, Formular: eintrag.json.formular, ...eintrag.json.zeile } }));",
        },
        id: id('zeile'),
        name: 'Zeile bauen',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [0, 0],
      },
      {
        parameters: {
          operation: 'appendOrUpdate',
          documentId: { __rl: true, value: '', mode: 'url' },
          sheetName: { __rl: true, value: 'gid=0', mode: 'list', cachedResultName: 'Tabellenblatt1' },
          columns: { mappingMode: 'autoMapInputData', value: {}, matchingColumns: ['eventId'], schema: [] },
          options: { handlingExtraData: 'insertInNewColumn' },
        },
        id: id('sheets'),
        name: 'Zeile in Google Sheets',
        type: 'n8n-nodes-base.googleSheets',
        typeVersion: 4.5,
        position: [0, 0],
      },
    ],
  }),
];

mkdirSync(ausgabe, { recursive: true });
const dateien = ['formkurier-hubspot.json', 'formkurier-mail.json', 'formkurier-google-sheets.json'];
workflows.forEach((wf, i) => writeFileSync(join(ausgabe, dateien[i]), `${JSON.stringify(wf, null, 2)}\n`));
console.log(dateien.map((d) => `workflows/${d}`).join('\n'));
