# tableturn
Repo for tracking the development of project tableturn

# Projektplan: Erstellen einer Softwarelösung zum reduzieren ungenutzter Tische in der Gastronomie

Marius Schmidt, Calvin Schwob \- Stand 10\. Dez. 2026

# 1\. Projektübersicht

## Problem

In der Gastronomiebranche besteht das Problem der unbesetzten Tische. Im normalen Betrieb kann nicht gewährleistet werden, dass alle Tische zu allen Zeiten ausgelastet sind, was zu einem Umsatzverlust der Unternehmen führt.

## Lösung

Wir erstellen eine Softwarelösung, welche diese Tische mit Hilfe verschiedener Marketingtools befüllt, um diesen Umsatzverlust größtmöglich zu reduzieren. Dabei sind folgende Marketingtools als Ideen aufgekommen:

- Ein Buchungstool auf der Webseite der betreffenden Unternehmen, welche es den Kunden ermöglicht, bequem Tische zu reservieren und die aktuelle Auslastung zu sehen. Als nächste Version ist auch das Bestellen in einer digitalen Karte des Unternehmens geplant.  
- Senden von E-Mails über Automatisierungen, die Kunden direkt in ihren Postfächern abholt. Diese können zu festen Zeiten (z.B. 11:30 um die Mittagspause abzupassen) gesendet werden. Als weiter Version ist das erstellen dieser Zeiten direkt durch die Unternehmen in einem Onlineportal möglich.  
- Push-Benachritigungen durch eine App auf dem Handy, die den Kunden die Reservierung und Bestellung in einer App ermöglicht sowie ihnen alle Partnerrestaurants in der Nähe anzeigt. Dies ist aber noch in ferner Zukunft.

# 2\. MVP-Umfang

## Im Umfang des MVP-Produkts {#im-umfang-des-mvp-produkts}

- Buchung-Plugin per I-Frame direkt auf der Webseite der betroffenen Firmen. Hier können Kunden die Auslastung einsehen sowie Buchungen vornehmen.

## Nicht im Umfang des MVP-Produktes

- Das versenden der E-Mails via Automatisierungen im Online-Portal  
- Eine App und die damit verbundenen Push-Benachritigungen  
- Erstellung von Grundrissen durch Unternehmen direkt, damit verschiedene Tische auf verschiedenen Geschossen getrackt werden können  
- Das anbieten personalisierter digitaler Karten im Buchungs-Plugin zur Bestellung von Gerichten auf spezielle Uhrzeiten  
- Personalisierung (Firmen-Identität) direkt durch die Firmen in einem Online-Portal  
- Automatisches Tracking der Tische mit hilfe einer Kamera-Lösung, welches Tische als besetzt oder nicht besetzt markieren kann, um den administrativen Aufwand für die Unternehmen während des Betriebes zu minimieren  
- Einbindung der Unternehmen in unsere eigene Datenbank, um hier zu buchen (ähnlich wie Google Maps)  
- Einbindung unserer Buchung-Platform in Google Maps sowie Apple Karten

# Versionen

Die Erstellung wird in verschiedene Versionen gegliedert, um eine Roadmap für die Entwicklung zu erstellen, nach welcher wir vorgehen können. Angefangen mit dem MVP-Produkt, welches als Basis für zukünftige Erweiterungen dient, kann damit die Benutzerfreundlichkeit sowie der Wert für unsere Kunden gesteigert werden.

## Version 1.0 \- MVP

