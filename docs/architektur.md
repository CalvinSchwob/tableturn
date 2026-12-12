# Architektur & Datenbasis

Alle Daten aller Firmen (Restaurants) liegen in **einer MySQL-Datenbank**. Die Webseiten greifen nie direkt auf
die Datenbank zu. Sie schicken nur HTTP-Anfragen an die API des Node-Servers (`/api/...`). Der Server prüft
Anmeldung, Firma und Eingaben (`public/js/core.js`) und liest bzw. schreibt über eine Speicher-Schicht (Store).

## Netzdiagramm

```mermaid
flowchart LR
  subgraph Internet
    G["Gast (optional mit Konto)<br/>Buchungsseite /?r=firma"]
    A["Restaurant<br/>Admin-Panel /admin?r=firma"]
    P["tableturn-Team<br/>Plattform /platform"]
    X["Plugins / Fremdsysteme<br/>(Kasse, Newsletter, BI)"]
    W["Apple / Google Wallet"]
  end

  subgraph Server["App-Server (Node.js, server.js)"]
    S["Statische Dateien<br/>public/*"]
    API["REST-API /api/*<br/>core.js: Auth, Mandant, Prüfung"]
    R["Weiterleitung je Restaurant<br/>db/tenant-db.js"]
    ST["Store<br/>db/store-mysql.js"]
  end

  subgraph DB["Standard-Server (nur intern erreichbar)"]
    M[("MySQL 8.4<br/>Firmenliste, Anmeldungen,<br/>Restaurants ohne eigenen Server")]
  end

  subgraph OWN["Eigene Server einzelner Restaurants (optional)"]
    O1[("MySQL<br/>Restaurant A")]
    O2[("MySQL<br/>Restaurant B")]
  end

  G -- "HTTPS: Seiten laden" --> S
  G & A & P -- "HTTPS + JSON<br/>X-Tenant, Bearer-Token" --> API
  X -- "HTTPS + JSON<br/>/api/admin/events, /metafields" --> API
  W -- "Pass abrufen /api/wallet/*" --> API
  API --> R --> ST
  ST -- "TCP 3306, SQL<br/>Connection-Pool, Transaktionen" --> M
  ST -- "TCP 3306 über TLS<br/>Zugangsdaten verschlüsselt gespeichert" --> O1 & O2
```

- Nur der App-Server spricht mit MySQL (Port 3306, im Test an `127.0.0.1` gebunden). Browser und Plugins sehen nur die API.
- Mehrere App-Server können dieselbe Datenbank nutzen: Sitzungen liegen in der Tabelle `sessions`, nicht im Arbeitsspeicher.
  (Ausnahme: die Sperre nach 10 falschen Logins zählt noch je Server-Prozess.)
- Ein Restaurant kann einen **eigenen Datenbank-Server** nutzen (siehe unten). Die Weiterleitung schickt dann alle
  Anfragen mit dessen Firmen-ID dorthin; Firmenliste und Anmeldungen bleiben auf dem Standard-Server.
- **Demo-Modus** (GitHub Pages, ohne Server): dieselbe `core.js` läuft im Browser auf `store-memory.js` mit `localStorage`.
  Ohne `MYSQL_URL` nutzt auch der Server `store-memory.js`, dann mit der Datei `data/db.json`.

## Einrichtung

```bash
# .env im Projektordner (nicht einchecken):
MYSQL_URL=mysql://tableturn:<passwort>@127.0.0.1:3306/tableturn
DB_SECRET_KEY=<lange Zufallszeichenkette>   # für eigene Datenbank-Server der Restaurants; NICHT verlieren oder ändern
# ALLOW_PRIVATE_DB_HOSTS=1                  # nur für lokale Tests: eigene Server auf 127.0.0.1/192.168.x erlauben

npm start        # legt das Schema an (db/schema.sql, idempotent); leere DB -> übernimmt data/db.json oder Demo-Daten
npm run reset    # löscht alle Tabellen und legt Schema + Demo-Daten neu an – ACHTUNG: alle Daten weg
npm run test:int # Vertragstest: JSON-Speicher und MySQL liefern dieselben Daten (db/store.test.mjs), Wegwerf-Datenbank in Docker
```

