# AGENTS.md – CHORisma Leipzig e.V. Mitglieder- & Vereins-App

## 1. Projektziel
Entwicklung einer modernen, API-first Web-App (PWA) für den gemischten Chor **CHORisma Leipzig e.V.** (~100 Mitglieder).
Die Anwendung löst die bisherige Google-Sheets-Mitgliederverwaltung ab und wird schrittweise um Proben-Tracking, Newsfeed, Probenlager- und Konzertkartenverwaltung erweitert. Das Backend ist sauber entkoppelt, damit später native iOS- und Android-Apps dieselbe API nutzen können.

## 2. Tech-Stack & Architektur (verbindlich)
- **Runtime & Monorepo:** Node.js `v26.15.1` (siehe `.nvmrc`, `engines.node >= 26.0.0`), `pnpm` Workspaces (`pnpm@10.12.1`, `apps/api`, `apps/web`, `packages/shared`)
- **Backend (`apps/api`):** Hono 5 (TypeScript) auf **Cloudflare Workers** (`wrangler ^4.177.0`), Datenbank **Cloudflare D1** (SQLite) mit **Drizzle ORM**, Validierung mit **Zod**, lokale Seed-/Test-DB via `better-sqlite3` & Vitest 5
- **Authentifizierung:** **Better Auth** (mit Drizzle-Adapter), **strictly Invite-Only** (keine öffentliche Registrierung!). Unterstützt sowohl `HttpOnly`-Cookies (Web) als auch Bearer-Tokens (künftige Mobile-Apps).
- **Frontend (`apps/web`):** **SvelteKit 3** (Svelte 5 Runes, `#lib/*` Subpath-Imports), TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), `@sveltejs/adapter-cloudflare` v10 auf **Cloudflare Workers mit Static Assets** (`apps/web/cloudflare.config.ts`, Deploy via `cf deploy --prebuilt`), PWA-Manifest, QR-Code-Darstellung (`qrcode`). Kommuniziert ausschließlich über die API (kein direkter DB-Zugriff aus dem Frontend).
- **Shared (`packages/shared`):** Gemeinsame Zod-Schemas, TypeScript-Typen, Rollen-/Berechtigungsdefinitionen, deutsche UI-Labels, Formatierer (`de-DE`, `€`) sowie reine Fachlogik (z. B. Beitrags-Stichtagsberechnung).

## 3. Design & UI-Leitlinien
- **Visuelle Orientierung:** Angelehnt an **https://www.chorisma-leipzig.de/** (moderne, gut lesbare Sans-Serif-Typografie, klare Hierarchie, freundliche Vereinsästhetik ohne Überladung).
- **Design Tokens & Logo:** Zentrale CSS Design Tokens in `apps/web/src/lib/styles/tokens.css` (weiße Grundfläche `#ffffff`, Nebenfläche `#f7f8f8`, Vereinsblau `#336799` / `#3398cc`, charakteristische 6-Farben-Leiste `#ffcc00`, `#ff9900`, `#ff6600`, `#9966ff`, `#336799`, `#3398cc`, lokal self-gehostete Schriftarten `@fontsource/raleway` & `@fontsource/source-sans-3` ohne externe Google-Fonts-Requests, Containerbreite `1000px`). Im Header wird das transparente `CHORisma`-Cutout-Logo (`apps/web/static/logo.png`) mit dynamischer Bereichs-Hintergrundfarbe analog zur Website eingebunden.
- **Mobile-First:** Mitglieder nutzen die App primär am Smartphone (Abmeldung vor der Probe, QR-Code-Scan am Donnerstagabend, News lesen). Große Touch-Targets, schnelle Ladezeiten, klare Status-Badges.
- **Sprache der UI:** Durchgehend Deutsch (`de-DE`, Datumsformat `TT.MM.JJJJ`, Währung `€`).

