# =============================================================================
# CHORisma Leipzig e.V. – Cloudflare Infrastructure as Code (OpenTofu / Terraform)
# =============================================================================
# Alle Datenbanken & Buckets werden explizit in der EU-Jurisdiktion (`eu`)
# angelegt (DSGVO-Datenlokalisierung).
# Hinweis: `jurisdiction` kann bei Cloudflare nur bei Erstellung gesetzt werden.
# =============================================================================

# --- 1. Cloudflare D1 Datenbanken (Staging & Production) ---------------------

resource "cloudflare_d1_database" "staging" {
  account_id   = var.cloudflare_account_id
  name         = "chorisma-db-staging"
  jurisdiction = "eu"
}

resource "cloudflare_d1_database" "prod" {
  account_id   = var.cloudflare_account_id
  name         = "chorisma-db-prod"
  jurisdiction = "eu"
}

# --- 2. Cloudflare Pages Projekte (Frontend SvelteKit 5, Direct Upload) ------
# Deployments laufen über GitHub Actions + `wrangler pages deploy` inkl.
# Service Binding `API` auf `chorisma-api-staging` bzw. `chorisma-api-prod`.

resource "cloudflare_pages_project" "web_staging" {
  account_id        = var.cloudflare_account_id
  name              = "chorisma-web-staging"
  production_branch = "main"

  deployment_configs = {
    production = {
      compatibility_date  = "2026-01-01"
      compatibility_flags = ["nodejs_compat"]
    }
    preview = {
      compatibility_date  = "2026-01-01"
      compatibility_flags = ["nodejs_compat"]
    }
  }

  # Service Bindings (`API`) & wrangler_config_hash werden von `wrangler pages deploy` verwaltet
  lifecycle {
    ignore_changes = [deployment_configs]
  }
}

resource "cloudflare_pages_project" "web_prod" {
  account_id        = var.cloudflare_account_id
  name              = "chorisma-web-prod"
  production_branch = "main"

  deployment_configs = {
    production = {
      compatibility_date  = "2026-01-01"
      compatibility_flags = ["nodejs_compat"]
    }
    preview = {
      compatibility_date  = "2026-01-01"
      compatibility_flags = ["nodejs_compat"]
    }
  }

  # Service Bindings (`API`) & wrangler_config_hash werden von `wrangler pages deploy` verwaltet
  lifecycle {
    ignore_changes = [deployment_configs]
  }
}

# --- 3. Phase 2 vorbereitet: Cloudflare R2 Buckets (PDF-Anhänge, EU) ---------

resource "cloudflare_r2_bucket" "attachments_staging" {
  count        = var.enable_r2_attachments ? 1 : 0
  account_id   = var.cloudflare_account_id
  name         = "chorisma-attachments-staging"
  jurisdiction = "eu"
}

resource "cloudflare_r2_bucket" "attachments_prod" {
  count        = var.enable_r2_attachments ? 1 : 0
  account_id   = var.cloudflare_account_id
  name         = "chorisma-attachments-prod"
  jurisdiction = "eu"
}

# --- 4. Optional: Custom Domains (aktivieren sobald DNS angebunden ist) ------

resource "cloudflare_pages_domain" "staging" {
  count        = var.enable_custom_domains ? 1 : 0
  account_id   = var.cloudflare_account_id
  project_name = cloudflare_pages_project.web_staging.name
  name         = var.staging_custom_domain
}

resource "cloudflare_pages_domain" "prod" {
  count        = var.enable_custom_domains ? 1 : 0
  account_id   = var.cloudflare_account_id
  project_name = cloudflare_pages_project.web_prod.name
  name         = var.prod_custom_domain
}