Der Datenbank-Benutzer braucht `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES` auf die Datenbank.
Voraussetzung: MySQL ≥ 8.0.19 (getestet mit 8.4 LTS), Node 26 (genaue Version: `.node-version`).

## Datenmodell

```mermaid
erDiagram
  tenants ||--o| tenant_settings : hat
  tenants ||--o| themes : hat
  tenants ||--o{ opening_days : "Wochentage"
  opening_days ||--o{ opening_hours : Zeitfenster
  tenants ||--o{ closures : Schliesstage
  tenants ||--o{ sessions : Anmeldungen
  tenants ||--o{ floors : Stockwerke
  floors ||--o{ floor_elements : "Räume, Türen …"
  floors ||--o{ dining_tables : Tische
  tenants ||--o{ menu_categories : Speisekarte
  menu_categories ||--o{ menu_items : Gerichte
  menu_items ||--o{ menu_item_allergens : ""
  menu_items ||--o{ menu_item_additives : ""
  menu_items ||--o{ menu_item_tags : ""
  tenants ||--o{ customers : Gäste
  dining_tables ||--o{ bookings : ""
  customers ||--o{ bookings : ""
  customers ||--o| customer_accounts : "Gastkonto"
  customer_accounts ||--o{ bookings : "Meine Buchungen"
  customer_accounts ||--o{ sessions : Anmeldungen
  bookings ||--o| orders : Vorbestellung
  orders ||--o{ order_line_items : Positionen
  tenants ||--o{ saved_reports : Berichte
  tenants ||--o{ metafields : "eigene Felder"
  tenants ||--o{ events : Protokoll

  tenants { varchar id PK
    varchar slug UK
    enum status }
  bookings { varchar tenant_id PK
    varchar id PK
    varchar code UK
    date booking_date
    time starts_at
    time ends_at
    enum source }
  orders { varchar id PK
    varchar booking_id UK
    int subtotal_cents
    char currency }
  order_line_items { varchar order_id PK
    int position PK
    varchar name
    int unit_price_cents
    int quantity }
  metafields { bigint id PK
    enum owner_type
    varchar owner_id
    varchar namespace
    varchar key
    enum type }
  events { bigint id PK
    varchar topic
    varchar subject_id
    enum actor
    varchar actor_user
    json actor_roles
    json payload }
```

Die vollständige Definition mit allen Spalten steht in [db/schema.sql](../db/schema.sql) (Version 1) und den
Migrationen in [db/migrations/](../db/migrations/) (ab Version 2, z. B. Gastkonten).

### Schema ändern (Migrationen)

`schema.sql` bleibt unverändert. Jede spätere Änderung kommt als neue Datei `db/migrations/NNN_name.sql`, die am Ende
`INSERT INTO schema_migrations (version) VALUES (NNN);` enthält. Beim Start führt der Server alle noch nicht
eingetragenen Versionen der Reihe nach aus. Bestehende Daten bleiben erhalten.

### Eigener Datenbank-Server je Restaurant

| Wo | Was |
| --- | --- |
| Admin-Panel des Restaurants → Reiter „Einstellungen“ → „Datenbank-Server“ | eigenen Server eintragen, auf einen anderen umziehen, zurück auf den Standard-Server |
| Plattform → Firma „Verwalten“ → „Datenbank-Server“ | dasselbe für eine beliebige Firma |
| Plattform → „Standard-Datenbank-Server“ | Standard-Server wechseln (alle Firmen ohne eigenen Server, Firmenliste, Anmeldungen) |