## 4. Datenschutz, Sicherheit & Umgebungen (HARTE REGELN)
1. **Keine echten Mitgliederdaten in Local oder Staging:**
   - In `local` und `staging` dürfen **niemals** echte personenbezogene Daten verwendet werden.
   - Nutze ausschließlich `apps/api/src/db/seed.ts` mit klar erkennbaren Fantasienutzern (`*.example.test`, z. B. `admin@example.test`, `vorstand@example.test`, `mitglied@example.test`, ~25 fiktive Chormitglieder in allen 8 Stimmgruppen + 3 Schnupperer + Beispielproben).
   - Das Seed-Skript muss hart abbrechen, wenn `APP_ENV === "production"` oder `ALLOW_SEED !== "true"`.
   - Für `APP_ENV === "staging"` muss zwingend ein eigenes `SEED_PASSWORD` (mind. 12 Zeichen, verschieden vom öffentlichen lokalen `DEV_SEED_PASSWORD` aus `README.md`, z. B. via GitHub Secret `STAGING_SEED_PASSWORD`) gesetzt sein; das öffentliche `DEV_INVITE_TOKEN` wird auf Staging nicht angelegt (Einladungen werden über `/board/members` erstellt) und `staging.chorisma-leipzig.app` ist zusätzlich durch **Cloudflare Access** geschützt.
2. **E-Mail-Schutz in Local & Staging:**
   - Wenn `EMAIL_MODE !== "live"`, dürfen keine externen E-Mail-APIs aufgerufen werden (nur Console-Log oder lokales Dev-Preview).
3. **Rollen & minimale Datenexposition (Server-Side RBAC):**
   - Rollen: `member` („Mitglied“), `board` („Vereinsleitung“ – gemeinsame Rolle für Vorstand & Chorleitung mit Zugriff auf News, Proben, Mitglieder, Schnupperer, Beiträge & Geburtstage, jedoch ohne Audit-Log, Fehlerlogs und Rollenverwaltung), `admin` („Admin“).
   - Jede API-Route prüft Authentifizierung und Rolle serverseitig.
   - `GET /api/directory` für `member` darf **ausschließlich** `id`, `firstName`, `lastName`, `nameTag`, `voiceGroup` und `avatarUrl` selektieren – **niemals** Adresse, Telefonnummer, E-Mail, Geburtsdatum, Beitragsdaten oder interne R2-Keys.
4. **Geldbeträge & Daten:**
   - Beträge immer als Integer in Cent speichern (z. B. `20000` = 200,00 €).
   - Kalendertage (`birthday`, `rehearsalDate`, `joinedAt`, `leftAt`, `paidAt`) als `YYYY-MM-DD`-String speichern; echte Zeitstempel als Unix-Timestamp.
5. **Rechtliches, Cookies & Datenschutz-Telemetrie (DSGVO / TDDDG):**
   - Keine externen Drittanbieter-Fonts oder Marketing-/Tracking-Cookies (ausschließlich technisch notwendige Cookies nach § 25 Abs. 2 Nr. 2 TDDDG: `HttpOnly`-Session-Cookie sowie Cloudflare-Sicherheits-Cookies `__cf_bm` und `cf_clearance` für Bot-Schutz/Managed Challenge, plus `localStorage`/`sessionStorage` für Datenschutz-Kenntnisnahme & Stale-Chunk-Recovery → kein kommerzielles Cookie-Banner nötig).
   - Öffentliche Pflichtseiten `/impressum` (Chorisma e. V., VR 3338), `/datenschutz` (Art. 13 DSGVO, aktuell Version `2026-12-v5`) und `/nutzungsbedingungen` (Forenregeln) jederzeit im Footer verlinkt.
   - Versionierter Erstbesuchs-Datenschutzhinweis je neuem Gerät (`localStorage` + `CURRENT_PRIVACY_POLICY_VERSION` in `packages/shared/src/legal.ts`) kombiniert mit serverseitiger Dokumentation (`user.privacy_accepted_at` / `user.privacy_policy_version` über `POST /api/me/privacy-accept` und `/invite`).
   - Anonymisierte Fehler-Telemetrie ohne PII (`app_error_logs`, `POST /api/telemetry/error`, automatische PII-Maskierung & Query-Token-Entfernung in `apps/api/src/lib/pii-scrub.ts`, max. 30 Tage Aufbewahrung, Admin-Ansicht unter `/board/errors`).

