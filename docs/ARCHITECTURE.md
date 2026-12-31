# Architektur & Sicherheitsanalyse – CHORisma Leipzig e.V.

Dieses Dokument beschreibt die System- und Infrastruktur-Architektur der **CHORisma Leipzig e.V.** Mitglieder- und Vereins-App, vergleicht sie mit **Domain-Driven Design (DDD)** und bewertet den aktuellen Sicherheitsstand anhand der **SOC 2 Trust Services Criteria**.

*(Stand: Production live unter `https://chorisma-leipzig.app`, Phasen 1, 2 & 2.5 inkl. Migration auf SvelteKit 3 + Hono 5 + Cloudflare Workers Static Assets, Cloudflare Edge-Security, Cloudflare Access auf Staging, Admin-Stammdaten-Sync und lokalem CSV-Import-CLI umgesetzt.)*

---

## 1. System- & Infrastruktur-Architektur

Die Anwendung ist als **API-first Modularer Monolith** in einem `pnpm`-Monorepo aufgebaut (`packages/shared`, `apps/api`, `apps/web`, `infra/`) und läuft vollständig serverless auf **Cloudflare** (EU-Datenlokalisierung).

```mermaid
flowchart TB
    subgraph Clients["Clients (Mobile-First PWA)"]
        Browser["Smartphone / Desktop Browser"]
        MobileFuture["Künftige Native Apps (Phase 5, Bearer Auth)"]
    end

    subgraph Cloudflare["Cloudflare Edge (EU-Datenlokalisierung)"]
        EdgeSec["Cloudflare Edge Security (WAF Custom Rules, Edge Rate Limit, Bot Fight Mode, AI Block, HSTS)"]

        subgraph WebWorker["Cloudflare Worker Static Assets: apps/web (SvelteKit 3, workersDev = false)"]
            UI["Svelte 5 UI, Self-Hosted Fonts, Stale-Chunk-Recovery"]
            Proxy["Same-Origin Proxy /api/* (env.API Service Binding)"]
        end

        subgraph Worker["Cloudflare Worker: apps/api (workers_dev = false)"]
            Hono["Hono 5 Router & RBAC Middleware"]
            Auth["Better Auth (Invite-Only, HttpOnly Cookie + Bearer)"]
            Services["Domain Services (news, member, avatar, audit) & PII-Scrubber"]
        end

        D1[("Cloudflare D1 (SQLite, jurisdiction = eu)")]
        R2Att[("Cloudflare R2 Attachments & Avatars (eu)")]
        Obs["Workers Observability (PII-freie Logs)"]
        EmailRouting["Cloudflare Email Routing (news@ -> chorisma2000@gmail.com)"]
    end

    subgraph External["Externe Dienste (nur Production)"]
        Brevo["Brevo HTTP API EU (EMAIL_MODE = live, Branded Subdomain, Anonymous Tracking)"]
    end

    subgraph CICD["GitHub Actions & IaC"]
        GH["GitHub Workflows (CI, Infra, Deploy Staging/Prod, Seed, Dependabot Auto-Merge)"]
        Tofu["OpenTofu (Cloudflare Provider v5)"]
        R2State[("Cloudflare R2 Remote State (chorisma-tfstate, eu)")]
    end

    Browser -->|"HTTPS (Custom Domain)"| EdgeSec
    EdgeSec -->|"Custom Domain Routing"| UI
    EdgeSec -->|"HTTPS /api/* (HttpOnly Cookie)"| Proxy
    Proxy -->|"Internes Service Binding (API)"| Hono
    MobileFuture -.->|"HTTPS + Bearer Token (Phase 5)"| Hono

    Hono --> Auth
    Hono --> Services
    Auth -->|"Worker Binding (env.DB)"| D1
    Services -->|"Worker Binding (env.DB)"| D1
    Services -->|"Worker Binding (env.ATTACHMENTS)"| R2Att
    Services --> Obs
    Services -->|"HTTPS REST async via waitUntil"| Brevo
    Brevo -.->|"Antworten an Reply-To"| EmailRouting

    GH --> Tofu
    Tofu -->|"S3 Backend + Lockfile"| R2State
    Tofu -->|"Control Plane API"| Cloudflare
    GH -->|"Wrangler (API/D1) & cf deploy (Web)"| Cloudflare
```

