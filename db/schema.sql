-- tableturn – MySQL-Schema (MySQL 8.0+ / 8.4 LTS, InnoDB, utf8mb4)
--
-- Grundsätze (angelehnt an Shopify):
--   * Mandantenfähig: jede Fachtabelle hat tenant_id als ERSTE Spalte des Primärschlüssels. Alle Abfragen
--     laufen über tenant_id → Indizes passen, und die Daten lassen sich später nach Firma auf mehrere
--     Datenbank-Server verteilen (Sharding), ohne das Schema zu ändern.
--   * Stabile, öffentliche IDs (VARCHAR) je Firma – dieselben IDs wie in der API (z. B. Tisch „t13“).
--   * Geld als Ganzzahl in Cent + Währung; Zeiten als DATE/TIME in Ortszeit des Restaurants,
--     Zeitstempel (created_at/updated_at) als DATETIME(3) in UTC.
--   * Bestellpositionen sind Momentaufnahmen (Name, Preis zum Bestellzeitpunkt) – spätere Kartenänderungen
--     verändern keine alten Bestellungen.
--   * Erweiterbar für Plugins: metafields (beliebige Zusatzfelder an jedem Objekt) und events
--     (Änderungsprotokoll, Grundlage für Webhooks/Synchronisation).
--   * Design-Einstellungen (Farben, Texte, Logo) als JSON-Dokument – wie Shopifys settings_data.json.
--
-- Änderungen am Schema nur über neue, nummerierte Migrationen (schema_migrations).

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INT UNSIGNED NOT NULL PRIMARY KEY,
  applied_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ------------------------------------------------------------------ Firmen (Mandanten)