## 5. Phasenplan

### Phase 1 (MVP – umgesetzt)
1. **Invite-Only Auth & Rollen (`member`, `board`, `admin`):**
   - Einladungslinks mit ablaufendem Einmal-Token (`invitations`, SHA-256-gehasht), fest gebunden an `member_id` und Rolle; Web-Flow unter `/invite`.
   - Login (`/login` inkl. sicherem Deep-Link-Redirect), Passwort-Reset (`/forgot-password`, `/reset-password`), sofortige Account-Sperre (`banned = true`) inkl. Session-Widerruf bei Austritt (`status = 'left'`), sowie Admin-Rollenverwaltung.
2. **Startseite (`/`) als Home-Shell:**
   - Zeigt nächste Donnerstagsprobe mit 1-Klick-Abmeldung/Zusage, persönlichen Beitragsstatus und einen vorbereiteten Platzhalter-Block für den späteren Newsfeed.
   - **Beitrags-Zusatzinfos auf `/`:**
     - Dynamische Anzeige der Zahlungsweise und des nächsten Überweisungs-Stichtags (`getPaymentDueDateInfo` in `packages/shared/src/dues.ts`):
       - **jährlich:** bis `31.01.` des jeweiligen Jahres
       - **halbjährlich:** bis `31.01.`, `31.07.` des jeweiligen Jahres
       - **quartalsweise:** bis `31.01.`, `30.04.`, `31.07.`, `31.10.` des jeweiligen Jahres
     - Aufklappbare Vereins-Kontoverbindung inkl. 1-Klick-„IBAN kopieren“:
       - Konto: Commerzbank, Kontoinhaber: CHORisma Leipzig e.V., IBAN: `DE42 8604 0000 0251 1483 00`, BIC: `COBADEFFXXX`.
3. **Self-Service & Mitgliederliste:**
   - `/me`: Eigene Stammdaten ansehen und freigegebene Felder (Adresse, Handy, Schokoladenwunsch, Namensschild, Fotoerlaubnis) bearbeiten.
   - `/directory`: Gefilterte Mitglieder-Übersicht (UI-Titel „Mitglieder“, nur Vorname, Nachname, Namensschild, Stimmgruppe).
4. **Proben-Tracking & QR-Check-in (Donnerstagsproben):**
   - Serien-Generator für Donnerstage (`scheduled` / `cancelled` / `completed`) unter `/board/rehearsals`.
   - Abmeldung durch Mitglieder inkl. optionaler Notiz (`rsvp_status`).
   - **Ein fester QR-Code pro Probe** (zeitlich begrenzt über `checkin_opens_at` bis `checkin_closes_at`). QR-URL: `/checkin?token=<qr_token>` – funktioniert direkt mit der normalen Smartphone-Kamera (inkl. Login-Redirect falls Session abgelaufen). Im Vorstandsbereich (`/board/rehearsals/[id]`) als scannbarer QR-Code inkl. Link-Kopie und Schnellaktion zum Öffnen des Check-in-Fensters.
   - Vorstands-Ansicht je Probe (`/board/rehearsals/[id]`): **Anwesend**, **Entschuldigt**, **Unentschuldigt gefehlt** + **Schnupperer** inkl. Namens-/Nr.-/Stimmgruppen-Suchfeld über alle 4 Tabs (`Treffer/Gesamt`-Anzeige), QR-Code in der mobilen Ansicht direkt oben unter dem Probentitel sowie manueller 1-Klick-Check-in als Fallback.
   - **Fehlzeiten-Radar (`/board/absences`):** Auswertung längerer Fehlzeiten in Folge inkl. letzter Anwesenheit, Vorstands-Notiz (`last_outreach_at`, `last_outreach_note`) und Schnellaktionen zum Wechsel auf `passive` oder `left`.
