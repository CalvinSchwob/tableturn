-- Version 3: eigener Datenbank-Server je Restaurant
-- database_url = Verbindung (mysql://…) verschlüsselt mit AES-256-GCM (Schlüssel: DB_SECRET_KEY), NULL = Standard-Server.
-- Die Firmenliste (tenants) und Anmeldungen (sessions) bleiben immer auf dem Standard-Server;
-- alle übrigen Daten der Firma liegen auf ihrem Server (gleiches Schema).

ALTER TABLE tenants ADD COLUMN database_url TEXT NULL AFTER must_change_password;

INSERT INTO schema_migrations (version) VALUES (3);
