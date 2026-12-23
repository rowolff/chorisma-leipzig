# AGENTS.md – CHORisma Leipzig e.V. Mitglieder- & Vereins-App

## 1. Projektziel
Entwicklung einer modernen, API-first Web-App (PWA) für den gemischten Chor **CHORisma Leipzig e.V.** (~100 Mitglieder).
Die Anwendung löst die bisherige Google-Sheets-Mitgliederverwaltung ab und wird schrittweise um Proben-Tracking, Newsfeed, Probenlager- und Konzertkartenverwaltung erweitert. Das Backend ist sauber entkoppelt, damit später native iOS- und Android-Apps dieselbe API nutzen können.

## 2. Tech-Stack & Architektur (verbindlich)
- **Monorepo:** `pnpm` Workspaces (`apps/api`, `apps/web`, `packages/shared`)
- **Backend (`apps/api`):** Hono (TypeScript) auf **Cloudflare Workers**, Datenbank **Cloudflare D1** (SQLite) mit **Drizzle ORM**, Validierung mit **Zod**
- **Authentifizierung:** **Better Auth** (mit Drizzle-Adapter), **strictly Invite-Only** (keine öffentliche Registrierung!). Unterstützt sowohl `HttpOnly`-Cookies (Web) als auch Bearer-Tokens (künftige Mobile-Apps).
- **Frontend (`apps/web`):** **SvelteKit** (Svelte 5 Runes), TypeScript, Tailwind CSS, PWA-Manifest. Kommuniziert ausschließlich über die API (kein direkter DB-Zugriff aus dem Frontend).
- **Shared (`packages/shared`):** Gemeinsame Zod-Schemas, TypeScript-Typen, Rollen- und Berechtigungsdefinitionen.

## 3. Design & UI-Leitlinien
- **Visuelle Orientierung:** Grob angelehnt an **https://www.chorisma-leipzig.de/** (moderne, gut lesbare Sans-Serif-Typografie, klare Hierarchie, freundliche Vereinsästhetik ohne Überladung).
- **Erster Design-Schritt:** Extrahiere beim Initialisieren von `apps/web` Farbpalette, Schriftarten und Abstandslogik von `https://www.chorisma-leipzig.de/` in zentrale CSS Design Tokens (`apps/web/src/lib/styles/tokens.css` bzw. Tailwind-Theme).
- **Mobile-First:** Mitglieder nutzen die App primär am Smartphone (Abmeldung vor der Probe, QR-Code-Scan am Donnerstagabend, News lesen). Große Touch-Targets, schnelle Ladezeiten, klare Status-Badges.
- **Sprache der UI:** Durchgehend Deutsch (`de-DE`, Datumsformat `TT.MM.JJJJ`, Währung `€`).

## 4. Datenschutz, Sicherheit & Umgebungen (HARTE REGELN)
1. **Keine echten Mitgliederdaten in Local oder Staging:**
   - In `local` und `staging` dürfen **niemals** echte personenbezogene Daten verwendet werden.
   - Nutze ausschließlich `apps/api/src/db/seed.ts` mit klar erkennbaren Fantasienutzern (`*.example.test`, z. B. `admin@example.test`, `vorstand@example.test`, `mitglied@example.test`, ~25 fiktive Chormitglieder in allen 8 Stimmgruppen + 3 Schnupperer + Beispielproben).
   - Das Seed-Skript muss hart abbrechen, wenn `APP_ENV === "production"` oder `ALLOW_SEED !== "true"`.
2. **E-Mail-Schutz in Local & Staging:**
   - Wenn `EMAIL_MODE !== "live"`, dürfen keine externen E-Mail-APIs aufgerufen werden (nur Console-Log oder lokales Dev-Preview).
3. **Rollen & minimale Datenexposition (Server-Side RBAC):**
   - Rollen: `member`, `board`, `admin` (Perspektive für Phase 2: optional `choir_director` für News & Anwesenheit ohne Finanzen).
   - Jede API-Route prüft Authentifizierung und Rolle serverseitig.
   - `GET /api/directory` für `member` darf **ausschließlich** `id`, `firstName`, `lastName`, `nameTag` und `voiceGroup` selektieren – **niemals** Adresse, Telefonnummer, E-Mail, Geburtsdatum oder Beitragsdaten.
4. **Geldbeträge & Daten:**
   - Beträge immer als Integer in Cent speichern (z. B. `20000` = 200,00 €).
   - Kalendertage (`birthday`, `rehearsalDate`, `joinedAt`, `leftAt`, `paidAt`) als `YYYY-MM-DD`-String speichern; echte Zeitstempel als Unix-Timestamp.

## 5. Phasenplan

### Phase 1 (MVP – jetzt umsetzen)
1. **Invite-Only Auth & Rollen (`member`, `board`, `admin`):**
   - Einladungslinks mit ablaufendem Einmal-Token (`invitations`), fest gebunden an `member_id` und Rolle.
   - Login, Passwort-Reset, Account-Sperre bei Austritt.