Ablauf beim Umstellen (`db/tenant-db.js`): Verbindung testen → Schema anlegen (`schema.sql` + Migrationen) → alle Daten
der Firma kopieren → Anzahl der Buchungen prüfen → erst dann umschalten. Während des Kopierens sind Änderungen dieser Firma
gesperrt (Antwort 503), damit keine Buchung verloren geht. Der bisherige Server behält seine Daten als Sicherung.

- **Ziel**: leere Datenbank (bzw. eine, in der diese Firma noch nicht liegt), MySQL ≥ 8.0.19, mit TLS. Rechte wie oben.
- **Zugangsdaten** stehen in `tenants.database_url`, verschlüsselt mit AES-256-GCM (Schlüssel aus `DB_SECRET_KEY`). Die API gibt
  nur Host, Port, Benutzer und Datenbank aus, nie das Passwort. Geht `DB_SECRET_KEY` verloren, lassen sich die eigenen Server
  nicht mehr öffnen. Ohne `DB_SECRET_KEY` ist die Funktion aus.
- **Interne Adressen** (127.0.0.1, 10.x, 172.16–31.x, 192.168.x, 169.254.x, IPv6 privat) sind für eigene Server gesperrt,
  sonst könnte ein Restaurant den App-Server Verbindungen ins interne Netz aufbauen lassen. Für lokale Tests:
  `ALLOW_PRIVATE_DB_HOSTS=1`. Der Standard-Server (nur Plattform) darf intern liegen.
- **TLS**: Verbindungen zu eigenen und neuen Servern sind verschlüsselt. Das Zertifikat wird noch nicht geprüft
  (selbstsignierte Zertifikate sind üblich), d. h. kein Schutz gegen gezieltes Abfangen auf dem Netzweg.
- **Ausfall**: Ist der eigene Server nicht erreichbar, antworten Buchungsseite und Admin-Panel dieses Restaurants mit
  „Datenbank nicht erreichbar“ (503); andere Restaurants laufen weiter. Zurückholen geht erst, wenn er wieder erreichbar ist.
- **Standard-Server wechseln**: Das Ziel muss leer sein. Kopiert werden Firmenliste und alle Firmen ohne eigenen Server
  (Firmen mit eigenem Server nur als Eintrag mit ihrer Verbindung). Anmeldungen werden nicht kopiert, d. h. alle melden sich neu an.
  Die neue `MYSQL_URL` wird in `.env` gespeichert.
- Nach einem Umzug haben Ereignisse (`events`) neue IDs; Plugins, die mit `?since=` abfragen, beginnen danach neu.

### Gastkonten

Ein Konto gehört zu genau einem Restaurant (wie Kundenkonten bei Shopify). Ein Gast mit Konto bei zwei Restaurants hat zwei Konten.

| Tabelle | Inhalt |
| --- | --- |
| `customers` | Profil: Vorname, Nachname, E-Mail (eindeutig je Restaurant). Gäste ohne Konto stehen hier auch. |
| `customer_accounts` | Passwort-Hash (scrypt), letzte Anmeldung. Primärschlüssel = `customer_id`. |
| `bookings.account_id` | Buchung wurde im Konto angelegt und erscheint unter „Meine Buchungen“. |
| `sessions` (`role = 'customer'`, `customer_id`) | Anmeldungen von Gästen. |

Buchungen ohne Anmeldung mit derselben E-Mail werden dem Konto **nicht** zugeordnet. Die E-Mail wird bei der Registrierung
nicht bestätigt, sonst könnte jemand mit fremder E-Mail fremde Buchungen sehen. Mit E-Mail-Bestätigung ließen sich diese
Buchungen später übernehmen (`UPDATE bookings SET account_id = … WHERE customer_id = …`).

### Mitarbeiter-Konten und Rollen

Jedes Restaurant hat einen **Hauptzugang** (Benutzer `admin`, Passwort in `tenants.password_hash`, alle Rechte) – das ist das
bisherige Restaurant-Passwort, das tableturn beim Anlegen vergibt und in der Plattform zurücksetzt. Daneben legt das Restaurant
im Reiter „Team“ beliebig viele **Mitarbeiter-Konten** an und weist ihnen **Rollen** zu.