5. **Vorstands-Verwaltung (Sheet-Ablösung):**
   - **Schnupperer (`/board/trials`, `trial` / `trial_form_open` / `trial_declined`):** Automatische Zählung der 1.–4. Probe über `rehearsal_attendance`, 1-Klick-Vollaufnahme (`promote`: vergibt nächste `M-XXX`-ID, setzt `active`, legt Beitragsjahr an, erstellt optional Invite).
   - **Stammdaten, Status-Historie & Archiv (`/board/members`):** Pausieren, Passiv-Wechsel, Austritt (inkl. Account-Sperre), Einladungslinks und Admin-Rollenwechsel.
   - **Beiträge & Jahreswechsel (`/board/dues`):** Jahres-Sätze (`dues_settings`, z. B. 2027: 200 € / 130 € / 60 €), Ratenzahlungen (`dues_payments`), Saldo & idempotenter Jahreswechsel-Assistent.
   - **Geburtstagsliste (`/board/birthdays`):** Chronologische Übersicht mit Schokoladenwunsch, Checkboxen (besorgt / überreicht) und Filter-Toggle zum Ausblenden bereits überreichter Einträge.

### Phase 2 – Newsfeed (Startseite `/` nach Login) & Production-Readiness (**umgesetzt**)
- **Vereinte Rolle `board` („Vereinsleitung“ für Vorstand & Chorleitung):** Vorstand und Chorleitung teilen eine gemeinsame RBAC-Rolle mit Vollzugriff auf Newsfeed, Proben & QR, Fehlzeiten, Schnupperer, Mitglieder, Beiträge und Geburtstage – ausschließlich Audit-Log (`/board/audit`), Fehlerlogs (`/board/errors`) und Rollenvergabe bleiben `admin`-exklusiv. Beide lokalen Demo-Konten (`vorstand@example.test` & `chorleitung@example.test`) nutzen diese Rolle.
- **Newsfeed & PDF-Anhänge:** Vorstand & Chorleitung erstellen News-Beiträge (Konzertprogramme, Probeninfos, Events) in Markdown (escape-first XSS-sicherer Renderer) inkl. **PDF-Anhängen** (Magic-Byte-Prüfung `%PDF-`, max. 10 MB, gespeichert in Cloudflare R2 in EU-Jurisdiktion, Auslieferung streng nur für eingeloggte Nutzer via `GET /api/news/attachments/:id`).
- Newsfeed ersetzt den Platzhalter auf `/` als primäre Startseite nach dem Login; Verwaltung unter `/board/news` (E-Mail-Versand und Zielgruppe „Alle inkl. Schnupperer“ für den Chorleitungs-Workflow standardmäßig vorausgewählt).
- **E-Mail-Versand via Brevo (EU) & HTML-Multipart-Templates:** Beim Veröffentlichen optionaler automatischer Einzelversand an gewählte Zielgruppe (niemals BCC, `From: news@chorisma-leipzig.app`, **`Reply-To: news@chorisma-leipzig.app`** mit Domain-Alignment und Cloudflare Email Routing → `chorisma2000@gmail.com`; der von Cloudflare Email Routing verwaltete SPF-Record wurde im Cloudflare-DNS um `include:spf.brevo.com` ergänzt; Brevo Branded Subdomain `news` / `r.news` / `img.news` via OpenTofu + Anonymous Email Tracking aktiv; `mail-tester.com` 9/10) via Brevo HTTP-REST-API (`EMAIL_API_KEY` Worker-Secret bei `EMAIL_MODE = "live"`, asynchron via `executionCtx.waitUntil`). Alle System- und News-E-Mails (Newsfeed, Einladungen, Passwort-Reset) werden als barrierefreie, bildfreie **HTML + Plain-Text Multipart-Mails** im CHORisma-Layout (`apps/api/src/lib/email-template.ts`, 6-Farben-Leiste, System-Sans-Serif, escape-first Markdown-Rendering, CTA-Button ohne URL-Mismatch-Links sowie „Noten & Learning-Files“-Signatur) erzeugt. Bei `EMAIL_MODE !== "live"` garantiert keine externen API-Calls.
- **DDD Domain-Service-Schicht (`apps/api/src/services/`):** Fachlogik für Newsfeed-Publish/R2-Upload (`news-service.ts`), Schnupperer-Aufnahme, Statuswechsel & atomare Stammdaten-Synchronisation (`member-service.ts`), Profilbilder (`avatar-service.ts`) sowie Audit-Logging (`audit-service.ts`) sauber von den Hono-HTTP-Handlern getrennt.
- **Security P1 & Governance (umgesetzt):**
  - Append-only **Security Audit Log (`audit_logs`)** für Rollenwechsel, Einladungen, Statuswechsel, Stammdaten-/E-Mail-Änderungen, Beitragsbuchungen/-stornos, Jahreswechsel, News-/Kommentar-Moderation und Passwortänderungen inkl. Admin-Ansicht unter `/board/audit`.
  - **Passwort-Ändern** für eingeloggte Nutzer unter `/me` (`POST /api/me/change-password`, optional inkl. Abmeldung anderer Sitzungen).
  - **Supply Chain & Repo-Governance:** GitHub Branch Protection auf `main` aktiv, `.github/dependabot.yml` (npm, GitHub Actions, OpenTofu) mit 10 Tagen Minimum Release Age (`cooldown`) + Auto-Merge-Workflow, SHA-gepinnte GitHub Actions (`persist-credentials: false`, minimale `permissions`) mit Step-gebundenen CI-Secrets (keine direkte Secret-Vererbung in Install-/Build-Steps), `pnpm audit --prod --audit-level=high` in CI, 2FA in Cloudflare & GitHub aktiv; `/datenschutz` auf Version `2026-12-v5` (inkl. Cloudflare R2 EU, Brevo EU + Anonymous Tracking, Cloudflare Sicherheits-Cookies & `sessionStorage`) aktualisiert.