CREATE TABLE IF NOT EXISTS tenants (
  id                    VARCHAR(32)  NOT NULL PRIMARY KEY,
  slug                  VARCHAR(40)  NOT NULL,              -- Kürzel in der URL (?r=…)
  name                  VARCHAR(80)  NOT NULL,              -- Anzeigename (Kopie von themes.settings.brand.name)
  status                ENUM('active','suspended') NOT NULL DEFAULT 'active',
  password_hash         VARCHAR(200) NOT NULL,              -- scrypt$salt$hash, nie Klartext
  must_change_password  BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_tenants_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Anmeldungen (Restaurant-Admin, Support-Zugriff, Plattform). Gespeichert wird nur der SHA-256 des Tokens.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  CHAR(64)     NOT NULL PRIMARY KEY,
  role        ENUM('tenant','platform') NOT NULL,
  tenant_id   VARCHAR(32)  NULL,
  via         ENUM('platform') NULL,                        -- 'platform' = Support-Zugriff durch tableturn
  expires_at  DATETIME(3)  NOT NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_sessions_tenant (tenant_id),
  KEY ix_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ------------------------------------------------------------------ Einstellungen

CREATE TABLE IF NOT EXISTS tenant_settings (
  tenant_id            VARCHAR(32)   NOT NULL PRIMARY KEY,
  contact_phone        VARCHAR(40)   NOT NULL DEFAULT '',
  contact_email        VARCHAR(120)  NOT NULL DEFAULT '',
  contact_website      VARCHAR(120)  NOT NULL DEFAULT '',
  contact_address      VARCHAR(200)  NOT NULL DEFAULT '',
  booking_online       BOOLEAN       NOT NULL DEFAULT TRUE,
  slot_minutes         SMALLINT      NOT NULL DEFAULT 15,
  allowed_durations    JSON          NOT NULL,              -- z. B. [60, 90, 120]
  default_duration     SMALLINT      NOT NULL DEFAULT 120,
  max_days_ahead       SMALLINT      NOT NULL DEFAULT 180,
  lead_minutes         SMALLINT      NOT NULL DEFAULT 0,
  max_guests           SMALLINT      NOT NULL DEFAULT 0,    -- 0 = keine Grenze
  guest_note           VARCHAR(300)  NOT NULL DEFAULT '',
  preorder_enabled     BOOLEAN       NOT NULL DEFAULT TRUE,
  prep_minutes         SMALLINT      NOT NULL DEFAULT 20,
  updated_at           DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_settings_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Wochentag 0 = Sonntag … 6 = Samstag (wie JavaScript Date.getDay)
CREATE TABLE IF NOT EXISTS opening_days (
  tenant_id  VARCHAR(32) NOT NULL,
  weekday    TINYINT     NOT NULL,
  closed     BOOLEAN     NOT NULL DEFAULT FALSE,            -- Ruhetag (Zeitfenster bleiben für später erhalten)
  PRIMARY KEY (tenant_id, weekday),
  CONSTRAINT fk_opening_days_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT ck_opening_days_weekday CHECK (weekday BETWEEN 0 AND 6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Ein oder mehrere Zeitfenster je Wochentag (z. B. Mittag + Abend)
CREATE TABLE IF NOT EXISTS opening_hours (
  tenant_id  VARCHAR(32) NOT NULL,
  weekday    TINYINT     NOT NULL,
  position   TINYINT     NOT NULL,
  opens_at   TIME        NOT NULL,
  closes_at  TIME        NOT NULL,
  PRIMARY KEY (tenant_id, weekday, position),
  CONSTRAINT fk_opening_hours_day FOREIGN KEY (tenant_id, weekday) REFERENCES opening_days (tenant_id, weekday) ON DELETE CASCADE,
  CONSTRAINT ck_opening_hours_range CHECK (closes_at > opens_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Betriebsferien, Feiertage
CREATE TABLE IF NOT EXISTS closures (
  tenant_id  VARCHAR(32)  NOT NULL,
  position   SMALLINT     NOT NULL,
  starts_on  DATE         NOT NULL,
  ends_on    DATE         NOT NULL,
  note       VARCHAR(80)  NOT NULL DEFAULT '',
  PRIMARY KEY (tenant_id, position),
  KEY ix_closures_dates (tenant_id, starts_on, ends_on),
  CONSTRAINT fk_closures_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT ck_closures_range CHECK (ends_on >= starts_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Design des Buchungs-Plugins (Farben, Schrift, Texte, Logo als Data-URL) – ein JSON-Dokument je Firma
CREATE TABLE IF NOT EXISTS themes (
  tenant_id   VARCHAR(32) NOT NULL PRIMARY KEY,
  settings    JSON        NOT NULL,
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_themes_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ------------------------------------------------------------------ Grundriss

CREATE TABLE IF NOT EXISTS floors (
  tenant_id  VARCHAR(32) NOT NULL,
  id         VARCHAR(24) NOT NULL,
  name       VARCHAR(30) NOT NULL,
  position   SMALLINT    NOT NULL,                          -- Reihenfolge der Reiter
  width      SMALLINT    NOT NULL,                          -- Grundfläche in Zeichen-Einheiten
  height     SMALLINT    NOT NULL,
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_floors_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Räume, Terrassen, Theke, Fenster, Türen … (Reihenfolge = Zeichenreihenfolge)
CREATE TABLE IF NOT EXISTS floor_elements (
  tenant_id  VARCHAR(32) NOT NULL,
  id         VARCHAR(24) NOT NULL,
  floor_id   VARCHAR(24) NOT NULL,
  position   SMALLINT    NOT NULL,
  type       ENUM('terrace','room','service','stairs','bar','pillar','window','door','label') NOT NULL,
  x          SMALLINT    NOT NULL,
  y          SMALLINT    NOT NULL,
  w          SMALLINT    NOT NULL,
  h          SMALLINT    NOT NULL,
  label      VARCHAR(40) NOT NULL DEFAULT '',
  points     JSON        NULL,                              -- Eckpunkte [[x,y],…] bei nicht rechteckigen Formen
  PRIMARY KEY (tenant_id, id),
  KEY ix_elements_floor (tenant_id, floor_id, position),
  CONSTRAINT fk_elements_floor FOREIGN KEY (tenant_id, floor_id) REFERENCES floors (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS dining_tables (
  tenant_id  VARCHAR(32) NOT NULL,
  id         VARCHAR(24) NOT NULL,
  floor_id   VARCHAR(24) NOT NULL,
  position   SMALLINT    NOT NULL,
  name       VARCHAR(20) NOT NULL,
  area       VARCHAR(30) NOT NULL DEFAULT '',
  seats      TINYINT UNSIGNED NOT NULL,
  shape      VARCHAR(12) NOT NULL,                          -- round, oval, rect, L, U, T, poly
  x          SMALLINT    NOT NULL,
  y          SMALLINT    NOT NULL,
  w          SMALLINT    NOT NULL,
  h          SMALLINT    NOT NULL,
  arm        SMALLINT    NULL,                              -- Schenkelbreite bei L/U/T
  rotation   SMALLINT    NULL,                              -- 0/90/180/270 bei L/U/T
  points     JSON        NULL,                              -- freie Form
  PRIMARY KEY (tenant_id, id),
  UNIQUE KEY uq_tables_name (tenant_id, name),
  KEY ix_tables_floor (tenant_id, floor_id, position),
  CONSTRAINT fk_tables_floor FOREIGN KEY (tenant_id, floor_id) REFERENCES floors (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT ck_tables_seats CHECK (seats BETWEEN 1 AND 20)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ------------------------------------------------------------------ Speisekarte

CREATE TABLE IF NOT EXISTS menu_categories (
  tenant_id    VARCHAR(32)  NOT NULL,
  id           VARCHAR(24)  NOT NULL,
  position     SMALLINT     NOT NULL,
  name         VARCHAR(60)  NOT NULL,
  kind         ENUM('food','drink') NOT NULL,
  description  VARCHAR(200) NOT NULL DEFAULT '',
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT fk_categories_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS menu_items (
  tenant_id        VARCHAR(32)  NOT NULL,
  id               VARCHAR(24)  NOT NULL,
  category_id      VARCHAR(24)  NOT NULL,
  position         SMALLINT     NOT NULL,
  name             VARCHAR(80)  NOT NULL,
  description      VARCHAR(300) NOT NULL DEFAULT '',
  price_cents      INT UNSIGNED NOT NULL,
  currency         CHAR(3)      NOT NULL DEFAULT 'EUR',
  diet             ENUM('','meat','pescetarian','vegetarian','vegan') NOT NULL DEFAULT '',
  kcal             SMALLINT UNSIGNED NULL,
  sold_out         BOOLEAN      NOT NULL DEFAULT FALSE,
  -- Angebotszeitraum (leer = immer): Wochentage als Liste, Uhrzeit von/bis, Datum von/bis
  offer_weekdays   JSON         NOT NULL,                   -- z. B. [1,2,3,4,5]; [] = alle Tage
  offer_from       TIME         NULL,
  offer_to         TIME         NULL,
  offer_starts_on  DATE         NULL,
  offer_ends_on    DATE         NULL,
  PRIMARY KEY (tenant_id, id),
  KEY ix_items_category (tenant_id, category_id, position),
  CONSTRAINT fk_items_category FOREIGN KEY (tenant_id, category_id) REFERENCES menu_categories (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 14 Hauptallergene (Codes A–N, LMIV) und Zusatzstoffe (Nummern) als eigene Zeilen → direkt abfragbar
CREATE TABLE IF NOT EXISTS menu_item_allergens (
  tenant_id  VARCHAR(32) NOT NULL,
  item_id    VARCHAR(24) NOT NULL,
  code       CHAR(1)     NOT NULL,
  PRIMARY KEY (tenant_id, item_id, code),
  KEY ix_allergens_code (tenant_id, code),
  CONSTRAINT fk_allergens_item FOREIGN KEY (tenant_id, item_id) REFERENCES menu_items (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS menu_item_additives (
  tenant_id  VARCHAR(32) NOT NULL,
  item_id    VARCHAR(24) NOT NULL,
  code       VARCHAR(3)  NOT NULL,
  PRIMARY KEY (tenant_id, item_id, code),
  CONSTRAINT fk_additives_item FOREIGN KEY (tenant_id, item_id) REFERENCES menu_items (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Kennzeichnungen: feste Schlüssel (spicy, homemade …) oder eigene Texte des Restaurants
CREATE TABLE IF NOT EXISTS menu_item_tags (
  tenant_id  VARCHAR(32) NOT NULL,
  item_id    VARCHAR(24) NOT NULL,
  position   TINYINT     NOT NULL,
  tag        VARCHAR(30) NOT NULL,
  PRIMARY KEY (tenant_id, item_id, position),
  KEY ix_tags_tag (tenant_id, tag),
  CONSTRAINT fk_tags_item FOREIGN KEY (tenant_id, item_id) REFERENCES menu_items (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ------------------------------------------------------------------ Gäste & Buchungen

-- Gäste je Firma (über die E-Mail zusammengeführt) – Grundlage für Stammgäste/CRM
CREATE TABLE IF NOT EXISTS customers (
  tenant_id   VARCHAR(32)  NOT NULL,
  id          VARCHAR(32)  NOT NULL,
  email       VARCHAR(200) NOT NULL,
  first_name  VARCHAR(80)  NOT NULL,
  last_name   VARCHAR(80)  NOT NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (tenant_id, id),
  UNIQUE KEY uq_customers_email (tenant_id, email),
  CONSTRAINT fk_customers_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Reservierung. Name/E-Mail sind die Angaben dieser Buchung (Momentaufnahme), customer_id verknüpft den Gast.
CREATE TABLE IF NOT EXISTS bookings (
  tenant_id     VARCHAR(32)  NOT NULL,
  id            VARCHAR(32)  NOT NULL,
  code          VARCHAR(12)  NOT NULL,                      -- Buchungscode für den Gast (TT-XXXXXX)
  table_id      VARCHAR(24)  NOT NULL,
  customer_id   VARCHAR(32)  NULL,
  booking_date  DATE         NOT NULL,                      -- Ortszeit des Restaurants
  starts_at     TIME         NOT NULL,
  ends_at       TIME         NOT NULL,
  guests        TINYINT UNSIGNED NOT NULL,
  first_name    VARCHAR(80)  NOT NULL,
  last_name     VARCHAR(80)  NOT NULL,
  email         VARCHAR(200) NOT NULL,
  source        ENUM('online','admin') NOT NULL DEFAULT 'online',
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3)  NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE KEY uq_bookings_code (tenant_id, code),
  KEY ix_bookings_day (tenant_id, booking_date, table_id, starts_at),
  KEY ix_bookings_table (tenant_id, table_id, booking_date),
  KEY ix_bookings_customer (tenant_id, customer_id),
  KEY ix_bookings_created (tenant_id, created_at),
  -- Tisch entfernt → seine Buchungen auch (der Grundriss-Editor erlaubt das nur ohne kommende Buchungen)
  CONSTRAINT fk_bookings_table FOREIGN KEY (tenant_id, table_id) REFERENCES dining_tables (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_bookings_customer FOREIGN KEY (tenant_id, customer_id) REFERENCES customers (tenant_id, id),
  CONSTRAINT ck_bookings_time CHECK (ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Vorbestellung zu einer Buchung (0 oder 1 je Buchung)
CREATE TABLE IF NOT EXISTS orders (
  tenant_id       VARCHAR(32)  NOT NULL,
  id              VARCHAR(32)  NOT NULL,
  booking_id      VARCHAR(32)  NOT NULL,
  note            VARCHAR(300) NOT NULL DEFAULT '',
  subtotal_cents  INT UNSIGNED NOT NULL,
  currency        CHAR(3)      NOT NULL DEFAULT 'EUR',
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (tenant_id, id),
  UNIQUE KEY uq_orders_booking (tenant_id, booking_id),
  CONSTRAINT fk_orders_booking FOREIGN KEY (tenant_id, booking_id) REFERENCES bookings (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Positionen als Momentaufnahme; menu_item_id ohne Fremdschlüssel (Gericht kann später gelöscht werden)
CREATE TABLE IF NOT EXISTS order_line_items (
  tenant_id         VARCHAR(32)  NOT NULL,
  order_id          VARCHAR(32)  NOT NULL,
  position          TINYINT      NOT NULL,
  menu_item_id      VARCHAR(24)  NULL,
  name              VARCHAR(80)  NOT NULL,
  category_name     VARCHAR(60)  NOT NULL DEFAULT '',
  kind              ENUM('food','drink') NOT NULL,
  unit_price_cents  INT UNSIGNED NOT NULL,
  quantity          SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (tenant_id, order_id, position),
  KEY ix_line_items_item (tenant_id, menu_item_id),
  CONSTRAINT fk_line_items_order FOREIGN KEY (tenant_id, order_id) REFERENCES orders (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- ------------------------------------------------------------------ Auswertung, Plugins, Protokoll

-- Gespeicherte Berichte der freien Auswertung (Admin-Reiter „Auswertung“)
CREATE TABLE IF NOT EXISTS saved_reports (
  tenant_id   VARCHAR(32) NOT NULL,
  id          VARCHAR(32) NOT NULL,
  name        VARCHAR(80) NOT NULL,
  measure     VARCHAR(32) NOT NULL,
  row_dim     VARCHAR(32) NOT NULL,
  col_dim     VARCHAR(32) NOT NULL DEFAULT '',
  view        ENUM('table','bar') NOT NULL DEFAULT 'table',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (tenant_id, id),
  UNIQUE KEY uq_reports_name (tenant_id, name),
  CONSTRAINT fk_reports_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Zusatzfelder für Plugins (wie Shopify-Metafields): z. B. namespace „loyalty“, key „points“ an einem Gast
CREATE TABLE IF NOT EXISTS metafields (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id   VARCHAR(32)  NOT NULL,
  owner_type  ENUM('tenant','booking','customer','table','menu_item') NOT NULL,
  owner_id    VARCHAR(32)  NOT NULL,                        -- bei owner_type 'tenant' = tenant_id
  namespace   VARCHAR(40)  NOT NULL,
  `key`       VARCHAR(40)  NOT NULL,
  type        ENUM('string','integer','number','boolean','json','date') NOT NULL DEFAULT 'string',
  value       MEDIUMTEXT   NOT NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_metafields (tenant_id, owner_type, owner_id, namespace, `key`),
  KEY ix_metafields_ns (tenant_id, namespace, `key`),
  CONSTRAINT fk_metafields_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Änderungsprotokoll je Firma (Themen wie „bookings/create“) – für Support-Nachvollziehbarkeit,
-- Plugins (GET /api/admin/events?since=…) und künftige Webhooks
CREATE TABLE IF NOT EXISTS events (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  tenant_id     VARCHAR(32)  NOT NULL,
  topic         VARCHAR(40)  NOT NULL,
  subject_type  VARCHAR(20)  NOT NULL,
  subject_id    VARCHAR(32)  NOT NULL DEFAULT '',
  actor         ENUM('guest','admin','support','platform','system') NOT NULL,
  payload       JSON         NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY ix_events_tenant (tenant_id, id),
  KEY ix_events_subject (tenant_id, subject_type, subject_id),
  CONSTRAINT fk_events_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  /*T![auto_id_cache] AUTO_ID_CACHE=1 */; -- TiDB: fortlaufende ids (für ?since=), MySQL ignoriert den Kommentar

INSERT IGNORE INTO schema_migrations (version) VALUES (1);
