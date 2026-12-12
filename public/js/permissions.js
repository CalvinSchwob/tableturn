// @ts-check
// Rechte für Mitarbeiter-Konten der Restaurants – ein Katalog für Server (core.js) und Rollen-Editor (team-admin.js).
// Rollen bündeln Rechte, ein Konto kann mehrere Rollen haben (Rechte = Vereinigung).
// Der Hauptzugang „admin“ (Restaurant-Passwort) und der Support-Zugriff von tableturn haben immer alle Rechte.

export const OWNER_USERNAME = 'admin';

export const PERMISSION_GROUPS = [
  {
    name: 'Buchungen',
    items: [
      ['bookings.view', 'Belegungsplan und Buchungsliste ansehen', 'inkl. Namen und E-Mail-Adressen der Gäste'],
      ['bookings.edit', 'Buchungen anlegen, ändern und verschieben', ''],
      ['bookings.delete', 'Buchungen löschen', ''],
    ],
  },
  {
    name: 'Betrieb',
    items: [
      ['kitchen.view', 'Küchenansicht', 'Vorbestellungen der nächsten Tage'],
      ['stats.view', 'Auswertung', 'Umsätze, Auslastung, gespeicherte Berichte'],
    ],
  },
  {
    name: 'Einrichtung',
    items: [
      ['menu.edit', 'Speisekarte bearbeiten', ''],
      ['floorplan.edit', 'Grundriss und Tische bearbeiten', ''],
      ['design.edit', 'Design der Buchungsseite bearbeiten', ''],
      ['settings.edit', 'Einstellungen bearbeiten', 'Kontakt, Öffnungszeiten, Buchungsregeln, Vorbestellung'],
      ['database.manage', 'Datenbank-Server ändern', 'alle Daten auf einen anderen Server umziehen'],
      ['integrations.manage', 'Schnittstelle für Plugins', 'Zusatzfelder und Änderungsprotokoll über die API'],
    ],
  },
  {
    name: 'Verwaltung',
    items: [
      ['team.manage', 'Mitarbeiter und Rollen verwalten', 'nur Rechte, die das eigene Konto selbst hat'],
      ['log.view', 'Protokoll ansehen', 'wer wann was geändert hat, inkl. Buchungen und Stornierungen'],
    ],
  },
];

/** Alle Rechte in fester Reihenfolge. */
export const PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map(([key]) => key));

/** Vorlagen für neue Rollen im Editor. */
export const ROLE_TEMPLATES = [
  { name: 'Service', permissions: ['bookings.view', 'bookings.edit', 'kitchen.view'] },
  { name: 'Küche', permissions: ['kitchen.view'] },
  { name: 'Schichtleitung', permissions: ['bookings.view', 'bookings.edit', 'bookings.delete', 'kitchen.view', 'stats.view', 'menu.edit'] },
];

/** Reiter des Admin-Tools → nötige Rechte (eines genügt). */
export const TAB_PERMISSIONS = {
  plan: ['bookings.view'],
  scan: ['bookings.view'],
  list: ['bookings.view'],
  kitchen: ['kitchen.view'],
  stats: ['stats.view'],
  menu: ['menu.edit'],
  tables: ['floorplan.edit'],
  design: ['design.edit'],
  settings: ['settings.edit', 'database.manage'],
  team: ['team.manage'],
  log: ['log.view'],
};