### Phase 2.5 – Staging-Feedback, News-Forum, Profilbilder & Barrierefreiheit (**umgesetzt**)
1. **Kanonische Domain für Einladungslinks & QR-Codes (`feat/p2.5-canonical-urls`):**
   - `APP_URL` in Staging auf `https://staging.chorisma-leipzig.app` umstellen (analog zu Production `https://chorisma-leipzig.app`), damit Einladungen, QR-Check-in-Codes und E-Mail-Links immer auf der kanonischen Domain mit aktivem Session-Cookie landen (kein erneutes Login nach QR-Scan). Optionaler Redirect von `*.pages.dev` auf die kanonische Custom Domain.
2. **Passwort-Anzeigen-Toggle (`feat/p2.5-password-toggle`):**
   - Barrierefreie `PasswordInput`-Komponente mit Ein-/Ausblenden-Toggle an allen Passwortfeldern (`/login`, `/invite`, `/reset-password`, `/me`).
3. **Startseite (Top 5 News) + eigener News-Forumsbereich mit Kommentaren, Suche & Forenregeln (`feat/p2.5-news-forum`):**
   - Startseite `/` zeigt kompakt die neuesten 5 News-Beiträge (ohne Filter) inkl. Kommentarzähler und Link zum News-Bereich.
   - Neuer Bereich `/news` (paginierte Liste, Standard 10 pro Seite, einfache Stichwortsuche, Kommentarzähler) und Detailansicht `/news/[id]` mit vollständigem Beitrag, PDF-Anhängen und Kommentarfunktion (`news_comments` via Drizzle-Migration).
   - Mitglieder können Kommentare schreiben und eigene Kommentare bearbeiten (sowie optional löschen); `board` (Vereinsleitung) & `admin` können Kommentare moderieren (verbergen mit Hinweis-Platzhalter oder endgültig löschen, protokolliert im Audit-Log).
   - Eigene Forenregeln / Nutzungsbedingungen (`/nutzungsbedingungen`, im Footer & am Kommentarformular verlinkt, inkl. kurzer Ergänzung in `/datenschutz`).
4. **Profilbilder mit leichtgewichtiger Image-Pipeline (`feat/p2.5-profile-avatars`):**
   - Mitglieder laden unter `/me` ihr Profilbild hoch (und können es jederzeit löschen).
   - Client-seitiger quadratischer Zuschnitt + Skalierung auf `256×256 px` in WebP/JPEG (entfernt automatisch EXIF-/GPS-Daten, ~15–35 KB) kombiniert mit serverseitiger Magic-Byte- & Größenprüfung (max. 512 KB), Speicherung in Cloudflare R2 (EU) unter `avatars/` und auth-geschützter Auslieferung für Mitglieder (Anzeige im Verzeichnis `/directory`, Profil `/me` und neben News-Kommentaren).