2. **Startseite (`/`) als Home-Shell:**
   - Zeigt nächste Donnerstagsprobe mit 1-Klick-Abmeldung/Zusage, persönlichen Beitragsstatus und einen vorbereiteten Platzhalter-Block für den späteren Newsfeed.
3. **Self-Service & Chorliste:**
   - `/me`: Eigene Stammdaten ansehen und freigegebene Felder (Adresse, Handy, Schokoladenwunsch, Namensschild, Fotoerlaubnis) bearbeiten.
   - `/directory`: Gefilterte Chorliste (nur Vorname, Nachname, Stimmgruppe).
4. **Proben-Tracking & QR-Check-in (Donnerstagsproben):**
   - Serien-Generator für Donnerstage (`scheduled` / `cancelled` / `completed`).
   - Abmeldung durch Mitglieder inkl. optionaler Notiz (`rsvp_status`).
   - **Ein fester QR-Code pro Probe** (zeitlich begrenzt über `checkin_opens_at` bis `checkin_closes_at`). QR-URL: `/checkin?token=<qr_token>` – funktioniert direkt mit der normalen Smartphone-Kamera (inkl. Login-Redirect falls Session abgelaufen).
   - Vorstands-Ansicht je Probe: **Anwesend**, **Entschuldigt**, **Unentschuldigt gefehlt** + **Schnupperer** sowie manueller 1-Klick-Check-in als Fallback.
   - **Fehlzeiten-Radar (`/board/absences`):** Auswertung längerer Fehlzeiten in Folge inkl. letzter Anwesenheit und Vorstands-Notiz (`last_outreach_at`, `last_outreach_note`) zum gezielten Anschreiben (Wechsel auf `passive` oder `left`).
5. **Vorstands-Verwaltung (Sheet-Ablösung):**
   - **Schnupperer (`trial` / `trial_form_open` / `trial_declined`):** Automatische Zählung der 1.–4. Probe über `rehearsal_attendance`, 1-Klick-Vollaufnahme (`promote`: vergibt nächste `M-XXX`-ID, setzt `active`, legt Beitragsjahr an, erstellt optional Invite).
   - **Stammdaten, Status-Historie & Archiv:** Pausieren, Passiv-Wechsel, Austritt (inkl. Rückgabe Tuch/Mappe).
   - **Beiträge & Jahreswechsel:** Jahres-Sätze (`dues_settings`, z. B. 2027: 200 € / 130 €), Ratenzahlungen (`dues_payments`), Saldo & Jahreswechsel-Assistent.
   - **Geburtstagsliste:** Chronologische Übersicht mit Schokoladenwunsch und Checkboxen (besorgt / überreicht).

### Phase 2 – Newsfeed (Startseite `/` nach Login)
- Vorstand & Chorleitung erstellen News-Beiträge (Konzertprogramme, Probeninfos, Events) in Markdown inkl. **PDF-Anhängen** (gespeichert in Cloudflare R2, Auslieferung nur für eingeloggte Nutzer).
- Newsfeed ersetzt den Platzhalter auf `/` als primäre Startseite nach dem Login.
- Beim Veröffentlichen optionaler **automatischer E-Mail-Versand** an gewählte Zielgruppe (einzelne Mails statt BCC, `From: news@chorisma-leipzig.de`, **`Reply-To: chorisma2000@gmail.com`**) inkl. Link zum Beitrag / PDF-Anhang. Versand asynchron (z. B. über Cloudflare Queues / Batch-API).

### Phase 3 – Probenlager-Verwaltung
- Eigene Tabellen (`camps`, `camp_registrations`, `camp_rides`, `camp_ride_passengers`, `camp_rooms`) verknüpft mit `members.id`.
- Anmeldungen, automatische Kostenberechnung nach Tarif, Fahrer-/Mitfahrbörse (wer bietet Plätze an, wer fährt wo mit), Zimmerbelegung und Zahlungsstatus.

### Phase 4 – Konzertkarten-Verwaltung
- Eigene Tabellen (`concerts`, `ticket_reservations`) verknüpft mit `members.id` (und optional externen Käufern).
- Reservierungen (Vollzahler / Ermäßigt), Zahlungs-Tracking und Live-Kontingentübersicht für Vorstand/Admins mit Transaktionsschutz gegen Überbuchung.

### Phase 5 – Native Mobile Apps (optional)
- Anbindung von Android/iOS (z. B. Capacitor oder Expo/React Native) an die bestehende Hono-API mittels Bearer-Token-Auth und `packages/shared`.

## 6. Konventionen für Coding-Agenten
- Keine Business-Logik in Svelte-Komponenten; API-Aufrufe gekapselt in `apps/web/src/lib/api/`.
- Jede neue D1-Änderung ausschließlich als Drizzle-Migration in `apps/api/drizzle/`.
- Vor jedem Commit/Abschluss eines Features: `pnpm typecheck` ausführen und kritische API-Routen (insbesondere RBAC, Directory-Datenschutz und QR-Check-in-Zeitfenster) mit Vitest testen.