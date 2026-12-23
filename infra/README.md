# Cloudflare Infrastructure as Code (`infra/`)

Dieses Verzeichnis verwaltet alle Cloudflare-Ressourcen für **CHORisma Leipzig e.V.** deklarativ mit **OpenTofu** (alternativ **Terraform**) und dem offiziellen `cloudflare/cloudflare` Provider v5.

## Was wird deklarativ verwaltet?
- **D1-Datenbanken (EU-Jurisdiktion `eu`, DSGVO):**
  - `chorisma-db-staging` (ausschließlich Fantasiedaten!)
  - `chorisma-db-prod` (echte Vereinsdaten)
- **Cloudflare Pages Projekte (SvelteKit 5 Frontend mit Same-Origin `/api/*` Service Binding):**
  - `chorisma-web-staging` (`https://chorisma-web-staging.pages.dev`)
  - `chorisma-web-prod` (`https://chorisma-web-prod.pages.dev`)
- **Vorbereitet (per Boolean-Variable aktivierbar):**
  - `enable_r2_attachments = true` → legt EU-R2-Buckets für Phase 2 (Newsfeed-PDF-Anhänge) an.
  - `enable_custom_domains = true` → verknüpft später `staging-app.chorisma-leipzig.de` & `app.chorisma-leipzig.de`.

---

## Einmaliges Setup (ca. 5 Minuten)

### 1. Einmalig in der Cloudflare-UI: Scoped API Token anlegen
1. Im Cloudflare Dashboard (`chorisma2000@gmail.com`) → **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Rechte vergeben (Account-Scope auf den Chorisma-Account beschränken):
   - **Account → D1:** `Edit`
   - **Account → Cloudflare Pages:** `Edit`
   - **Account → Workers Scripts:** `Edit`
   - **Account → Account Settings:** `Read`
   - *(Für Phase 2 / R2)* **Account → Workers R2 Storage:** `Edit`
3. Token kopieren und sicher aufbewahren.
4. Account-ID ermitteln (Dashboard-URL `dash.cloudflare.com/<ACCOUNT_ID>/...` oder lokal via `npx wrangler whoami`).

### 2. OpenTofu installieren & Infrastruktur anlegen
```bash
brew install opentofu

cd infra
cp terraform.tfvars.example terraform.tfvars
# In infra/terraform.tfvars die echte cloudflare_account_id eintragen (wird von Git ignoriert!)

export CLOUDFLARE_API_TOKEN="<DEIN_TOKEN>"
tofu init
tofu plan
tofu apply
```

`tofu apply` gibt am Ende die beiden D1-IDs aus:
- `staging_d1_database_id`
- `prod_d1_database_id`

### 3. GitHub Actions Secrets eintragen & erstes Staging-Deployment auslösen
*(Wichtig: Ein Cloudflare Worker muss **einmalig deployed** sein, bevor `wrangler secret put` Secrets daran anhängen kann!)*

Im GitHub-Repository unter **Settings → Secrets and variables → Actions**:

**Repository Secrets:**
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`
- `STAGING_D1_DATABASE_ID` (Output aus `tofu apply`)
- `PROD_D1_DATABASE_ID` (Output aus `tofu apply`)

**Repository Variable (optional für automatisches Staging-Deploy bei jedem Push auf `main`):**
- `ENABLE_STAGING_AUTODEPLOY` = `true`

Danach im GitHub-Tab **Actions → Deploy Staging (Cloudflare) → Run workflow** auslösen – damit werden die D1-Migration angewendet und `chorisma-api-staging` sowie `chorisma-web-staging` erstmals angelegt.

### 4. Worker-Secrets einmalig per CLI setzen (direkt nach dem ersten Deploy)
```bash
# Sicherer 32+ Zeichen Zufalls-Key für Better Auth:
openssl rand -base64 36 | pnpm --filter @chorisma/api exec wrangler secret put BETTER_AUTH_SECRET --env staging
# (Für Production analog nach dem ersten Production-Deploy:)
openssl rand -base64 36 | pnpm --filter @chorisma/api exec wrangler secret put BETTER_AUTH_SECRET --env production
```

---

## Remote-State in Cloudflare R2 (empfohlen für Team/CI)
Um `terraform.tfstate` nicht nur lokal auf einem Laptop zu halten, kann einmalig ein kostenloser R2-Bucket `chorisma-tfstate` angelegt und der auskommentierte `backend "s3"`-Block in [versions.tf](./versions.tf) aktiviert werden.