### Request- & Authentifizierungsfluss (Same-Origin Service Binding)

Durch das interne Cloudflare **Service Binding** (`import { env } from 'cloudflare:workers'`, `env.API`) kommuniziert der Browser immer Same-Origin (`/api/*`) über die kanonische Custom Domain (`chorisma-leipzig.app` bzw. `staging.chorisma-leipzig.app`) mit der Web-App – `HttpOnly`, `SameSite=Lax`, `Secure`-Cookies funktionieren dadurch zuverlässig auch auf iOS Safari. Sowohl Frontend (`chorisma-web-*`) als auch Backend (`chorisma-api-*`) laufen als Cloudflare Workers mit `workersDev: false` (keine öffentlichen `*.workers.dev`- oder `*.pages.dev`-Schatten-Domains); zusätzlich blockiert der API-Proxy (`apps/web/src/routes/api/[...path]/+server.ts`) technische `*.pages.dev`-/`*.workers.dev`-Hosts direkt mit `403`.

```mermaid
sequenceDiagram
    actor Mitglied as Mitglied (Browser / PWA)
    participant Edge as Cloudflare Edge (WAF / Rate Limit)
    participant Web as Web-Worker (apps/web)
    participant API as Hono Worker (apps/api)
    participant Auth as Better Auth & RBAC
    participant DB as Cloudflare D1 (EU)

    Mitglied->>Edge: POST /api/auth/sign-in/email
    Edge->>Web: Rate Limit OK (max 20 req / 10s)
    Web->>API: Host-Check (kein pages.dev/workers.dev) -> Service Binding env.API.fetch()
    API->>Auth: D1 Rate Limit + scrypt-Hash gegen account.password prüfen
    Auth->>DB: SELECT user, account, members.status
    DB-->>Auth: Aktiv & nicht gesperrt (status != left)
    Auth->>DB: INSERT session
    Auth-->>API: Set-Cookie (HttpOnly, SameSite=Lax, Secure) + set-auth-token
    API-->>Web: HTTP 200
    Web-->>Mitglied: HTTP 200 + Session-Cookie

    Mitglied->>Edge: GET /api/directory (mit Cookie)
    Edge->>Web: Weiterleitung (API-Pfade von Managed Challenge ausgenommen)
    Web->>API: Service Binding env.API.fetch()
    API->>Auth: requireAuth + requirePermission("directory:read")
    Auth->>DB: Session + Ban/Left-Prüfung
    API->>DB: SELECT id, firstName, lastName, nameTag, voiceGroup, avatarR2Key, avatarUpdatedAt
    DB-->>API: Rohzeilen (inkl. internem R2-Key für URL-Bildung)
    API-->>Mitglied: JSON (6 öffentliche Felder inkl. avatarUrl, ohne R2-Keys/PII/Finanzen)
```

---

## 2. Vergleich mit Domain-Driven Design (DDD)

### Bounded Contexts im Projekt

Fachlich gliedert sich die Vereinsdomäne von **CHORisma Leipzig e.V.** in sechs Bounded Contexts, die als **Modularer Monolith** (ein API-Worker, getrennte Route-Module, dedizierte Domain Services unter `apps/api/src/services/`, geteilte Verträge in `packages/shared`) umgesetzt sind:

```mermaid
flowchart LR
    Shared["packages/shared (Ubiquitous Language: Zod Schemas, Labels, Permissions, Legal, Formatierer)"]

    subgraph Core["Kern-Kontexte (apps/api)"]
        IAM["Identity & Access (Better Auth, Invitations, RBAC, Ban/Left-Sperre, E-Mail-Sync)"]
        Members["Membership & Trials (Stammdaten, Avatare, Status-Historie, Schnupperer, Promote, CSV-Import-CLI)"]
        Rehearsals["Rehearsal & Attendance (Donnerstagsproben, RSVP, QR-Check-in, Fehlzeiten-Radar)"]
        Dues["Finance & Dues (Tarife, Cent-Beträge, Raten, Stichtage, Jahreswechsel)"]
        Community["Community (Newsfeed, PDF-Anhänge, Kommentare & Moderation, Geburtstage; künftig Lager & Karten)"]
        Compliance["Compliance & Telemetry (Audit-Log, Datenschutz v5, Forenregeln, PII-Scrubber, 30-Tage-Fehlerlogs)"]
    end

    Shared --> IAM
    Shared --> Members
    Shared --> Rehearsals
    Shared --> Dues
    Shared --> Community
    Shared --> Compliance

    Members -.->|"Promote legt Beitragsjahr & Invite an"| Dues
    Members -.->|"Promote / E-Mail-Wechsel / Austritt steuern Account & Sessions"| IAM
    Rehearsals -.->|"Zählt 1.-4. Probe für Schnupperer"| Members
    Community -.->|"Publish / Moderation protokolliert Events"| Compliance
```

