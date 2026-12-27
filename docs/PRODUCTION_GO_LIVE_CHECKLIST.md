# Production Go-Live Checkliste – CHORisma Leipzig e.V.

*(Temporäre Checkliste für den Go-Live auf `https://chorisma-leipzig.app` – kann nach Abschluss des Mitglieder-Rollouts wieder gelöscht werden.)*

**Aktueller Stand:** Production ist live, verifiziert und über Cloudflare gehärtet. Als Nächstes stehen der CSV-Mitglieder-Import und die schrittweisen Einladungen an.

---

## 1. Infrastruktur, Domain, E-Mail & Edge-Security (erledigt)

- [x] EU-D1 Production-Datenbank `chorisma-db-prod` angelegt (`2286dbc4-3603-440a-bfce-097b0607ec8f`)
- [x] EU-R2 Bucket `chorisma-attachments-prod` per OpenTofu angelegt (PDF-Anhänge & Profilbilder)
- [x] Cloudflare Pages Projekt `chorisma-web-prod` + Custom Domain `chorisma-leipzig.app` + Proxied CNAME angelegt
- [x] Domain `chorisma-leipzig.app` bei Brevo per OpenTofu-DNS-Records (Brevo-Code, DKIM 1/2, DMARC mit `rua=`) authentifiziert; der von Cloudflare Email Routing verwaltete SPF-Record wurde im Cloudflare-DNS um `include:spf.brevo.com` erweitert
- [x] Brevo Branded Subdomain (`news`, `r.news`, `img.news`) via OpenTofu eingerichtet & Anonymous Email Tracking aktiviert
- [x] Absender `news@chorisma-leipzig.app` in Brevo angelegt; Cloudflare Email Routing aktiv (`news@chorisma-leipzig.app` → `chorisma2000@gmail.com`)
- [x] Cloudflare Edge-Security via OpenTofu (`infra/main.tf`) aktiv: WAF Custom Rules (Scanner-Block + Managed Challenge außerhalb europäischer Allowlist ohne RU/BY), Edge Rate Limit (`/api/auth/*`, `/api/invitations/accept`), Bot Fight Mode + AI-Scraper-Block, Zone HSTS
- [x] App-Härtung live: `robots.txt`, `/.well-known/security.txt`, `*.pages.dev`-API-Block (`403`), HTML `Cache-Control: no-cache` und 1× Stale-Chunk-Auto-Reload

---

## 2. Staging-Abnahme & Phase 2.5 (erledigt)

- [x] Phase 2 auf `https://staging.chorisma-leipzig.app` abgenommen (Newsfeed, Markdown, PDF-Upload/-Download, Rolle `Vereinsleitung`, Passwort-Ändern, Audit-Log)
- [x] Phase 2.5 umgesetzt & abgenommen (kanonische URLs, Passwort-Toggle, News-Forum mit Kommentaren/Moderation/Suche & `/nutzungsbedingungen`, Profilbilder in R2, Screenreader-/a11y-Audit, optimierte Startseiten-Reihenfolge)

---

## 3. GitHub Secrets, Governance & Supply Chain (erledigt)

### GitHub Secrets (`Settings → Environments → production` bzw. Repository Secrets)
- [x] `PROD_D1_DATABASE_ID` = `2286dbc4-3603-440a-bfce-097b0607ec8f`
- [x] `PROD_BETTER_AUTH_SECRET` = eigener 64-Zeichen-Hex-String – **verschieden vom Staging-Secret**
- [x] `EMAIL_API_KEY` = Brevo **`xkeysib-...`** API Key
- [x] In Brevo **„Block Unauthorized IP“** deaktiviert (Cloudflare Workers senden von wechselnden Edge-IPs)

### Governance & Account-Schutz (SOC 2 P1)
- [x] GitHub Branch Protection auf `main` aktiv (Public Repo, CI-Checks erforderlich, keine Force-Pushes)
- [x] Dependabot mit 10 Tagen Minimum Release Age (`cooldown`) + Auto-Merge für unproblematische Updates aktiv
- [x] GitHub Actions auf Commit-SHAs gepinnt (`persist-credentials: false`, minimale `permissions`) und CI-Secrets erst auf Step-Ebene übergeben (keine direkte Secret-Vererbung in `pnpm install`/Build; siehe [ARCHITECTURE.md](ARCHITECTURE.md))
- [x] 2FA im Cloudflare-Account (`chorisma2000@gmail.com`) und im GitHub-Account aktiv
- [ ] Optional (Secret-Hygiene): `EMAIL_API_KEY` und `PROD_BETTER_AUTH_SECRET` aus den GitHub Secrets entfernen (liegen bereits dauerhaft am Prod-Worker; `deploy-production.yml` überspringt leere Secrets) und am `CLOUDFLARE_API_TOKEN` ein 90–180-Tage-Ablaufdatum (TTL) setzen
- [ ] Optional (später): GitHub Environment `production` Required Reviewer (bei mehreren Maintainern) und getrennte Cloudflare API Tokens für `staging` vs. `production`