| Tabelle | Inhalt |
| --- | --- |
| `staff_roles` | Rolle je Restaurant: Name (eindeutig), `permissions` = JSON-Liste von Rechten |
| `staff_accounts` | Konto: `username` (eindeutig je Restaurant, klein geschrieben), Name, Passwort-Hash, `active`, `must_change_password`, letzte Anmeldung |
| `staff_account_roles` | Rollen je Konto (mehrere möglich; Löschen einer Rolle entfernt die Zuordnung per CASCADE) |
| `sessions.staff_id` | Anmeldung eines Mitarbeiters (`NULL` = Hauptzugang bzw. Support) |

- **Rechte** stehen als fester Katalog in [public/js/permissions.js](../public/js/permissions.js) (z. B. `bookings.view`,
  `bookings.edit`, `bookings.delete`, `kitchen.view`, `stats.view`, `menu.edit`, `floorplan.edit`, `design.edit`, `settings.edit`,
  `database.manage`, `integrations.manage`, `team.manage`). Ein Konto hat die Rechte aller seiner Rollen zusammen.
- **Prüfung auf dem Server** bei jeder Anfrage: `core.js` ordnet jede Admin-Route in `ADMIN_ROUTES` einem Recht zu; was dort
  fehlt, gibt es nicht (404), fehlendes Recht = 403. Rechte werden je Anfrage aus den Rollen gelesen, Änderungen wirken sofort.
  Die Oberfläche blendet nur aus, was ohnehin abgelehnt würde.
- **Keine Rechteausweitung**: Wer `team.manage` hat, kann nur Rechte vergeben oder entziehen, die das eigene Konto hat, und keine
  Konten ändern, die mehr Rechte haben. Eigenes Konto deaktivieren oder löschen geht nicht.
- **Startpasswort**: Neue Konten und „Passwort zurücksetzen“ erzeugen ein Startpasswort, das nur einmal angezeigt wird; beim
  ersten Anmelden muss ein eigenes gesetzt werden. Deaktivieren, Löschen und Zurücksetzen beenden die Sitzungen des Kontos.
- Jeder Protokolleintrag hält fest, wer gehandelt hat: Benutzername, Name und Rollen zum Zeitpunkt der Aktion (`who`).
  Das Recht `log.view` öffnet den Reiter „Protokoll“.

### Regeln (angelehnt an Shopify)

| Regel | Warum |
| --- | --- |
| `tenant_id` ist die erste Spalte jedes Primärschlüssels und jedes Index | Jede Abfrage ist auf eine Firma beschränkt und bleibt schnell. Später lassen sich Firmen auf mehrere Datenbanken verteilen (Sharding nach `tenant_id`). |
| IDs sind Texte und dieselben wie in der API | Kein Umrechnen zwischen API- und Datenbank-IDs, Import/Export ohne Zuordnungstabellen. |
| Geld in Cent (`*_cents INT`) plus `currency` | Keine Rundungsfehler, mehrere Währungen möglich. |
| `DATE`/`TIME` = Ortszeit des Restaurants, `DATETIME(3)` = UTC | Reservierungen gelten „um 19:00 vor Ort“; Zeitstempel (Anlage, Änderung, Ereignisse) sind weltweit eindeutig. |
| Bestellpositionen sind Schnappschüsse (Name, Kategorie, Preis) | Spätere Änderungen an der Karte verändern alte Bestellungen und Umsätze nicht. |
| Gäste (`customers`) einmal je E-Mail und Firma, Buchung behält Name/E-Mail zum Buchungszeitpunkt | Auswertungen pro Gast möglich, Historie bleibt korrekt. |
| Fremdschlüssel mit `ON DELETE CASCADE` innerhalb einer Firma | Firma löschen entfernt alle ihre Daten. Ein gelöschter Tisch entfernt seine Buchungen (die API erlaubt das nur ohne kommende Buchungen). |
| Design als JSON (`themes.settings`) | Wie `settings_data.json` bei Shopify-Themes: viele Einzelwerte, die nur als Ganzes gelesen werden. |
| `schema_migrations` | Version des Schemas für spätere Änderungen. |