### Ehrliche Einordnung: Was entspricht DDD, was ist bewusst pragmatisch?

| DDD-Konzept | Aktueller Stand im Repo | Bewertung & Einordnung |
|---|---|---|
| **Ubiquitous Language** | Sehr gut: Domänenbegriffe wie `trial`, `promote`, `rehearsal`, `rsvpStatus`, `duesAssessments`, `duesPayments`, `birthdayGifts`, `newsPosts`, `newsComments` ziehen sich konsistent durch DB, Shared-Schemas, API und UI (`labels.ts` übersetzt zentral ins Deutsche). | **Stark.** Bewusste Ausnahme: URL `/directory` vs. UI-Name „Mitglieder“ für stabile API-Pfade. |
| **Bounded Contexts (Strategisches DDD)** | Klare fachliche Aufteilung auf Modul-Ebene (`routes/board-*.ts`, `routes/news.ts`, `routes/directory.ts`, `routes/telemetry.ts`) mit gemeinsamer EU-SQLite-DB (`members` als zentraler Anker). | **Optimal für ~100 Mitglieder.** Ein Modularer Monolith vermeidet verteilte Komplexität und hält klare fachliche Grenzen. |
| **Aggregates & Invarianten** | Mehrschrittige fachliche Übergänge (`invitations/accept`, `trials/:id/promote`, `members/:id/status`, `updateMemberMasterData` inkl. Admin-E-Mail-Wechsel & Session-/Token-/Invite-Widerruf) laufen atomar über `runAtomicBatch` (`apps/api/src/db/atomic.ts` → natives D1 `db.batch(...)`). | **Umgesetzt.** Invarianten wie `M-XXX`, QR-Zeitfenster, `ALLOW_SEED`-Guard und minimale `/api/directory`-Projektion werden durchgängig serverseitig erzwungen. |
| **Domain Services vs. Application Layer** | Zentrale Orchestrierung ist in `apps/api/src/services/` gekapselt (`news-service.ts`, `member-service.ts`, `avatar-service.ts`, `audit-service.ts`), reine Berechnungen liegen in `packages/shared/`. | **Sauber entkoppelt.** HTTP-Handler bleiben dünn und delegieren Fachlogik sowie Audit-Logging an Services. |
| **Value Objects & Entities** | Anämisches Datenmodell (Drizzle-Rows + Zod-Validierung an allen Grenzen), Geldbeträge als Integer in Cent, Kalendertage als `YYYY-MM-DD`. | **Pragmatisch & idiomatisch für TypeScript/SQLite.** Vermeidet OOP-Over-Engineering. |
| **Domain Events & Asynchronität** | Newsfeed-E-Mail-Versand läuft asynchron über `executionCtx.waitUntil` (Brevo HTTP-API, Einzelversand ohne BCC); privilegierte Aktionen schreiben synchron in das append-only `audit_logs`. | **Passend für ~100 Mitglieder.** Keine zusätzliche Queue-Infrastruktur nötig. |

---

## 3. Sicherheits-Check gegen SOC 2 (Trust Services Criteria)

*(Ziel: Keine formale Zertifizierung, sondern Best-Practice-Härtung nach den fünf SOC-2-Säulen **Security, Availability, Processing Integrity, Confidentiality, Privacy**.)*

### Was bereits stark umgesetzt ist

