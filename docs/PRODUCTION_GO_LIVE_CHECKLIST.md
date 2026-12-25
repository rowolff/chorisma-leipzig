# Production Go-Live Checkliste – CHORisma Leipzig e.V.

*(Temporäre Checkliste für den ersten Production-Deploy auf `https://chorisma-leipzig.app` – kann nach erfolgreichem Go-Live wieder gelöscht werden.)*

---

## 1. Infrastruktur, Domain & E-Mail (bereits erledigt)

- [x] EU-D1 Production-Datenbank `chorisma-db-prod` angelegt (`2286dbc4-3603-440a-bfce-097b0607ec8f`)
- [x] EU-R2 Bucket `chorisma-attachments-prod` per OpenTofu angelegt
- [x] Cloudflare Pages Projekt `chorisma-web-prod` + Custom Domain `chorisma-leipzig.app` + Proxied CNAME angelegt
- [x] Domain `chorisma-leipzig.app` bei Brevo per OpenTofu-DNS-Records (Brevo-Code, DKIM 1/2, DMARC mit `rua=`) authentifiziert
- [x] Absender `news@chorisma-leipzig.app` in Brevo angelegt
- [x] Cloudflare Email Routing aktiviert (`news@chorisma-leipzig.app` → `chorisma2000@gmail.com`)

---

## 2. Staging-Abnahme & Feedback vor Production

- [ ] Phase 2 auf `https://staging.chorisma-leipzig.app` testen (Newsfeed, Markdown, PDF-Upload/-Download, Rolle `Vereinsleitung`, Passwort-Ändern, Audit-Log)
- [ ] Ggf. kleines Feedback aus Staging-Tests einarbeiten und auf `main` prüfen

---

## 3. GitHub Secrets, Governance & Account-Sicherheit

### GitHub Secrets (`Settings → Environments → production` bzw. Repository Secrets)
- [ ] `PROD_D1_DATABASE_ID` = `2286dbc4-3603-440a-bfce-097b0607ec8f`
- [ ] `PROD_BETTER_AUTH_SECRET` = frisch erzeugter, eigener 64-Zeichen-Hex-String (`openssl rand -hex 32`) – **verschieden vom Staging-Secret**
- [ ] `EMAIL_API_KEY` = Brevo **`xkeysib-...`** API Key (Tab **API Keys**, nicht SMTP Key!)
- [ ] In Brevo sicherstellen: **„Block Unauthorized IP“** ist **deaktiviert** (Cloudflare Workers senden von wechselnden Edge-IPs)

### Governance & Account-Schutz (SOC 2 P1)
- [ ] GitHub Environment `production`: **Required reviewers** aktivieren
- [ ] GitHub Branch Protection auf `main`: CI-Status-Check erforderlich, keine Force-Pushes
- [ ] 2FA im Cloudflare-Account (`chorisma2000@gmail.com`) und im GitHub-Account aktiv
- [ ] Optional: getrennte Cloudflare API Tokens für `staging` vs. `production` als Environment-Secrets

---

## 4. Erster Production-Deploy

- [ ] In GitHub unter **Actions → `Deploy Production (Cloudflare)` → Run workflow** ausführen (Bestätigung: `deploy-prod`)
- [ ] Health-Check im Browser prüfen: `https://chorisma-leipzig.app/api/health`
  - Erwartet: `{"ok":true,"service":"chorisma-api","env":"production","emailMode":"live"}`
- [ ] Öffentliche Pflichtseiten über HTTPS prüfen:
  - `https://chorisma-leipzig.app/login`
  - `https://chorisma-leipzig.app/impressum`
  - `https://chorisma-leipzig.app/datenschutz` (Version `2026-12-v3`)

---

## 5. Erster Admin-Account (sicherer 1-Account-Bootstrap)

Keine echten Mitgliederdaten in Git oder CI – stattdessen lokales Einmal-Skript ausführen:

```bash
pnpm --filter @chorisma/api db:bootstrap-admin
```

1. [ ] Vorname, Nachname, eigene E-Mail-Adresse, Stimmgruppe und `M-001` eingeben.
2. [ ] Den ausgegebenen `wrangler d1 execute ... && rm -f ...`-Befehl ausführen (legt genau 1 Mitglied + 48h-Einmal-Admin-Einladung in `chorisma-db-prod` an und löscht die temporäre SQL-Datei sofort wieder).
3. [ ] Den persönlichen Einmal-Link `https://chorisma-leipzig.app/invite?token=...` im Browser öffnen, Datenschutzerklärung bestätigen und dein echtes Passwort setzen.

---

## 6. Live-Smoke-Test in Production (zunächst nur mit deinem Admin-Account)

- [ ] Login / Logout & Erstbesuchs-Datenschutzhinweis prüfen
- [ ] Unter `/board/news` einen Test-Beitrag mit PDF-Anhang veröffentlichen:
  - [ ] PDF-Upload in EU-R2 (`chorisma-attachments-prod`) klappt
  - [ ] PDF-Download im eingeloggten Browser liefert `application/pdf`
  - [ ] PDF-URL im Inkognito-Fenster (ausgeloggt) liefert `401`
  - [ ] E-Mail-Versand an dich selbst kommt über **Brevo** von `CHORisma Leipzig e.V. <news@chorisma-leipzig.app>` an (Antworten geht an `chorisma2000@gmail.com`)
  - [ ] Test-Beitrag danach wieder löschen
- [ ] Unter `/board/audit` prüfen, ob `system.admin_bootstrap`, `news.published` und `news.deleted` sauber protokolliert wurden
- [ ] Unter `/me` Passwort-Ändern oder Profil-Update testen

---

## 7. Schrittweiser Rollout & Aufräumen

- [ ] Erst Vorstand & Chorleitung unter `/board/members` anlegen und per 1-Klick-Einladung (Rolle **Vereinsleitung**) einladen – sie erhalten ihre Einladungsmail direkt über Brevo
- [ ] Beitragssätze für das aktuelle Jahr unter `/board/dues` konfigurieren und kommende Donnerstagsproben unter `/board/rehearsals` generieren
- [ ] Nach erfolgreichem Pilotbetrieb restliche Chormitglieder anlegen/importieren und einladen
- [ ] Diese Datei (`docs/PRODUCTION_GO_LIVE_CHECKLIST.md`) wieder entfernen
