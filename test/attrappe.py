import json
import os
import re
from urllib.parse import unquote
from mitmproxy import http

PROTOKOLL = os.environ.get("ATTRAPPE_PROTOKOLL", "anfragen.jsonl")
TABELLE: list[list[str]] = []

def sichern() -> None:
    with open(PROTOKOLL + ".tabelle.json", "w") as datei:
        json.dump(TABELLE, datei)

def antwort(flow: http.HTTPFlow, daten, status: int = 200) -> None:
    flow.response = http.Response.make(status, json.dumps(daten), {"Content-Type": "application/json"})

def request(flow: http.HTTPFlow) -> None:
    host = flow.request.pretty_host
    if host not in ("api.hubapi.com", "sheets.googleapis.com", "oauth2.googleapis.com", "www.googleapis.com"):
        flow.response = http.Response.make(599, b"blocked by test proxy", {})
        return
    with open(PROTOKOLL, "a") as datei:
        datei.write(json.dumps({"host": host, "method": flow.request.method, "path": flow.request.path, "body": flow.request.get_text()}) + "\n")
    pfad = flow.request.path
    if host == "api.hubapi.com":
        antwort(flow, {"vid": 101, "isNew": True})
        return
    if host == "oauth2.googleapis.com":
        antwort(flow, {"access_token": "test", "expires_in": 3600, "token_type": "Bearer"})
        return
    if host == "sheets.googleapis.com":
        if re.search(r"/v4/spreadsheets/[^/?]+\?", pfad) or re.search(r"/v4/spreadsheets/[^/?]+$", pfad):
            antwort(flow, {"spreadsheetId": "test", "sheets": [{"properties": {"sheetId": 0, "title": "Tabellenblatt1", "gridProperties": {"rowCount": 1000, "columnCount": 26}}}]})
            return
        if "/values/" in pfad and flow.request.method == "GET":
            antwort(flow, {"range": "Tabellenblatt1", "majorDimension": "ROWS", "values": TABELLE})
            return
        if flow.request.method == "PUT" and "/values/" in pfad:
            treffer = re.search(r"!(\d+):(\d+)", unquote(pfad))
            werte = json.loads(flow.request.get_text() or "{}").get("values", [])
            start = int(treffer.group(1)) - 1 if treffer else len(TABELLE)
            for i, zeile in enumerate(werte):
                while len(TABELLE) <= start + i:
                    TABELLE.append([])
                TABELLE[start + i] = zeile
            sichern()
            antwort(flow, {"spreadsheetId": "test", "updatedRows": len(werte)})
            return
        if ":append" in pfad:
            TABELLE.extend(json.loads(flow.request.get_text() or "{}").get("values", []))
            sichern()
            antwort(flow, {"spreadsheetId": "test", "updates": {"updatedRows": 1}})
            return
        if "values:batchUpdate" in pfad:
            for eintrag in json.loads(flow.request.get_text() or "{}").get("data", []):
                treffer = re.search(r"!?([A-Z]+)(\d+)", eintrag.get("range", ""))
                if not treffer:
                    continue
                zeile = int(treffer.group(2)) - 1
                spalte = sum((ord(c) - 64) * 26**i for i, c in enumerate(reversed(treffer.group(1)))) - 1
                while len(TABELLE) <= zeile:
                    TABELLE.append([])
                for wert in eintrag.get("values", [[]])[0]:
                    while len(TABELLE[zeile]) <= spalte:
                        TABELLE[zeile].append("")
                    TABELLE[zeile][spalte] = wert
                    spalte += 1
            sichern()
            antwort(flow, {"spreadsheetId": "test"})
            return
        antwort(flow, {"spreadsheetId": "test", "replies": [{}]})
        return
    antwort(flow, {})