Hierbei wird das grundlegende Produkt erstellt, welches als Basis für alle weiteren Entwicklungen dient sowie für die Akquise der Kunden. Die Bestandteile sind im Absatz “[Im Umfang des MVP-Produkts](#im-umfang-des-mvp-produkts)” beschrieben.

## Version 2.0 \- Customizing und Management über Onlineportal für Kunden

Hierbei wird eine Online-Plattform erstellt, welche es den Kunden ermöglicht, ihre Softwarelösung zu managen. Umfang dieser Version:

- Erstellung von Grundrissen durch Unternehmen direkt, damit verschiedene Tische auf verschiedenen Geschossen getrackt werden können  
- Personalisierung des Buchungs-Plugins  
- Einbindung von Metriken, um effizienz für Kunden sichtbar zu machen

## Version 3.0 \- Verbesserte Buchungserfahrung für Endkunden

Hierbei wird die Buchungserfahrung für Kunden durch das Bestellen von Gerichten zu Wunschzeiten auf digitalen Karten verbessert.

- Erstellung sowie management personalisierter digitaler Karten durch Kunden  
- Bestellen von Tischen sowie Gerichten zu bestimmten Zeiten

## Version 4.0 \- Erweitertes Marketing für Kunden

Hierbei werden erweiterte Marketingmöglichkeiten für Kunden integriert, welcher die Funktionalität unseres Produkts über die MVP-Funktionalitäten hebt. Dazu zählen z.B.:

- Automatisiertes Versenden von E-Mails zu festgelegten Zeiten an Endkunden im Kundenstamm des Kunden  
- Verwendung des Buchungs-Plugin direkt über die Buchungs-Buttons in Google Maps und Apple Karten

## Version 5.0 \- Integration des sozialen Aspektes

Hierbei werden Funktionalitäten eines sozialen Netzwerkes in die Buchung eingebracht. Damit können Buchungen von Tischen für mehrere Accounts freigegeben werden (Gruppenbuchungen) sowie Bestellungen geteilt werden.

- Account-System zum Managen der Bestellungen durch Endkunden  
- Teilen von Buchungen über Accounts hinweg (Gruppenbuchungen)

## Version 6.0 \- Einführung einer App

Hierbei sollten alle vorher implementierten Funktionen in einer Smartphone-App verfügbar sein. Dabei werden neue Funktionen verfügbar gemacht:

- Management von Buchungen  
- Ansicht aller Restaurant in der Nähe mir Auslastung / freien Tischen  
- Ansicht aller digitalen Karten  
- Kaufhistorie des Accounts

## Version 7.0 \- Erweiterung durch neue Zahlungsanbieter

Hierbei können neue Zahlungsanbieter wie SEPA-Lastschrift oder PayPal direkt im Account angelegt und für die Buchung und Bestellung verwendet werden. Auch eine physische Zahlung im Betrieb soll weiterhin möglich sein.

# Vorgehen

Das Vorgehen wird über GitHub-Projects getrackt sowie hier einmal als Tabelle mit Arbeitspaketen aufgelistet.

| Nr. | Arbeitspaket | Aufgaben | Verantwortlicher | Termin |
| :---- | :---- | :---- | :---- | :---- |
| 1 | Erstellung eines Projektplans | Erstellung eines Projektplans mit Problem, Lösung, Umfang, Versionen, Arbeitspaketen, Rollen, Risiken und Gegenmaßnahmen sowie Entscheidungen und Änderungen | Marius Schmidt Calvin Schwob | 10.12.2026 |
| 2 | Erstellung eines MVP-Projekts zum Vorzeigen bei Firmen und Idee zu Pitchen. | Erstellung des im Abschnitt “Im Umfang des MVP-Produkts” genannten Softwareprodukts. Dies dient als Vorzeige-Produkt bei Firmen, um Kunden zu gewinnen. | Marius Schmidt Calvin Schwob | 27.12.2026 |
| 3 | Feldforschung und Pitch bei Firmen | Ausarbeitung der Firmen, welche an so einem Produkt interessiert sind. Dabei direkt Akquise bei Kunden. | Marius Schmidt Calvin Schwob | 17.01.2027 |
| 4 | Erstellung von V 2.0 \- Customizing und Management über Onlineportal für Kunden  | Hierbei werden erweiterte Management-Features für unsere Kunden eingeführt. | Marius Schmidt Calvin Schwob | 31.03.2027 |
| 5 | Erstellung von V 3.0 \- Verbesserte Buchungserfahrung für Endkunden | Hierbei wird die Buchungserfahrung für Kunden durch das Bestellen von Gerichten zu Wunschzeiten auf digitalen Karten verbessert. | Marius Schmidt Calvin Schwob | 31.05.2027 |
| 6 | Erstellung von V 4.0 \- Erweitertes Marketing für Kunden | Hierbei werden erweiterte Marketingmöglichkeiten für Kunden integriert, welcher die Funktionalität unseres Produkts über die MVP-Funktionalitäten hebt Dazu zählen z.B.: | Marius Schmidt Calvin Schwob | 31.07.2027 |
| 7 | Erstellung von V 5.0 \- Integration des sozialen Aspektes | Hierbei werden Funktionalitäten eines sozialen Netzwerkes in die Buchung eingebracht. Damit können Buchungen von Tischen für mehrere Accounts freigegeben werden (Gruppenbuchungen) sowie Bestellungen geteilt werden. | Marius Schmidt Calvin Schwob | 30.09.2027 |
| 8 | Erstellung V 6.0 \- Einführung einer App | Hierbei sollten alle vorher implementierten Funktionen in einer Smartphone-App verfügbar sein. Dabei werden neue Funktionen verfügbar gemacht: | Marius Schmidt Calvin Schwob | 31.12.2027 |
| 9 | Erstellung von V 7.0 \- Erweiterung durch neue Zahlungsanbieter | Hierbei können neue Zahlungsanbieter wie SEPA-Lastschrift oder PayPal direkt im Account angelegt und für die Buchung und Bestellung verwendet werden. Auch eine physische Zahlung im Betrieb soll weiterhin möglich sein. | Marius Schmidt Calvin Schwob | 31.06.2028 |

# 
# Demo-App (Prototyp Buchungs-Plugin)

Testweise Web-App zur Tischreservierung im Stil einer Airline-Sitzplatzbuchung. Node.js-Server mit einer MySQL-Datenbank für alle Firmen; die Webseiten lesen und schreiben nur über die API. Aufbau, Netzdiagramm, Datenmodell und Plugin-Schnittstellen: [docs/architektur.md](docs/architektur.md).

```bash
npm ci               # einmalig, nach jedem Update erneut (Node-Version: .node-version)
npm start            # startet http://localhost:3000
npm run reset        # Datenbank mit Demo-Daten neu erzeugen
npm test             # schnelle Tests ohne Datenbank
npm run check        # alles, was auch im Pull Request geprüft wird: Sicherheitslücken, Lint, Typen, Tests, toter Code
npm run check:voll   # zusätzlich Vertragstest gegen MySQL (braucht Docker, startet eine Wegwerf-Datenbank)
npm run security     # Zugangsdaten im Code, Workflows, Pakete und unsichere Muster (braucht Docker)
npm run hooks        # einmalig: prüft ab dann jeden Commit auf Lint-Fehler und Zugangsdaten (braucht Docker)
```

Jeder Pull Request durchläuft dieselben Prüfungen ([ci.yml](.github/workflows/ci.yml)); die Demo auf GitHub Pages wird erst danach veröffentlicht.

- **Typprüfung**: Dateien mit `// @ts-check` in der ersten Zeile werden streng geprüft, die übrigen kommen nach und nach dazu.
- **Testabdeckung**: Sie darf nicht sinken. Steigt sie, hebt `npm test` die Schwellen in `vitest.config.mjs` an; die Änderung gehört in den Commit.
- **Fehlalarm der Sicherheitsprüfung**: Codestellen mit Begründung und `// nosemgrep: <regel>` direkt darüber ausnehmen, Platzhalter in `.betterleaks.toml`. Echte Zugangsdaten, die schon gepusht sind, sofort austauschen.
- **Altbestand im Linter**: `eslint-suppressions.json` führt die vorhandenen `confirm`- und `prompt`-Aufrufe, neue werden gemeldet. Nach dem Ersetzen: `npx eslint . --prune-suppressions`.

- **Datenbank**: `MYSQL_URL=mysql://user:passwort@host:3306/tableturn` in der Datei `.env` (wird nicht eingecheckt). Beim Start wird das Schema angelegt ([db/schema.sql](db/schema.sql)); ist die Datenbank leer, werden die Daten aus `data/db.json` übernommen oder Demo-Daten angelegt.
- Schema-Änderungen kommen als Migration in `db/migrations/` und werden beim Start automatisch ausgeführt – vorhandene Daten bleiben erhalten. `npm run reset` dagegen löscht alle Daten.
- Ohne `MYSQL_URL` speichert der Server wie bisher in `data/db.json` – praktisch zum schnellen Ausprobieren, aber nur für einen Server-Prozess.

- **Buchungsansicht** `http://localhost:3000` – Grundriss mit freien und reservierten Tischen zur gewählten Zeit (Standard grün/rot, im Design-Editor anpassbar), bei mehreren Stockwerken mit Reitern inkl. Anzahl freier Tische, Belegungskalender pro Tisch, Reservierung per Formular.
- **Admin-Tool** `http://localhost:3000/admin` – Belegungsplan pro Tag (nach Stockwerken gruppiert), Buchungsliste mit Suche/CSV-Export, Buchungen bearbeiten/löschen.
- **Grundriss-Editor** (im Admin-Tool) – für Umstellungen und bauliche Veränderungen:
  - *Tische & Stühle*: Tische hinzufügen, verschieben, Größe/Form ändern, Stühle per +/− anpassen, duplizieren, löschen. Überschneidende Tische werden markiert.
  - *Stockwerke*: beliebig viele Etagen anlegen, umbenennen, sortieren, löschen oder den Grundriss einer Etage kopieren; Tische lassen sich auf ein anderes Stockwerk umziehen.
  - *Grundriss & Räume*: Räume, Außenbereiche, Küche/Service, Treppen, Theke, Fenster, Türen/Durchgänge, Säulen und Beschriftungen anlegen, verschieben, skalieren und drehen; Grundfläche je Stockwerk anpassen.
  - *Nicht rechteckige Räume*: Räume, Außenbereiche, Küche/Service und Theke per Vorlage (L-, U-, T-Form, abgeschrägte Ecken) oder frei über Eckpunkte formen – Eckpunkte ziehen, mit ＋ auf einer Kante einfügen, per Doppelklick/Entf entfernen; Spiegeln und Drehen.
  - *Tischformen*: rund, oval, eckig, L-, U- und T-Form (Schenkelbreite und Ausrichtung einstellbar) sowie freie Form mit eigenen Eckpunkten. Stühle werden automatisch entlang der Tischkanten verteilt, Überschneidungen werden markiert.
  - Änderungen sind ein Entwurf mit Rückgängig/Wiederholen und werden erst mit „Speichern“ übernommen. Tische (und Stockwerke) mit kommenden Buchungen können nicht gelöscht werden; reicht die Platzzahl für bestehende Buchungen nicht mehr, gibt es eine Warnung. Demo-Passwort `admin` (über `ADMIN_PASSWORD` änderbar, Port über `PORT`).
- **Digitale Speisekarte & Vorbestellung**:
  - *Im Buchungsdialog* sehen Gäste die Karte und bestellen Speisen & Getränke direkt mit – die Bestellung ist bei Ankunft fertig, bezahlt wird vor Ort. Filter nach Ernährungsform (pescetarisch, vegetarisch, vegan – gilt für Speisen), „Ohne Allergene“ (14 Hauptallergene), Suche und „nur zu meiner Uhrzeit bestellbar“. Gerichte außerhalb ihres Angebotszeitraums sind ausgegraut (mit Grund); der Server prüft das ebenfalls.
  - *Admin-Reiter „Speisekarte“*: Kategorien (Speisen/Getränke) und Einträge mit Preis, Beschreibung, Allergenen, Zusatzstoffen, Ernährungsform, Kennzeichnungen (z. B. scharf, hausgemacht – oder eigene wie „Regional“, die danach bei allen Gerichten wählbar sind), kcal und „ausverkauft“ pflegen; Angebotszeitraum nach Wochentagen, Uhrzeit und Datum (z. B. Frühstück, Mittagstisch, Tagesgericht) mit Schnellauswahl.
  - *Admin-Reiter „Küche“*: Monatskalender mit Anzahl vorbestellter Gerichte je Tag, Vorbereitungsliste (Summen je Gericht mit Uhrzeiten) und Zeitplan „fertig zur Ankunft“ mit Anmerkungen; getrennt nach Speisen/Getränken, druckbar.
  - Vorbestellungen erscheinen außerdem in den Buchungsdetails, im Belegungsplan (🍽), in der Buchungsliste, in der Suche und im CSV-Export. Bestellungen speichern Name und Preis zum Bestellzeitpunkt – spätere Kartenänderungen verändern sie nicht.
- **Design-Editor** (im Admin-Tool, Reiter „Design“) – Firmenidentität des Buchungs-Plugins:
  - *Marke*: Name, Slogan, Logo-Upload (wird automatisch verkleinert), Hinweis „Reservierung über tableturn“ ein-/ausblenden.
  - *Tische & Zustände*: eigene Farben (Tischplatte, Rand, Stühle, Schrift) für „Frei“, „Reserviert“ und den optionalen Zustand „Bald reserviert“ (Reservierung beginnt in den nächsten X Minuten); Rahmen für „Ausgewählt“, Deckkraft/Ausgrauen für „Zu wenig Plätze“, Stühle ein/aus, Eckenrundung.
  - *Seite, Grundriss, Schrift & Formen, Texte*: alle Farben des Plugins und des Grundrisses, Schriftart (nur Systemschriften, keine externen Font-Server), Eckenrundungen sowie alle Beschriftungen und Legenden-Texte.
  - Vorlagen (Standard, Bistro, Elegant, Frisch, Farbenblind-freundlich), Kontrast-Warnungen, Export/Import als JSON.
  - Live-Vorschau: alle Tischzustände nebeneinander (rund/eckig/L) und das echte Plugin als Desktop/Tablet/Smartphone in den Ansichten Sitzplan, Buchungsdialog und Bestätigung – in der Vorschau werden keine Buchungen angelegt. Gespeichert wird erst mit „Speichern“.
- **Einstellungen** (im Admin-Tool, Reiter „Einstellungen“) – generelle Einstellungen des Restaurants, gelten sofort für Buchungsseite, Server-Prüfung, Belegungsplan und Küche:
  - *Kontakt*: Telefon, E-Mail, Website, Adresse – erscheinen auf der Buchungsseite und in der Bestätigung.
  - *Öffnungszeiten* je Wochentag (oder Ruhetag) mit bis zu drei Zeitfenstern, z. B. 11:30–14:30 und 17:30–23:00 (Mittagspause). Reservierungen müssen innerhalb eines Zeitfensters beginnen und enden; Pausen sind in den Zeitachsen schraffiert.
  - *Schließtage & Betriebsferien* (einzelne Tage oder Zeiträume mit Anlass) – online gesperrt, im Kalender schraffiert; Admins können trotzdem eintragen.
  - *Online-Reservierung*: an/aus, Zeitraster (15/30/60 Min.), wählbare Aufenthaltsdauern und Standarddauer, buchbar im Voraus (Tage), Mindestvorlauf, max. Personen pro Online-Buchung (größere Gruppen werden auf die Telefonnummer verwiesen), Hinweistext für Gäste.
  - *Vorbestellung*: an/aus und Vorbereitungszeit der Küche (Richtwert im Reiter „Küche“).
  - Name, Logo und Farben bleiben im Reiter „Design“. Nicht unterstützt: Öffnungszeiten über Mitternacht.
- **Buchung speichern** (Bestätigung nach der Reservierung):
  - *Kalender (.ics)*: Termin mit Buchungscode, Tisch, Personen, Vorbestellung und Erinnerung 2 Stunden vorher – öffnet sich in Apple Kalender, Outlook usw. *Google Kalender*: Link mit vorausgefülltem Termin. Uhrzeiten gelten als Ortszeit des Restaurants.
  - *PDF*: Reservierungsbestätigung (A4) mit Buchungscode und QR-Code, Termin, Vorbestellung mit Preisen und Kontakt – im Browser erzeugt, ohne Bibliothek.
  - *Apple Wallet / Google Wallet*: Pass mit QR-Code (Buchungscode), Termin, Tisch und Vorbestellung; Apple zeigt ihn zur Reservierungszeit auf dem Sperrbildschirm an. Die Buttons erscheinen nur, wenn der Server dafür eingerichtet ist (nicht im Demo-Modus). Der Server gibt einen Pass nur bei passendem Buchungscode **und** Nachnamen heraus (`GET /api/wallet/apple|google?r=<kürzel>&code=…&name=…`).
  - Einrichtung Apple (Apple-Developer-Konto nötig): Pass Type ID anlegen, Zertifikat + Schlüssel als PEM exportieren, Apple-WWDR-Zwischenzertifikat laden; dann `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID`, `APPLE_PASS_CERT`, `APPLE_PASS_KEY`, optional `APPLE_PASS_KEY_PASSWORD`, `APPLE_WWDR_CERT` setzen. Signiert wird mit dem Programm `openssl` (muss auf dem Server installiert sein).
  - Einrichtung Google (einmalig):
    1. In der [Google Pay & Wallet Console](https://pay.google.com/business/console) ein Ausstellerkonto anlegen → *Aussteller-ID* = `GOOGLE_WALLET_ISSUER_ID`.
    2. In der [Google Cloud Console](https://console.cloud.google.com/) ein Projekt anlegen, die *Google Wallet API* aktivieren, ein Dienstkonto anlegen und dafür einen JSON-Schlüssel erstellen.
    3. In der Wallet Console unter *Nutzer* die E-Mail-Adresse des Dienstkontos (`…@….iam.gserviceaccount.com`) als Entwickler hinzufügen – fehlt das, meldet Google „permission denied“.
    4. Auf dem Server `GOOGLE_WALLET_ISSUER_ID` setzen und den Schlüssel als `GOOGLE_WALLET_KEY` (kompletter Inhalt der JSON-Datei, z. B. auf Render) oder `GOOGLE_WALLET_KEY_FILE` (Pfad) hinterlegen.
    5. Solange das Ausstellerkonto im Demo-Modus ist, können nur Google-Konten, die in der Wallet Console als *Testnutzer* eingetragen sind, den Pass speichern; für alle Gäste dort die Veröffentlichung beantragen.
    - Der Server legt den Pass über die Wallet-API an (geänderte Buchung → Pass wird aktualisiert) und leitet dann zu Google weiter; meldet Google einen Fehler, zeigt die Seite ihn im Klartext an (und das Server-Log).
- **Eigener Datenbank-Server** (Admin-Tool, Reiter „Einstellungen“ → „Datenbank-Server“; Plattform → Firma „Verwalten“) – ein Restaurant kann seine Daten auf einem eigenen MySQL-Server ablegen. Beim Umstellen werden alle Daten kopiert und geprüft, erst dann wird umgeschaltet; der alte Server behält eine Sicherung. Zurück auf den Standard-Server geht genauso. In der Plattform lässt sich außerdem der Standard-Server wechseln (danach melden sich alle neu an). Zugangsdaten werden verschlüsselt gespeichert (`DB_SECRET_KEY` in `.env` nötig), interne Adressen sind gesperrt (für lokale Tests `ALLOW_PRIVATE_DB_HOSTS=1`). Details: [docs/architektur.md](docs/architektur.md#eigener-datenbank-server-je-restaurant).
- **Gastkonto** (Buchungsseite, oben rechts „Anmelden“) – je Restaurant ein eigenes Konto:
  - *Registrieren* mit Vorname, Nachname, E-Mail und Passwort (mind. 8 Zeichen); *Anmelden* auch direkt aus dem Buchungsdialog.
  - Angemeldet werden Name und E-Mail im Buchungsdialog automatisch eingetragen (nicht änderbar), die Reservierung erscheint unter „Mein Konto“.
  - *Mein Konto*: kommende und vergangene Buchungen (Datum, Uhrzeit, Tisch, Personen, Vorbestellung, Buchungscode), Vor-/Nachname ändern, Passwort ändern (meldet andere Geräte ab), Abmelden. Die Anmeldung bleibt nach dem Neuladen erhalten (12 Stunden).
  - Buchungen ohne Anmeldung werden nicht nachträglich dem Konto zugeordnet, weil die E-Mail nicht bestätigt wird. Details und Tabellen: [docs/architektur.md](docs/architektur.md#gastkonten).
- **Team: Mitarbeiter-Konten und Rollen** (im Admin-Tool, Reiter „Team“):
  - Jeder Mitarbeiter bekommt ein eigenes Konto (Name, Benutzername, Startpasswort – beim ersten Anmelden muss ein eigenes Passwort gesetzt werden). Anmeldung im Admin-Tool mit Benutzername + Passwort; der bisherige Zugang des Restaurants bleibt als *Hauptzugang* (`admin`, Benutzername darf leer bleiben) mit allen Rechten.
  - *Rollen* bündeln einzelne Rechte (Buchungen ansehen / ändern / löschen, Küche, Auswertung, Speisekarte, Grundriss, Design, Einstellungen, Datenbank-Server, Plugin-Schnittstelle, Team verwalten). Ein Konto kann mehrere Rollen haben; Vorlagen für Service, Küche und Schichtleitung. Die Rechte-Matrix zeigt alle Rollen auf einen Blick.
  - Mitarbeiter sehen nur die Reiter, für die sie Rechte haben; ohne „Buchungen ändern“ sind Buchungen nur lesbar. Der Server prüft jede Anfrage selbst, Änderungen an Rollen wirken sofort.
  - Konten deaktivieren, Passwort zurücksetzen, löschen – die Person wird dabei sofort abgemeldet. Wer Team-Rechte hat, kann nur Rechte vergeben, die er selbst hat. Details: [docs/architektur.md](docs/architektur.md#mitarbeiter-konten-und-rollen).
- **Scanner** (im Admin-Tool, Reiter „Scanner“, Recht „Buchungen ansehen“): liest den QR-Code unter dem Buchungscode – auf der Bestätigung, im PDF und im Wallet-Pass – mit der Kamera des Geräts und zeigt die Buchung mit Ampel (heute ✓ / anderer Tag ! / nicht gefunden ✕), Name, Tisch, Zeit, Personen und Vorbestellung. Code von Hand eingeben geht auch. `admin.html?view=scan` zeigt nur den Scanner (z. B. Tablet am Einlass). Die Kamera braucht HTTPS oder `localhost`; erkannt wird mit dem BarcodeDetector des Browsers oder, wo er fehlt (Chrome/Edge unter Windows), mit [jsQR](public/js/vendor/README.md) (Apache-2.0, wird nur dann geladen). Der QR-Code selbst entsteht ohne Bibliothek in `public/js/qr.js`.
- **Protokoll** (im Admin-Tool, Reiter „Protokoll“, Recht „Protokoll ansehen“): wer wann was getan hat – Buchungen (angelegt, geändert mit alten Werten, storniert), Anmeldungen, Team, Speisekarte, Grundriss, Design, Einstellungen. Filter nach Zeitraum, Benutzer (auch Gäste und Support), Rolle und Bereich. Liegt in der Datenbank (Tabelle `events`) und zieht beim Datenbank-Umzug mit.
- **Auswertung** (im Admin-Tool, Reiter „Auswertung“) – BI-Dashboard für das Restaurant:
  - *Filter*: Zeitraum (letzte 7/30/90 Tage, dieser/letzter Monat, nächste 14 Tage = bereits gebucht, frei wählbar) und Stockwerk.
  - *Kennzahlen* mit Vergleich zur Vorperiode gleicher Länge (▲▼, bei Quoten in Prozentpunkten): Umsatz, Buchungen, Gäste, Tischauslastung, Sitzplatzauslastung, Umsatz je verfügbarer Platzstunde (RevPASH), Ø Bon je Vorbestellung, Ø Umsatz je Gast, Vorbestellquote, Ø Personen je Buchung, Ø Aufenthalt, Online-Anteil.
  - *Diagramme*: Verlauf je Tag (ab 63 Tagen je Kalenderwoche) für Umsatz, Buchungen, Gäste, Auslastung oder Ø Bon; Heatmap Tischauslastung nach Wochentag × Uhrzeit; Top 10 Gerichte; Kennzahlen je Tisch (sortierbar); Verteilung nach Gruppengröße und Buchungsvorlauf. Werte stehen als Tooltip an jedem Balken bzw. jeder Zelle.
  - *Eigene Auswertung (Pivot)*: eine Kennzahl nach bis zu zwei Merkmalen aufteilen – Tag, Kalenderwoche, Monat, Wochentag, Uhrzeit, Tisch, Stockwerk, Bereich, Gruppengröße, Herkunft (online/Personal), mit/ohne Vorbestellung, Buchungsvorlauf, Speisen/Getränke, Kategorie, Gericht. Als Tabelle mit Summen und Farbschattierung oder als Balken, CSV-Export (Excel-tauglich), sechs Vorlagen, eigene Berichte speichern.
  - Definitionen: *Umsatz* = vorbestellte Speisen & Getränke zum Preis bei Bestellung (Verzehr vor Ort ohne Kassenanbindung fehlt). *Tischauslastung* = belegte Tischminuten ÷ Öffnungsminuten aller Tische (nach den aktuellen Öffnungszeiten, Ruhetage zählen nicht). *Sitzplatzauslastung* = Gäste × Minuten ÷ Plätze × Öffnungsminuten. *RevPASH* = Umsatz ÷ verfügbare Platzstunden. *Herkunft* wird seit dieser Version je Buchung gespeichert (ältere Buchungen zählen als online).
  - Berechnet wird im Browser (`public/js/metrics.js`), eigene Berichte werden je Firma in der Datenbank gespeichert (`/api/admin/reports`). Das Demo-Restaurant enthält dafür Beispielbuchungen der letzten 10 Wochen.
- **Plattform-Verwaltung** `http://localhost:3000/platform` – für tableturn als Anbieter (mehrere Restaurants = Firmen auf einer Installation):
  - *Firmenliste* mit Status, Kontakt, Tischen/Plätzen, kommenden/allen Buchungen, letzter Buchung; Suche.
  - *Firma anlegen*: Name, optional Kürzel (sonst aus dem Namen), E-Mail, Telefon. Das Restaurant startet mit Beispiel-Grundriss, leerer Speisekarte und einem zufälligen Startpasswort, das nur einmal angezeigt wird (gespeichert wird nur der Hash) – zusammen mit den Links. Bei der ersten Anmeldung muss das Restaurant ein eigenes Passwort festlegen.
  - *Verwalten*: Name und Kontakt ändern, Passwort zurücksetzen (meldet alle Geräte ab), sperren/freischalten (Buchungsseite und Admin-Panel sind dann gesperrt), löschen (Bestätigung durch Eingabe des Kürzels).
  - *Support-Zugriff*: öffnet das Admin-Panel der Firma in einem neuen Tab – Buchungen anlegen/ändern, Speisekarte, Grundriss, Design und Einstellungen wie das Restaurant selbst, auch bei gesperrten Firmen. Ein Banner kennzeichnet den Zugriff; das Restaurant-Passwort lässt sich darüber nicht ändern.
  - Jede Firma hat ein eigenes Kürzel in der URL: Buchungsseite `/?r=kuerzel`, Admin-Panel `/admin?r=kuerzel`. Ohne `?r=` wird die erste Firma (Demo-Restaurant `zur-demo`) verwendet, bestehende Links funktionieren also weiter. Ein alter Datenbestand (`data/db.json` ohne Firmen) wird beim Start automatisch zur Firma `zur-demo` mit dem bisherigen Admin-Passwort.
  - Passwörter: Plattform `platform` (über `PLATFORM_PASSWORD` setzen), Demo-Restaurant `admin` (über `ADMIN_PASSWORD`, gilt nur beim Anlegen der Datenbank). Passwörter werden mit scrypt gehasht, Sitzungen liegen (als Hash) in der Datenbank; nach 10 Fehlversuchen pro IP sind Anmeldungen 15 Minuten gesperrt. Im Demo-Modus (GitHub Pages) gibt es keinen echten Passwortschutz – alle Daten liegen im Browser.

## GitHub Pages (Demo-Modus)

GitHub Pages kann keinen Node-Server ausführen. Die App erkennt das automatisch und läuft dort im **Demo-Modus**: dieselbe Logik (`public/js/core.js`) läuft im Browser, Daten werden im `localStorage` gespeichert. Gast- und Admin-Ansicht teilen sich die Daten daher nur im selben Browser. Ein gelber Hinweisbalken zeigt den Modus an und erlaubt das Zurücksetzen der Demo-Daten.

Einrichtung (einmalig): **Settings → Pages → Build and deployment → Source: „GitHub Actions“**. Danach veröffentlicht der Workflow `.github/workflows/ci.yml` bei jedem Push auf `main` den Ordner `public/`, sobald alle Prüfungen grün sind.

- Buchungsansicht: `https://<user>.github.io/tableturn/`
- Admin-Tool: `https://<user>.github.io/tableturn/admin.html` (Demo-Passwort `admin`)
- Plattform-Verwaltung: `https://<user>.github.io/tableturn/platform.html` (Demo-Passwort `platform`)
