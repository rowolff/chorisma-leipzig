# Architektur & Sicherheitsanalyse – CHORisma Leipzig e.V.

Dieses Dokument beschreibt die System- und Infrastruktur-Architektur der **CHORisma Leipzig e.V.** Mitglieder- und Vereins-App, vergleicht sie mit **Domain-Driven Design (DDD)** und bewertet den aktuellen Sicherheitsstand anhand der **SOC 2 Trust Services Criteria**.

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
        subgraph Pages["Cloudflare Pages: apps/web (SvelteKit 5)"]
            UI["Svelte 5 UI & Self-Hosted Fonts"]
            Proxy["Same-Origin Proxy /api/* (+server.ts)"]
        end

        subgraph Worker["Cloudflare Worker: apps/api (workers_dev = false)"]
            Hono["Hono Router & RBAC Middleware"]
            Auth["Better Auth (Invite-Only, HttpOnly Cookie + Bearer)"]
            Domain["Fach-Routen & PII-Scrubber"]
        end

        D1[("Cloudflare D1 (SQLite, jurisdiction = eu)")]
        R2Att[("Cloudflare R2 Attachments (Phase 2, eu)")]
        Obs["Workers Observability (PII-freie Logs)"]
    end

    subgraph External["Externe Dienste (nur Production)"]
        Brevo["Brevo HTTP API (Phase 2 / EMAIL_MODE = live)"]
    end

    subgraph CICD["GitHub Actions & IaC"]
        GH["GitHub Workflows (CI, Infra, Deploy, Seed, Destroy)"]
        Tofu["OpenTofu (Cloudflare Provider v5)"]
        R2State[("Cloudflare R2 Remote State (chorisma-tfstate, eu)")]
    end

    Browser -->|"HTTPS (Same-Origin)"| UI
    Browser -->|"HTTPS /api/* (HttpOnly Cookie)"| Proxy
    Proxy -->|"Internes Service Binding (API)"| Hono
    MobileFuture -.->|"HTTPS + Bearer Token (Phase 5)"| Hono

    Hono --> Auth
    Hono --> Domain
    Auth -->|"Worker Binding (env.DB)"| D1
    Domain -->|"Worker Binding (env.DB)"| D1
    Domain -.->|"Worker Binding (Phase 2)"| R2Att
    Domain --> Obs
    Domain -.->|"HTTPS REST (nur EMAIL_MODE = live)"| Brevo

    GH --> Tofu
    Tofu -->|"S3 Backend + Lockfile"| R2State
    Tofu -->|"Control Plane API"| Cloudflare
    GH -->|"Wrangler D1 Migrate & Deploy"| Cloudflare