### Beispielabfragen

```sql
-- Umsatz aus Vorbestellungen je Monat
SELECT DATE_FORMAT(b.booking_date, '%Y-%m') AS monat, SUM(o.subtotal_cents) / 100 AS umsatz_eur
FROM bookings b JOIN orders o ON o.tenant_id = b.tenant_id AND o.booking_id = b.id
WHERE b.tenant_id = ? GROUP BY monat ORDER BY monat;

-- Stammgäste: mehr als 3 Besuche
SELECT c.email, c.first_name, c.last_name, COUNT(*) AS besuche
FROM customers c JOIN bookings b ON b.tenant_id = c.tenant_id AND b.customer_id = c.id
WHERE c.tenant_id = ? GROUP BY c.id HAVING besuche > 3 ORDER BY besuche DESC;

-- Meistbestellte Gerichte
SELECT name, SUM(quantity) AS stueck FROM order_line_items WHERE tenant_id = ? GROUP BY name ORDER BY stueck DESC LIMIT 10;
```

## Schnittstellen für Plugins

Alle Endpunkte unter `/api/admin/*` brauchen den Header `Authorization: Bearer <token>` aus `POST /api/admin/login`
und `X-Tenant: <kürzel>`.

| Endpunkt | Zweck |
| --- | --- |
| `POST /api/admin/login` | `{ username?, password }` – ohne `username` (oder `admin`) Hauptzugang, sonst Mitarbeiter-Konto |
| `GET /api/admin/me` | angemeldetes Konto (`user`) und seine Rechte (`permissions`) |
| `GET /api/admin/team` | Rollen und Mitarbeiter-Konten (Recht `team.manage`) |
| `POST /api/admin/team/roles`, `PUT/DELETE /api/admin/team/roles/:id` | Rolle `{ name, permissions }` anlegen / ändern / löschen |
| `POST /api/admin/team/staff` | Konto `{ username, name, roleIds }` anlegen → `{ staff, password }` (Startpasswort, einmalig) |
| `PUT/DELETE /api/admin/team/staff/:id` | Konto ändern `{ name?, roleIds?, active? }` / löschen |
| `POST /api/admin/team/staff/:id/reset-password` | neues Startpasswort → `{ staff, password }` |
| `GET /api/admin/customers?q=` | Gäste mit Anzahl Buchungen |
| `POST /api/account/register`, `POST /api/account/login` | Gastkonto anlegen / anmelden → `{ token, account }` (ohne Admin-Token) |
| `GET /api/account` | Profil und Buchungen des angemeldeten Gastes (Token aus Login) |
| `PUT /api/account` | Vor-/Nachname ändern, optional Passwort (`current`, `next`) |
| `POST /api/account/logout` | Gast abmelden |
| `GET/PUT/DELETE /api/admin/database` | Datenbank-Server des Restaurants: Info / umziehen `{ host, port, user, password, database }` / zurück auf Standard |
| `GET/PUT/DELETE /api/platform/tenants/:id/database` | dasselbe durch die Plattform |
| `GET/PUT /api/platform/database` | Standard-Server: Info / wechseln (danach `relogin: true`) |
| `GET/POST /api/admin/reports`, `DELETE /api/admin/reports/:id` | gespeicherte Auswertungen (Pivot) |
| `GET /api/admin/metafields?ownerType=&ownerId=&namespace=` | eigene Felder lesen |
| `PUT /api/admin/metafields` | eigenes Feld setzen: `{ ownerType, ownerId, namespace, key, type, value }` |
| `DELETE /api/admin/metafields/:id` | eigenes Feld löschen |
| `GET /api/admin/events?since=<id>&limit=&topic=` | Änderungsprotokoll ab einer Ereignis-ID (Polling) |
| `GET /api/admin/log?from=&to=&user=&actor=&role=&topic=&before=<id>&limit=` | Protokoll für den Reiter „Protokoll“ (Recht `log.view`), neueste zuerst; `from`/`to` als ISO-Zeitpunkt, `topic` mit `/` am Ende = ganzer Bereich (z. B. `bookings/`) → `{ events, users, roles }` |