---

## 4. Production-Deploy & Verifizierung (erledigt)

- [x] `Deploy Production (Cloudflare)` erfolgreich ausgeführt (`https://chorisma-leipzig.app`)
- [x] Health-Check geprüft: `https://chorisma-leipzig.app/api/health` (`env: "production"`, `emailMode: "live"`)
- [x] Öffentliche Pflichtseiten über HTTPS geprüft: `/login`, `/impressum`, `/datenschutz` (Version `2026-12-v5`), `/nutzungsbedingungen`
- [x] Live-Security-Checks bestanden: HSTS, `Cache-Control: no-cache`, `/robots.txt`, `/.well-known/security.txt`, `/wp-login.php` → `403`, `POST chorisma-web-prod.pages.dev/api/*` → `403`

---

## 5. Erster Admin-Account (erledigt)

- [x] Ersten Admin-Account (`M-001`) via `pnpm --filter @chorisma/api db:bootstrap-admin` sicher in `chorisma-db-prod` angelegt (ohne echte Mitgliederdaten in Git/CI)
- [x] Einmal-Einladungslink eingelöst, Datenschutzerklärung bestätigt, Passwort gesetzt und Eintrittsdatum (`joinedAt`) korrigiert

---

## 6. Live-Smoke-Test & E-Mail-Zustellbarkeit (erledigt)

- [x] Login / Logout & Erstbesuchs-Datenschutzhinweis geprüft
- [x] News-Beitrag mit PDF-Anhang (EU-R2) inkl. eingeloggtem Download (`application/pdf`) und `401` im Inkognito-Fenster geprüft
- [x] HTML+Text-Multipart-E-Mail über Brevo (`news@chorisma-leipzig.app`, Branded Subdomain) getestet und per `mail-tester.com` verifiziert (**9 / 10**)
- [x] Audit-Log (`/board/audit`), Admin-Stammdaten-/E-Mail-Bearbeitung (`/board/members`) und Profil-Update (`/me`) getestet; Test-Schnupperer aus Production-DB bereinigt

---

## 7. Nächste Schritte: Mitglieder-Import, Rollout & Aufräumen (offen)

- [ ] Bestehende aktive & ausgetretene Mitglieder lokal per CLI importieren (ohne PII in Git/CI, ohne automatische Einladungsmails):
  ```bash
  # 1. Dry-Run (schreibt noch keine Datei):
  pnpm db:import-members --members /pfad/zur/mitglieder.csv --archived /pfad/zur/ausgetretene.csv --skip-email <eigene-admin-email>

  # 2. SQL-Datei lokal (0600 unter apps/api/.wrangler/import-members.sql) erzeugen:
  pnpm db:import-members --members /pfad/zur/mitglieder.csv --archived /pfad/zur/ausgetretene.csv --skip-email <eigene-admin-email> --write --d1-id 2286dbc4-3603-440a-bfce-097b0607ec8f
  ```
  Dry-Run prüfen, anschließend den vom CLI ausgegebenen `wrangler d1 execute ... && rm -f ...`-Befehl gegen `chorisma-db-prod` ausführen und die temporäre SQL-Datei sofort löschen.
- [ ] Vorstand & Chorleitung unter `/board/members` per 1-Klick-Einladung (Rolle **Vereinsleitung**) einladen – Einladungsmails gehen direkt über Brevo raus
- [ ] Beitragssätze für das aktuelle/kommende Jahr unter `/board/dues` konfigurieren und kommende Donnerstagsproben unter `/board/rehearsals` generieren
- [ ] Nach kurzem Pilotbetrieb mit Vorstand & Chorleitung die restlichen aktiven Mitglieder einladen
- [ ] Diese Datei (`docs/PRODUCTION_GO_LIVE_CHECKLIST.md`) nach abgeschlossenem Rollout entfernen