```

### Request- & Authentifizierungsfluss (Same-Origin Service Binding)

Durch das interne Cloudflare **Service Binding** kommuniziert der Browser immer Same-Origin (`/api/*`) mit der Web-App – `HttpOnly`, `SameSite=Lax`, `Secure`-Cookies funktionieren dadurch zuverlässig auch auf iOS Safari und `*.pages.dev`, während `apps/api` (`workers_dev = false`) keine eigene öffentliche URL exponiert.

```mermaid
sequenceDiagram
    actor Mitglied as Mitglied (Browser / PWA)
    participant Web as Cloudflare Pages (apps/web)
    participant API as Hono Worker (apps/api)
    participant Auth as Better Auth & RBAC
    participant DB as Cloudflare D1 (EU)

    Mitglied->>Web: POST /api/auth/sign-in/email
    Web->>API: Service Binding env.API.fetch()
    API->>Auth: scrypt-Hash gegen account.password prüfen
    Auth->>DB: SELECT user, account, members.status
    DB-->>Auth: Aktiv & nicht gesperrt (status != left)
    Auth->>DB: INSERT session
    Auth-->>API: Set-Cookie (HttpOnly, SameSite=Lax, Secure) + set-auth-token
    API-->>Web: HTTP 200
    Web-->>Mitglied: HTTP 200 + Session-Cookie

    Mitglied->>Web: GET /api/directory (mit Cookie)
    Web->>API: Service Binding env.API.fetch()
    API->>Auth: requireAuth + requirePermission("directory:read")
    Auth->>DB: Session + Ban/Left-Prüfung
    API->>DB: SELECT id, firstName, lastName, nameTag, voiceGroup
    DB-->>API: Minimale Datenschutz-Projektion (5 Felder)
    API-->>Mitglied: JSON (ohne PII / Finanzen)
```

---

## 2. Vergleich mit Domain-Driven Design (DDD)

### Bounded Contexts im Projekt

Fachlich lässt sich die Vereinsdomäne von **CHORisma Leipzig e.V.** klar in sechs Bounded Contexts gliedern, die aktuell als **Modularer Monolith** (ein API-Worker, getrennte Route-Module, geteilte Verträge in `packages/shared`) umgesetzt sind:

```mermaid
flowchart LR
    Shared["packages/shared (Ubiquitous Language: Zod Schemas, Labels, Permissions, Formatierer)"]

    subgraph Core["Kern-Kontexte (apps/api)"]
        IAM["Identity & Access (Better Auth, Invitations, RBAC, Ban/Left-Sperre)"]
        Members["Membership & Trials (Stammdaten, Status-Historie, Schnupperer, Promote)"]
        Rehearsals["Rehearsal & Attendance (Donnerstagsproben, RSVP, QR-Check-in, Fehlzeiten-Radar)"]
        Dues["Finance & Dues (Tarife, Cent-Beträge, Raten, Stichtage, Jahreswechsel)"]
        Community["Community (Geburtstage; künftig Newsfeed, Probenlager, Konzertkarten)"]
        Compliance["Compliance & Telemetry (Datenschutz-Version, PII-Scrubber, 30-Tage-Fehlerlogs)"]
    end

    Shared --> IAM
    Shared --> Members
    Shared --> Rehearsals
    Shared --> Dues
    Shared --> Community
    Shared --> Compliance

    Members -.->|"Promote legt Beitragsjahr & Invite an"| Dues
    Members -.->|"Promote erstellt Einladung"| IAM
    Members -.->|"Austritt (left) sperrt Account & Sessions"| IAM
    Rehearsals -.->|"Zählt 1.-4. Probe für Schnupperer"| Members
```

### Ehrliche Einordnung: Was entspricht DDD, was ist bewusst pragmatisch?

| DDD-Konzept | Aktueller Stand im Repo | Bewertung & Empfehlung |
|---|---|---|
| **Ubiquitous Language** | Sehr gut: Domänenbegriffe wie `trial`, `promote`, `rehearsal`, `rsvpStatus`, `duesAssessments`, `duesPayments`, `birthdayGifts` ziehen sich konsistent durch DB, Shared-Schemas, API und UI (`labels.ts` übersetzt zentral ins Deutsche). | **Stark.** Einzige kleine Abweichung: URL `/directory` vs. UI-Name „Mitglieder“ (bewusst beibehalten für stabile API-Pfade). |
| **Bounded Contexts (Strategisches DDD)** | Klare fachliche Aufteilung auf Modul-Ebene (`routes/board-trials.ts`, `board-rehearsals.ts`, `board-dues.ts`, `board-absences.ts`, `board-birthdays.ts`, `telemetry.ts`), jedoch gemeinsame SQLite-DB & geteilte Tabellen (`members` als zentraler Anker). | **Optimal für ~100 Mitglieder.** Ein Modularer Monolith vermeidet die Komplexität verteilter Microservices und hält klare fachliche Grenzen. |
| **Aggregates & Invarianten** | Fachliche Invarianten werden serverseitig erzwungen (z. B. `member_number` `M-XXX`, QR-Zeitfenster, 5-Felder-Projektion in `/api/directory`, `ALLOW_SEED`-Guard, sofortige Sperre bei `left`). | **Verbesserungspotenzial:** Mehrschrittige Übergänge (`promote`, `status = 'left'`, `invitations/accept`) laufen aktuell als einzelne sequenzielle D1-Queries statt atomar über `db.batch(...)`. |
| **Domain Services vs. Application Layer** | Reine Fachlogik liegt teils sauber entkoppelt (`packages/shared/src/dues.ts`, `permissions.ts`, `lib/member-helpers.ts`, `lib/pii-scrub.ts`), ein Teil der Orchestrierung steckt aber direkt in Hono-Route-Handlern. | **Für Phase 1 völlig okay**, ab Phase 2–4 lohnt eine dünne Service-Schicht (`apps/api/src/services/`), um Orchestrierung (z. B. `promoteTrial`, `publishNewsPost`) unabhängig von HTTP-Handlern wiederzuverwenden und atomar zu kapseln. |
| **Value Objects & Entities** | Anämisches Datenmodell (Drizzle-Row-Objekte + Zod-Validierung an den Grenzen), Geld konsequent als Integer in Cent, Kalendertage als `YYYY-MM-DD`. | **Pragmatisch & idiomatisch für TypeScript/SQLite.** Klassische OOP-Entity-Klassen wären hier Over-Engineering; höchstens kleine Branded Types (`Cents`, `IsoDate`) könnten Tippfehler noch weiter reduzieren. |
| **Domain Events** | Implizit synchron (z. B. `status = 'left'` sperrt `user` direkt im selben Handler). | **Passend für Phase 1.** Ab Phase 2 (asynchroner Newsfeed-E-Mail-Versand an ~100 Mitglieder via Brevo) bietet sich ein expliziter asynchroner Mechanismus (z. B. `ctx.waitUntil` / Cloudflare Queues / Outbox-Tabelle) an. |

---

## 3. Sicherheits-Check gegen SOC 2 (Trust Services Criteria)

*(Ziel: Keine formale Zertifizierung, sondern Best-Practice-Härtung nach den fünf SOC-2-Säulen **Security, Availability, Processing Integrity, Confidentiality, Privacy**.)*

### Was wir bereits stark umgesetzt haben

- **Security (CC6 / CC7 / CC8):**
  - **Zero-Trust / Capability-Isolation:** Cloudflare D1 hat keinen öffentlichen TCP-Port; nur der jeweilige API-Worker hat das `env.DB`-Binding (`apps/web` hat keinen DB-Zugriff). `workers_dev = false` schottet den API-Worker ab.
  - **Invite-Only Authentifizierung:** Öffentliche Registrierung ist doppelt gesperrt (`disableSignUp: true` + `403`-Route). Passwörter sind mit `scrypt` + zufälligem Salt gehasht; Einmal-Einladungs-Tokens liegen ausschließlich SHA-256-gehasht in der DB.
  - **Serverseitige RBAC & sofortige Sperre:** Jede geschützte Route prüft Session, Rolle/Permission, `banned` und `member.status !== 'left'`. Bei Austritt werden aktive Sessions sofort gelöscht.
  - **SQL-Injection- & Redirect-Schutz:** Durchgehend Drizzle Prepared Statements, Zod-Input-Validierung an allen Grenzen, Open-Redirect-Schutz auf `/login?redirect=...`.
  - **Reproduzierbares Change Management (CC8):** Git-basiertes IaC (`infra/` mit OpenTofu, EU-R2-Remote-State + Lockfile, `-lockfile=readonly`), `pnpm-lock.yaml` (`--frozen-lockfile`), automatisierte CI-Tests (25 Vitest-Tests inkl. RBAC, Directory-Datenschutz, QR-Fenster, PII-Scrubbing).
- **Confidentiality & Privacy (C1 / P1–P8):**
  - **Strikte Umgebungstrennung:** Keine echten Mitgliederdaten in `local`/`staging`; `seed.ts` bricht bei `APP_ENV === "production"` oder `ALLOW_SEED !== "true"` hart ab; `EMAIL_MODE !== "live"` blockiert externe Mails.
  - **Datenminimierung:** `GET /api/directory` selektiert strikt nur 5 Felder; `app_error_logs` speichert keine IP-Adressen/User-IDs, entfernt Query-Tokens (`?token=...`) und löscht Einträge nach 30 Tagen automatisch.
  - **EU-Datenlokalisierung & Null-Tracking:** D1 & R2 mit `jurisdiction = "eu"`, lokal self-gehostete Fonts (keine Google-Fonts-Requests), `/impressum` & `/datenschutz`, versionierte Erstbesuchs-Kenntnisnahme inkl. DB-Zeitstempel.
- **Availability (A1):**
  - Cloudflare Global Edge + automatische D1 Time Travel Snapshots (30 Tage Point-in-Time-Recovery).

---

### Identifizierte Sicherheitslücken (SOC 2 Gap-Analyse & Prioritäten)

#### P0 – Schnelle, sehr wirkungsvolle Härtung (geringer Aufwand, hoher Effekt)
1. **HTTP Security Headers fehlen auf Pages & API (CC6.6):**
   - Aktuell liefern `chorisma-web-staging.pages.dev` und `/api/*` noch kein `Strict-Transport-Security` (HSTS), `Content-Security-Policy` (CSP), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` und `Permissions-Policy`.
   - *Risiko:* Clickjacking, MIME-Sniffing sowie mögliches Leaken von `?token=...` im `Referer`-Header (z. B. bei externen Links).
   - *Maßnahme:* `apps/web/static/_headers` für Cloudflare Pages + `secureHeaders()` Middleware in `apps/api/src/app.ts`.
2. **Rate-Limiting auf öffentlichen Endpunkten fehlt (CC6.1 / A1.2):**
   - `/api/auth/sign-in/email`, `/api/auth/request-password-reset`, `/api/invitations/verify|accept` und insbesondere das unauthentifizierte `POST /api/telemetry/error` sind derzeit ohne serverseitiges Rate-Limit.
   - *Risiko:* Passwort-Brute-Force / Credential Stuffing sowie Fluten von `app_error_logs` in D1.
   - *Maßnahme:* Cloudflare Rate Limiting Rules (oder Worker Rate Limiter Binding) + tägliche Obergrenze/Deduplizierung in `app_error_logs`.
3. **Atomare D1-Transaktionen (`db.batch`) für mehrstufige Schreibvorgänge (PI1.4):**
   - `invitations/accept`, `trials/:id/promote` und `members/:id/status` führen mehrere `INSERT`/`UPDATE`/`DELETE`-Schritte nacheinander aus.
   - *Risiko:* Bei einem Teilfehler könnten inkonsistente Zustände entstehen (z. B. `user` angelegt ohne `account`, oder `status = 'left'` ohne gelöschte Sessions).
   - *Maßnahme:* Kritische Multi-Step-Writes über `db.batch([...])` atomar ausführen.

#### P1 – Vor Production Go-Live mit echten Mitgliederdaten umsetzen
4. **Security Audit Log (`audit_logs`) für privilegierte Aktionen (CC7.2 / CC6.2):**
   - Aktuell gibt es nur `member_status_history`, aber kein zentrales Audit-Log für Rollenänderungen (`admin`), Einladungs-Erstellung/-Widerruf, Beitragsbuchungen/-stornos, Stammdatenänderungen oder gehäufte Login-Fehlschläge.
   - *Maßnahme:* Append-only Tabelle `audit_logs` (`actorUserId`, `action`, `targetType`, `targetId`, `createdAt`, ohne sensible Feldwerte) + Admin-Ansicht.
5. **CI/CD & Account-Governance (CC6.2 / CC6.3 / CC8.1):**
   - **GitHub Branch Protection** auf `main` (CI muss grün sein, keine Force-Pushes).
   - **GitHub Environment Protection** für `production` (Required Reviewer vor jedem Prod-Deploy).
   - **Getrennte Cloudflare API Tokens** als Environment-Secrets für `staging` vs. `production` (Least Privilege).
   - **Dependency Scanning:** GitHub Dependabot Alerts + `pnpm audit --audit-level=high` im CI-Workflow + GitHub Secret Scanning / Push Protection aktivieren.
   - **2FA im Cloudflare-Account** (`chorisma2000@gmail.com`) und im GitHub-Account verpflichtend aktivieren.
6. **Passwort-Ändern & optional 2FA für Vorstand/Admins (CC6.1):**
   - Eingeloggte Mitglieder sollten ihr Passwort unter `/me` direkt ändern können (nicht nur über „Passwort vergessen“).
   - Für `board`- und `admin`-Accounts empfiehlt sich langfristig 2FA (z. B. Better Auth `twoFactor()`-Plugin mit Authenticator-App), da diese Rollen Zugriff auf alle Stammdaten und Finanzen haben.

#### P2 – Nice-to-have / Betriebliche Reife
7. **Staging-Zugriffsschutz & Restore-Übung (CC6.6 / A1.3):**
   - Optional Cloudflare Access (Zero Trust Free Tier) vor `chorisma-web-staging.pages.dev`, falls Staging nicht öffentlich erreichbar sein soll.
   - Einmaliger dokumentierter Restore-Test mit Cloudflare **D1 Time Travel** auf Staging, um im Ernstfall den Ablauf sicher zu beherrschen.
8. **CORS & `BETTER_AUTH_URL` Härtung:**
   - In `production` `http://localhost:5173` nicht mehr in `trustedOrigins` / CORS zulassen (nur wenn `APP_ENV === 'local'`).