- **Security (CC6 / CC7 / CC8):**
  - **Edge- & Perimeter-Härtung (OpenTofu in `infra/main.tf`):** WAF Custom Rules blocken typische Exploit-Scanner-Pfade (`/wp-*`, `.php`, `/.env`, `/.git`, `/xmlrpc`, `/phpmyadmin`, `/cgi-bin`, `/actuator`) direkt am Edge und stellen Seitenaufrufen außerhalb der europäischen Allowlist (bewusst ohne `RU`/`BY`, mit Ausnahme von `/api/`, `/_app/` und PWA-Assets) eine Managed Challenge. Ergänzt durch Edge Rate Limiting (max. 20 Req / 10 s je IP auf `/api/auth/*` & `/api/invitations/accept`), Bot Fight Mode + AI-Scraper-Block, Zone HSTS, `workersDev: false` auf allen Workers sowie `403`-Sperre für direkte `/api/*`-Aufrufe über `*.pages.dev`/`*.workers.dev`.
  - **Zero-Trust / Capability-Isolation:** Cloudflare D1 hat keinen öffentlichen TCP-Port; nur der jeweilige API-Worker hat `env.DB` und `env.ATTACHMENTS` (`apps/web` hat keinen DB-/R2-Zugriff). `workers_dev = false` schottet den API-Worker ab.
  - **Invite-Only Authentifizierung:** Öffentliche Registrierung ist doppelt gesperrt (`disableSignUp: true` + `403`-Route). Passwörter sind mit `scrypt` gehasht; Einmal-Einladungs-Tokens liegen ausschließlich SHA-256-gehasht in der DB. Passwort-Änderung unter `/me` unterstützt optionalen Widerruf anderer Sitzungen.
  - **Serverseitige RBAC & sofortige Sperre:** Jede geschützte Route prüft Session, Rolle/Permission (`member`, `board`, `admin`), `banned` und `member.status !== 'left'`. Bei Austritt oder Admin-E-Mail-Änderung werden aktive Sessions (und bei E-Mail-Wechsel auch offene Reset-Tokens & Einladungen) atomar widerrufen.
  - **SQL-Injection-, XSS- & Redirect-Schutz:** Durchgehend Drizzle Prepared Statements, Zod-Validierung, escape-first Markdown-Rendering (Web & E-Mail), Magic-Byte-Prüfung für PDFs (`%PDF-`) und Avatare (`WebP`/`JPEG`/`PNG`), Open-Redirect-Schutz auf `/login?redirect=...`, `robots.txt` und `/.well-known/security.txt`.
  - **Reproduzierbares Change Management & Supply Chain (CC8):** Git-basiertes IaC (`infra/` mit OpenTofu, EU-R2-Remote-State + Lockfile, `-lockfile=readonly`), Branch Protection auf `main`, Dependabot mit 10 Tagen Minimum Release Age (`cooldown`) + Auto-Merge (mit Ausschluss für `.github/workflows/` & `infra/`), **SHA-gepinnte GitHub Actions** (`persist-credentials: false`, minimale `permissions: contents: read`), **Step-gebundene CI-Secrets** (keine direkte Secret-Vererbung in `pnpm install`, Tests oder Builds; vollständige Isolation gegen manipulierte Build-Artefakte im gemeinsamen Workspace würde getrennte Build-/Deploy-Jobs erfordern), `pnpm-lock.yaml` (`--frozen-lockfile`), `pnpm audit --prod --audit-level=high` und 57 automatisierte Vitest-Tests (RBAC, Directory-Datenschutz, QR-Fenster, PII-Scrubbing, Admin-Edit, CSV-Import).
