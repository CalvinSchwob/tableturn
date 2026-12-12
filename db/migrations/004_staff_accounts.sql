-- Migration 4: Mitarbeiter-Konten und Rollen je Restaurant
-- Der Hauptzugang (tenants.password_hash, Benutzer „admin“) bleibt bestehen und hat alle Rechte.
-- Rechte einer Rolle als JSON-Liste aus dem festen Katalog in public/js/permissions.js.

CREATE TABLE IF NOT EXISTS staff_roles (
  tenant_id    VARCHAR(32)  NOT NULL,
  id           VARCHAR(32)  NOT NULL,
  name         VARCHAR(40)  NOT NULL,
  permissions  JSON         NOT NULL,
  created_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (tenant_id, id),
  UNIQUE KEY uq_staff_roles_name (tenant_id, name),
  CONSTRAINT fk_staff_roles_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS staff_accounts (
  tenant_id             VARCHAR(32)  NOT NULL,
  id                    VARCHAR(32)  NOT NULL,
  username              VARCHAR(40)  NOT NULL,              -- Anmeldename, je Firma eindeutig (klein geschrieben)
  display_name          VARCHAR(80)  NOT NULL,
  password_hash         VARCHAR(255) NOT NULL,              -- scrypt$salt$hash, nie Klartext
  active                BOOLEAN      NOT NULL DEFAULT TRUE,
  must_change_password  BOOLEAN      NOT NULL DEFAULT TRUE,
  last_login_at         DATETIME(3)  NULL,
  created_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (tenant_id, id),
  UNIQUE KEY uq_staff_username (tenant_id, username),
  CONSTRAINT fk_staff_accounts_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Rollen je Konto (mehrere möglich)
CREATE TABLE IF NOT EXISTS staff_account_roles (
  tenant_id   VARCHAR(32) NOT NULL,
  account_id  VARCHAR(32) NOT NULL,
  role_id     VARCHAR(32) NOT NULL,
  PRIMARY KEY (tenant_id, account_id, role_id),
  KEY ix_staff_account_roles_role (tenant_id, role_id),
  CONSTRAINT fk_sar_account FOREIGN KEY (tenant_id, account_id) REFERENCES staff_accounts (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_sar_role FOREIGN KEY (tenant_id, role_id) REFERENCES staff_roles (tenant_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Anmeldungen von Mitarbeitern (NULL = Hauptzugang bzw. Support)
ALTER TABLE sessions ADD COLUMN staff_id VARCHAR(32) NULL AFTER customer_id;

INSERT INTO schema_migrations (version) VALUES (4);