5. **Barrierefreiheit / Screenreader-Audit (`feat/p2.5-a11y`):**
   - Systematische Prüfung & Optimierung aller Ansichten für Screenreader (VoiceOver, NVDA, TalkBack) und Tastaturbedienung: Skip-Link, Landmarks, Überschriften-Hierarchie, `aria-current`, Route-Wechsel-Ansage, `aria-live`-Statusmeldungen, Modal-Fokus-Trap, eindeutige Button- & Tabellen-Labels sowie saubere `alt`-Attribute.

### Production-Launch, Import & Security-Hardening (**umgesetzt**, live unter `https://chorisma-leipzig.app`)
1. **Admin-Stammdaten- & E-Mail-Bearbeitung (`/board/members`):**
   - Atomare Bearbeitung von Vor-/Nachname, Zahlungsweise, Eintrittsdatum (`joinedAt`), Notizen sowie (Admin-exklusiv) E-Mail-Adresse (`updateMemberMasterData`), inkl. Synchronisation von `members` & `user` und automatischem Widerruf aktiver Sessions, offener Passwort-Reset-Tokens und Einladungen bei E-Mail-Wechsel.
2. **Lokales CSV-Mitglieder-Import-CLI (`pnpm db:import-members`):**
   - `apps/api/src/db/import-members.ts` importiert aktive Mitglieder (`--members`) und ausgetretene Mitglieder (`--archived`, `member_number = NULL`) unabhängig oder kombiniert inkl. `--skip-email` (z. B. für bereits gebootstrapten Admin `M-001`), strikter UTF-8-/RFC-4180-/Zod-Prüfung, beidseitigem Duplikat-Schutz und lokalem `0600`-SQL-Output unter `.wrangler/` (keine PII in Git/CI, kein automatischer Einladungsversand).
3. **Cloudflare Edge-Security & App-Härtung (`infra/main.tf` + `apps/web`):**
   - OpenTofu-verwaltete WAF Custom Rules (Block typischer Exploit-Scanner-Pfade + Managed Challenge für Seitenaufrufe außerhalb der europäischen Allowlist ohne `RU`/`BY`, mit Ausnahme von `/api/`, `/_app/` & PWA-Assets), Edge Rate Limit (20 Req / 10 s auf `/api/auth/*` & `/api/invitations/accept`), Bot Fight Mode + AI-Scraper-Block sowie Zone HSTS.
   - Web-App-Härtung: `workersDev: false` (keine öffentlichen `*.workers.dev`-/`*.pages.dev`-Schatten-URLs) plus `403`-Sperre für technische Cloudflare-Subdomains im API-Proxy, `robots.txt` (`Disallow: /`), `/.well-known/security.txt`, HTML `Cache-Control: no-cache` sowie 1× Stale-Chunk-Auto-Reload (`sessionStorage` mit 60s-Cooldown) nach Deploys.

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
- **Feature-Branch- & PR-Workflow mit Copilot-Review:**
  - Neue Features und Änderungen werden generell auf eigenen Feature-Branches entwickelt und per Pull Request gegen `main` geöffnet (Merge erfolgt durch den Maintainer).
  - Nach dem Öffnen eines PRs auf das automatische **GitHub-Copilot-Review** warten und die Kommentare systematisch prüfen.
  - **Pragmatische Triage:** Wir bauen eine Vereins-App für ~100 Mitglieder, keine hochskalierende Enterprise-Plattform. Kritisch abwägen, welche kleinteiligen Edge-Case-Hinweise echten Mehrwert bringen (fixen) und welche übertrieben/irrelevant sind (kurz begründet im PR-Thread kommentieren statt Over-Engineering).
  - **Harte Priorität:** **Security-, Datenschutz- und RBAC-Findings haben immer absoluten Vorrang** und werden ausnahmslos behoben.