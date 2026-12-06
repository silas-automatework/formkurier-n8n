# Formkurier → n8n

Drei n8n-Vorlagen, die Antworten aus [Formkurier](https://formkurier.com/api-und-agenten?utm_source=github&utm_medium=vorlage&utm_campaign=n8n-readme) per signiertem Webhook annehmen und weitergeben:

| Vorlage | Ziel | Import-Link |
| --- | --- | --- |
| [formkurier-hubspot.json](workflows/formkurier-hubspot.json) | HubSpot: Kontakt anlegen oder aktualisieren (per E-Mail) | `https://raw.githubusercontent.com/silas-automatework/formkurier-n8n/main/workflows/formkurier-hubspot.json` |
| [formkurier-mail.json](workflows/formkurier-mail.json) | E-Mail per SMTP: Antwort als Tabelle, Dateien als Anhang | `https://raw.githubusercontent.com/silas-automatework/formkurier-n8n/main/workflows/formkurier-mail.json` |
| [formkurier-google-sheets.json](workflows/formkurier-google-sheets.json) | Google Sheets: eine Zeile je Antwort, Spalten legt der Workflow an | `https://raw.githubusercontent.com/silas-automatework/formkurier-n8n/main/workflows/formkurier-google-sheets.json` |

## Importieren

1. In n8n **Workflows → Import from URL** wählen und einen Import-Link von oben einfügen (oder die Datei herunterladen und **Import from File** nehmen).
2. Workflow speichern und aktivieren, die **Production URL** aus dem Node „Formkurier-Webhook“ kopieren.
3. In Formkurier beim Formular unter **Zustellung** diese Adresse als Webhook eintragen (oder `PUT /api/v1/forms/{id}/webhook`).
4. Danach das Geheimnis (`whsec_…`) anzeigen und im Node **„Signatur prüfen“** in der ersten Zeile eintragen. Jede neue Adresse bekommt ein neues Geheimnis.
5. Im Ziel-Node den eigenen Zugang wählen (HubSpot Private App Token, SMTP oder Google). Die Notiz im Workflow sagt, was je Ziel noch zu setzen ist.
6. In Formkurier **Test senden**: n8n antwortet 200, gibt die Testzustellung aber nicht weiter.

## Was die Vorlagen tun

- **Signatur prüfen:** HMAC-SHA256 über `<Zeitstempel>.<roher Body>`, Vergleich in konstanter Zeit, höchstens 5 Minuten alt. Alles andere bekommt 401 und geht nicht weiter. Der Node braucht keine freigegebenen Node-Module.
- **Zustellung bestätigen:** n8n antwortet erst nach dem Ziel. Schlägt das Ziel fehl, wiederholt Formkurier die Zustellung (1, 5, 30, 120 Minuten).
- **Keine Dopplungen:** HubSpot aktualisiert den Kontakt mit derselben E-Mail, Google Sheets aktualisiert die Zeile mit derselben `eventId`. Nur die Mail kann bei einer Wiederholung doppelt ankommen.
- **Dateien:** Im Modus *Durchreichen* kommen Dateien im Webhook mit und hängen an der Mail. Im Modus *Speichern* steht der Dateiname in der Antwort, die Datei bleibt verschlüsselt in Formkurier.

Format der Webhooks: [llms.txt, Abschnitt Webhooks](https://app.formkurier.com/llms.txt?utm_source=github&utm_medium=vorlage&utm_campaign=n8n-readme).

Noch kein Formkurier? [7 Tage kostenlos testen](https://app.formkurier.com/registrieren?utm_source=github&utm_medium=vorlage&utm_campaign=n8n-readme).

## Geprüft

Jeder Push importiert die drei Vorlagen in ein frisches n8n (Docker, `n8nio/n8n` in der getesteten und der neuesten Version) und schickt signierte, falsch signierte, veraltete und Test-Zustellungen; HubSpot und Google stehen dabei als Attrappe hinter einem Proxy, Mails gehen an ein lokales Postfach.

```sh
pip install mitmproxy aiosmtpd
bash test/docker.sh
```

Die Vorlagen entstehen aus `src/` (`node src/build.mjs`); die JSON-Dateien unter `workflows/` nicht von Hand ändern.

## Lizenz

MIT