**Metafelder**: Ein Plugin speichert eigene Daten an Firma, Buchung, Gast, Tisch oder Gericht, ohne das Schema zu ändern.
`ownerType`: `tenant | booking | customer | table | menu_item`; `type`: `string | integer | number | boolean | date | json`.
`namespace` und `key`: Kleinbuchstaben, Ziffern und `_`. Beispiel: eine Kasse speichert den bezahlten Betrag mit
`{ "ownerType": "booking", "ownerId": "…", "namespace": "kasse", "key": "bezahlt_cents", "type": "integer", "value": "4590" }`.

**Ereignisse** (`events`): Jede Änderung wird protokolliert, mit Thema, Objekt, Auslöser (`guest | admin | support | platform`), Daten und
– bei Admin-Aktionen – `who = { user, name, roles }` (Spalten `actor_user`, `actor_name`, `actor_roles`, Migration 005).
Buchungseinträge enthalten Code, Gastname, Datum, Zeit, Tisch, Personen und Vorbestellsumme (keine E-Mail);
`bookings/update` zusätzlich `before` mit den alten Werten der geänderten Felder, `bookings/delete` = Stornierung.
Themen: `bookings/create|update|delete`, `menu/update`, `settings/update`, `theme/update`, `floorplan/update`,
`tables/create|update|delete`, `metafields/update`, `accounts/create|update`, `tenant/database_update`,
`team/role_create|role_update|role_delete|staff_create|staff_update|staff_delete|staff_password_reset`,
`tenant/create|update|password_reset|password_changed|support_access`, `auth/login`.
Ein Plugin merkt sich die letzte `id` und fragt mit `?since=<id>` nur Neues ab.
Webhooks (aktive Benachrichtigung) gibt es noch nicht, die Tabelle ist aber ihre Grundlage.

## Speicher-Schicht (Store)

`core.js` kennt keine Datenbank, nur die Store-Schnittstelle. Es gibt zwei Umsetzungen mit gleichem Verhalten:

| Datei | Einsatz |
| --- | --- |
| `db/store-mysql.js` | Server mit `MYSQL_URL` (Produktivbetrieb) |
| `public/js/store-memory.js` | Demo-Modus im Browser (`localStorage`) und Server ohne `MYSQL_URL` (`data/db.json`) |

Wichtige Methoden (alle `async`, erster Parameter ist die Firmen-ID): `getSettings/saveSettings`, `getTheme/saveTheme`,
`getMenu/saveMenu`, `getFloorplan/saveFloorplan/saveTable/deleteTable`,
`listBookings/getBooking/findBooking/saveBooking/deleteBooking`, `listCustomers`, `listReports/saveReport/deleteReport`,
`listMetafields/setMetafield/deleteMetafield`, `addEvent/listEvents`, `listRoles/saveRole/deleteRole`,
`listStaff/getStaff/saveStaff/deleteStaff`, dazu Firmen (`getTenant`, `createTenant`, …)
und Sitzungen (`createSession`, `getSession`, …).
`saveBooking` gibt `false` zurück, wenn der Tisch zu der Zeit schon belegt ist. MySQL prüft das in einer Transaktion
mit Zeilensperre auf dem Tisch, damit zwei gleichzeitige Buchungen nicht beide durchkommen.
Ein neuer Speicher (z. B. PostgreSQL) muss nur diese Methoden umsetzen und `db/store.test.mjs` bestehen.
