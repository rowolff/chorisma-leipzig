# Cloudflare Infrastructure as Code (`infra/`)

Dieses Verzeichnis verwaltet alle Cloudflare-Ressourcen für **CHORisma Leipzig e.V.** deklarativ mit **OpenTofu** (ab v1.10, nativer R2-S3-Remote-State inkl. Lockfile) und dem offiziellen `cloudflare/cloudflare` Provider v5.

## Was wird deklarativ verwaltet?
- **D1-Datenbanken (EU-Jurisdiktion `eu`, DSGVO):**
  - `chorisma-db-staging` (ausschließlich Fantasiedaten!)
  - `chorisma-db-prod` (echte Vereinsdaten)
- **Cloudflare Pages Projekte (SvelteKit 5 Frontend mit Same-Origin `/api/*` Service Binding):**
  - `chorisma-web-staging` (`https://chorisma-web-staging.pages.dev`)
  - `chorisma-web-prod` (`https://chorisma-web-prod.pages.dev`)
- **Vorbereitet (per Variable aktivierbar):**
  - `ENABLE_R2_ATTACHMENTS=true` → legt EU-R2-Buckets für Phase 2 (Newsfeed-PDF-Anhänge) an.
  - `ENABLE_CUSTOM_DOMAINS=true` → verknüpft später `staging-app.chorisma-leipzig.de` & `app.chorisma-leipzig.de`.

---

## Einmalige Einrichtung: R2 Remote State (`chorisma-tfstate`) & GitHub Infra-Workflow

Damit Änderungen an `infra/` vollautomatisch über GitHub Actions geplant & angewendet werden (und auch der **Staging Destroy**-Workflow denselben State nutzt), wird der OpenTofu-State im EU-R2-Bucket `chorisma-tfstate` gespeichert:

### 1. R2 State-Bucket einmalig anlegen (EU-Jurisdiktion)
```bash
export CLOUDFLARE_API_TOKEN="<DEIN_TOKEN_MIT_R2_EDIT>"
pnpm --filter @chorisma/api exec wrangler r2 bucket create chorisma-tfstate --jurisdiction eu
```
*(Hinweis: Falls R2 im Account noch nicht aktiviert war, einmalig im Cloudflare Dashboard unter **R2 Object Storage** aktivieren – der Free Tier enthält 10 GB Speicher kostenlos.)*

### 2. R2 S3-API-Token für OpenTofu erstellen (1× in Cloudflare UI)
1. **R2 Object Storage → Manage R2 API Tokens → Create API Token**.
2. Rechte: **Object Read & Write**, eingeschränkt auf den einzelnen Bucket **`chorisma-tfstate`**.
3. **Access Key ID** und **Secret Access Key** kopieren.

### 3. Bestehenden lokalen State nach R2 migrieren (einmalig)
```bash
cd infra
export CLOUDFLARE_ACCOUNT_ID="<DEINE_ACCOUNT_ID>"
export AWS_ACCESS_KEY_ID="<R2_ACCESS_KEY_ID>"
export AWS_SECRET_ACCESS_KEY="<R2_SECRET_ACCESS_KEY>"

tofu init -migrate-state \
  -backend-config="endpoints={s3=\"https://${CLOUDFLARE_ACCOUNT_ID}.eu.r2.cloudflarestorage.com\"}"
```
Bei der Rückfrage mit `yes` bestätigen – danach liegt der State sicher in R2 (`chorisma-tfstate/cloudflare/terraform.tfstate`).

### 4. GitHub Secrets & Variablen ergänzen
Im GitHub-Repository unter **Settings → Secrets and variables → Actions**:

**Neue Repository Secrets:**
- `R2_STATE_ACCESS_KEY_ID` (aus Schritt 2)
- `R2_STATE_SECRET_ACCESS_KEY` (aus Schritt 2)
- *(Empfohlen, damit Staging nach einem Destroy + Neuaufbau sofort wieder vollautomatisch einloggbar ist:)*
  - `STAGING_BETTER_AUTH_SECRET` (zufälliger 32+ Zeichen String)

**Repository Variablen:**
- `ENABLE_INFRA_WORKFLOW` = `true` (aktiviert `tofu plan` auf PRs & Pushes in `infra/`)
- `ENABLE_INFRA_AUTOAPPLY` = `true` (aktiviert automatisches `tofu apply` bei Push auf `main` in `infra/`)
- `ENABLE_STAGING_AUTODEPLOY` = `true` (automatisches Staging-App-Deployment bei Push auf `main`)

---

## Workflows im Überblick
- **`Infrastructure (OpenTofu)`** ([infra.yml](../.github/workflows/infra.yml)): Prüft & plant Änderungen in `infra/` automatisch und wendet sie bei Push auf `main` (oder manuell per `workflow_dispatch`) an.
- **`Destroy Staging (Cloudflare)`** ([destroy-staging.yml](../.github/workflows/destroy-staging.yml)): Manueller Workflow (`confirm: "destroy-staging"`), der ausschließlich Staging (`chorisma-api-staging`, `chorisma-web-staging`, `chorisma-db-staging`) abbaut – **Production bleibt unberührt**.
- **Staging später wieder hochfahren (3 Klicks, 0 manuelle Secret-Anpassungen):**
  1. **Actions → Infrastructure (OpenTofu)** mit `action: apply` (legt Staging D1 + Pages neu an)
  2. **Actions → Deploy Staging (Cloudflare)** (ermittelt die neue Staging-D1-UUID dynamisch, migriert & deployt API + Web + optionales `STAGING_BETTER_AUTH_SECRET`)
  3. **Actions → Seed Staging D1 (Fantasiedaten only)** mit `confirm: "seed-staging"`