- **Confidentiality & Privacy (C1 / P1–P8):**
  - **Strikte Umgebungstrennung:** Keine echten Mitgliederdaten in `local`/`staging` oder Git/CI; `seed.ts` bricht bei `APP_ENV === "production"` oder `ALLOW_SEED !== "true"` hart ab; `EMAIL_MODE !== "live"` blockiert externe Mails; lokaler CSV-Import (`pnpm db:import-members`) erzeugt `0600`-SQL-Dateien ausschließlich lokal unter `.wrangler/`.
  - **Datenminimierung & Auth-geschützte Medien:** `GET /api/directory` liefert strikt nur 6 öffentliche Felder (`id`, `firstName`, `lastName`, `nameTag`, `voiceGroup`, `avatarUrl` – interne R2-Keys werden vor der JSON-Antwort herausgefiltert); PDF-Anhänge (`Cache-Control: private, max-age=300`) und Profilbilder (`Cache-Control: private, no-store`) in R2 werden ausschließlich authentifiziert über die API ausgeliefert; clientseitige Avatar-Skalierung (`256×256 px`) entfernt automatisch EXIF-/GPS-Daten.
  - **EU-Datenlokalisierung, TDDDG & DSGVO:** D1 & R2 mit `jurisdiction = "eu"`, Brevo (EU) mit Branded Subdomain & Anonymous Email Tracking, lokal self-gehostete Fonts, ausschließlich technisch notwendige Cookies (`HttpOnly`-Session-Cookie sowie Cloudflare `__cf_bm` / `cf_clearance` nach § 25 Abs. 2 Nr. 2 TDDDG) + `localStorage`/`sessionStorage`, `/impressum`, `/datenschutz` (Version `2026-12-v5`), `/nutzungsbedingungen`, versionierte Erstbesuchs-Kenntnisnahme inkl. DB-Zeitstempel und PII-bereinigte 30-Tage-Fehlerlogs.
- **Availability (A1):**
  - Cloudflare Global Edge, automatische D1 Time Travel Snapshots (30 Tage Point-in-Time-Recovery), HTML `Cache-Control: no-cache` und 1× Stale-Chunk-Auto-Reload nach Deploys.

---

### Umsetzungsstand der SOC 2 Gap-Analyse

