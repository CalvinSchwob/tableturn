-- Version 2: Gastkonten (Kundenkonten je Restaurant, wie Shopify-Kundenkonten)
-- Ein Konto erweitert einen Gast (customers) um ein Passwort; Profil (Name, E-Mail) bleibt in customers.
-- Wird von store-mysql.js migrate() genau einmal ausgeführt (siehe schema_migrations).

CREATE TABLE customer_accounts (
  tenant_id      VARCHAR(32)  NOT NULL,
  customer_id    VARCHAR(32)  NOT NULL,
  password_hash  VARCHAR(255) NOT NULL,
  last_login_at  DATETIME(3)  NULL,
  created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (tenant_id, customer_id),
  CONSTRAINT fk_accounts_customer FOREIGN KEY (tenant_id, customer_id) REFERENCES customers (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Buchung im Konto angelegt → erscheint unter „Meine Buchungen“.
-- (Buchungen ohne Anmeldung mit derselben E-Mail nicht: die E-Mail wird bei der Registrierung nicht bestätigt.)
-- einzelne ALTERs: TiDB kann Fremdschlüssel nicht in einer Mehrfach-Änderung anlegen
ALTER TABLE bookings ADD COLUMN account_id VARCHAR(32) NULL AFTER customer_id;
ALTER TABLE bookings ADD KEY ix_bookings_account (tenant_id, account_id, booking_date);
ALTER TABLE bookings ADD CONSTRAINT fk_bookings_account FOREIGN KEY (tenant_id, account_id) REFERENCES customer_accounts (tenant_id, customer_id);

-- Anmeldungen von Gästen
ALTER TABLE sessions MODIFY COLUMN role ENUM('tenant','platform','customer') NOT NULL;
ALTER TABLE sessions ADD COLUMN customer_id VARCHAR(32) NULL AFTER tenant_id;

INSERT INTO schema_migrations (version) VALUES (2);
