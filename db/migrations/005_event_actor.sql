-- Migration 5: Protokoll – wer hat gehandelt (Benutzername, Anzeigename, Rollen zum Zeitpunkt der Aktion)
-- Leer bei Gästen, Plattform und älteren Einträgen. Einzelne ALTERs wegen TiDB.

ALTER TABLE events ADD COLUMN actor_user VARCHAR(40) NULL AFTER actor;
ALTER TABLE events ADD COLUMN actor_name VARCHAR(80) NULL AFTER actor_user;
ALTER TABLE events ADD COLUMN actor_roles JSON NULL AFTER actor_name;
ALTER TABLE events ADD KEY ix_events_time (tenant_id, created_at);

INSERT INTO schema_migrations (version) VALUES (5);