#### P0 – Basis-Härtung (**vollständig umgesetzt**)
1. **HTTP Security Headers auf Web-Worker & API (CC6.6) – ✅ umgesetzt:** `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
2. **D1-Rate-Limiting auf öffentlichen Endpunkten (CC6.1 / A1.2) – ✅ umgesetzt:** `rate_limit_buckets` mit SHA-256-gehashten IP-Keys + globale Stunden-Obergrenze für `app_error_logs`.
3. **Atomare D1-Transaktionen (`runAtomicBatch` / `db.batch`) (PI1.4) – ✅ umgesetzt:** Für `invitations/accept`, `trials/:id/promote`, `members/:id/status` und `updateMemberMasterData`.
4. **Umgebungsgebundene CORS/Auth-Origins – ✅ umgesetzt:** `localhost` / `127.0.0.1` ausschließlich bei `APP_ENV === "local"`.

#### P1 – Production Go-Live & Edge-Härtung (**umgesetzt**)
5. **Security Audit Log (`audit_logs`) (CC7.2 / CC6.2) – ✅ umgesetzt:** Append-only Protokollierung privilegierter Aktionen unter `/board/audit`.
6. **Passwort-Ändern & Supply-Chain-Härtung (CC6.1 / CC8.1) – ✅ umgesetzt:** `/me` Passwortwechsel, Dependabot mit 10 Tagen Release-Age-Cooldown & Auto-Merge, `pnpm audit --prod --audit-level=high` in CI.
7. **Cloudflare Edge Security & App-Härtung (CC6.6 / A1.2) – ✅ umgesetzt:** WAF Custom Rules, Edge Rate Limit, Bot Fight Mode + AI-Scraper-Block, Zone HSTS, `workersDev: false`, `*.pages.dev`/`*.workers.dev`-API-Block (`403`), `robots.txt`, `/.well-known/security.txt`.
8. **CI/CD-, Staging- & Account-Governance (CC6.2 / CC6.3 / CC8.1) – ✅ Kernmaßnahmen umgesetzt:** GitHub Branch Protection auf `main`, 2FA in Cloudflare & GitHub, **Cloudflare Access (Zero Trust One-Time PIN)** vor `staging.chorisma-leipzig.app` sowie erzwungenes separates `STAGING_SEED_PASSWORD` (ohne statisches Dev-Invite-Token) im Seed-Export.

#### P2 – Optionale betriebliche Reife (Backlog)
9. **Erweiterte Governance (bei Team-Wachstum):** GitHub Environment Protection (`production` mit Required Reviewer), getrennte Cloudflare API Tokens für Staging vs. Production, optional TOTP-2FA für `board`/`admin`.
10. **Restore-Übung (A1.3):** Einmaliger dokumentierter Restore-Test mit Cloudflare **D1 Time Travel** auf Staging.

---

### Secret-Hygiene & Rotations-Konzept (CI/CD & Runtime)

Da Cloudflare-API-Tokens, R2-State-Keys und der Brevo-API-Key statische Secrets sind, greifen zwei Verteidigungsebenen zusammen:

1. **Minimale CI-Exposition:**
   - `ci.yml` läuft vollständig ohne Secrets; `deploy-*.yml`, `seed-staging.yml`, `destroy-staging.yml` und `infra.yml` übergeben Secrets erst auf Step-Ebene direkt an `wrangler` bzw. `tofu` (keine direkte Vererbung an `pnpm install`, Tests oder Builds; Hinweis: im gemeinsamen Runner-Workspace ist das eine Reduktion der direkten Exposition, keine harte Prozess-/Dateisystem-Isolation – dafür wären getrennte Build-/Deploy-Runner mit unabhängiger Deploy-Toolchain nötig).
   - Runtime-Secrets des Production-Workers (Worker-Namen: `EMAIL_API_KEY` und `BETTER_AUTH_SECRET`, in GitHub unter `EMAIL_API_KEY` bzw. `PROD_BETTER_AUTH_SECRET`) müssen nach dem erstmaligen Setzen nicht dauerhaft als GitHub Secrets vorgehalten werden: Sind sie in GitHub entfernt/leer, überspringt `deploy-production.yml` den jeweiligen `wrangler secret put`-Step, ohne bestehende Cloudflare Worker-Secrets anzutasten. Pflege/Rotation erfolgt dann direkt im Cloudflare-Dashboard (Worker `chorisma-api-prod` → *Settings → Variables and Secrets*) oder lokal per `npx wrangler secret put EMAIL_API_KEY --name chorisma-api-prod` bzw. `npx wrangler secret put BETTER_AUTH_SECRET --name chorisma-api-prod`.
2. **Empfohlener Rotations-Rhythmus (ohne Downtime):**
   - **`CLOUDFLARE_API_TOKEN`:** alle **3–6 Monate** (idealerweise direkt in Cloudflare ein Ablaufdatum/TTL von 90–180 Tagen setzen) → neuen Token mit identischen Minimalrechten anlegen, in GitHub Secrets aktualisieren, `infra.yml` (`plan`) testen, alten Token löschen.
   - **`R2_STATE_ACCESS_KEY_ID` / `R2_STATE_SECRET_ACCESS_KEY`:** alle **6 Monate** (streng auf den Bucket `chorisma-tfstate` begrenzt) → neuen Token erzeugen, GitHub Secrets aktualisieren, `infra.yml` (`plan`) testen, alten Token löschen.
   - **`EMAIL_API_KEY` (Brevo):** alle **6 Monate** → neuen Key in Brevo erzeugen, am Prod-Worker setzen (Cloudflare-Dashboard oder `npx wrangler secret put EMAIL_API_KEY --name chorisma-api-prod`), ggf. noch vorhandenes GitHub Secret `EMAIL_API_KEY` entfernen oder mitaktualisieren (sonst überschreibt der nächste Production-Deploy den Worker-Key wieder mit dem alten Wert!), kurze Testmail prüfen, alten Key in Brevo löschen.
   - **`BETTER_AUTH_SECRET` (GitHub-Name: `PROD_BETTER_AUTH_SECRET`):** nur bei konkretem Verdacht → am Prod-Worker neu setzen (Cloudflare-Dashboard oder `npx wrangler secret put BETTER_AUTH_SECRET --name chorisma-api-prod`), ggf. GitHub Secret `PROD_BETTER_AUTH_SECRET` entfernen/aktualisieren **und zusätzlich** in der Cloudflare D1-Konsole von `chorisma-db-prod` (bzw. per temporärer Wrangler-Konfiguration mit der echten Production-D1-ID) `DELETE FROM session;` ausführen, da Better Auth mit aktivem `bearer()`-Plugin sonst noch gültige rohe D1-Session-Tokens weiterhin akzeptieren würde.
3. **Notfall-Check bei Supply-Chain-Verdacht:** Betroffene Tokens sofort widerrufen/rollen (bei Auth-Verdacht inkl. `DELETE FROM session;` in D1) sowie **Cloudflare Audit Log** (`Manage Account → Audit Log`) und **Brevo Transactional Logs** auf unerwartete Aktivitäten prüfen.
