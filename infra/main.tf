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

# --- 4. DNS-Zone, Custom Domains & Brevo E-Mail-Authentifizierung ------------

data "cloudflare_zones" "app" {
  count = (var.enable_custom_domains || var.enable_brevo_dns) ? 1 : 0
  name  = var.dns_zone_name
  account = {
    id = var.cloudflare_account_id
  }
}

locals {
  app_zone_id = (var.enable_custom_domains || var.enable_brevo_dns) ? data.cloudflare_zones.app[0].result[0].id : null
}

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

resource "cloudflare_dns_record" "staging_cname" {
  count   = var.enable_custom_domains ? 1 : 0
  zone_id = local.app_zone_id
  name    = var.staging_custom_domain
  type    = "CNAME"
  content = "${cloudflare_pages_project.web_staging.name}.pages.dev"
  ttl     = 1
  proxied = true
  comment = "CHORisma Staging App (Cloudflare Pages)"
}

resource "cloudflare_dns_record" "prod_apex" {
  count   = var.enable_custom_domains ? 1 : 0
  zone_id = local.app_zone_id
  name    = var.prod_custom_domain
  type    = "CNAME"
  content = "${cloudflare_pages_project.web_prod.name}.pages.dev"
  ttl     = 1
  proxied = true
  comment = "CHORisma Production App (Cloudflare Pages, Apex CNAME Flattening)"
}

resource "cloudflare_dns_record" "brevo_code" {
  count   = var.enable_brevo_dns ? 1 : 0
  zone_id = local.app_zone_id
  name    = var.dns_zone_name
  type    = "TXT"
  content = "\"${var.brevo_verification_code}\""
  ttl     = 1
  comment = "Brevo Domain Verification"
}

resource "cloudflare_dns_record" "brevo_dkim_1" {
  count   = var.enable_brevo_dns ? 1 : 0
  zone_id = local.app_zone_id
  name    = "brevo1._domainkey.${var.dns_zone_name}"
  type    = "CNAME"
  content = "b1.chorisma-leipzig-app.dkim.brevo.com"
  ttl     = 1
  proxied = false
  comment = "Brevo DKIM Key 1"
}

resource "cloudflare_dns_record" "brevo_dkim_2" {
  count   = var.enable_brevo_dns ? 1 : 0
  zone_id = local.app_zone_id
  name    = "brevo2._domainkey.${var.dns_zone_name}"
  type    = "CNAME"
  content = "b2.chorisma-leipzig-app.dkim.brevo.com"
  ttl     = 1
  proxied = false
  comment = "Brevo DKIM Key 2"
}

resource "cloudflare_dns_record" "brevo_dmarc" {
  count   = var.enable_brevo_dns ? 1 : 0
  zone_id = local.app_zone_id
  name    = "_dmarc.${var.dns_zone_name}"
  type    = "TXT"
  content = "\"v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com\""
  ttl     = 1
  comment = "Brevo DMARC Policy"
}

resource "cloudflare_dns_record" "brevo_brand_news" {
  count   = var.enable_brevo_dns ? 1 : 0
  zone_id = local.app_zone_id
  name    = "news.${var.dns_zone_name}"
  type    = "CNAME"
  content = "news-chorisma-leipzig-app.brand.brevosend.com"
  ttl     = 1
  proxied = false
  comment = "Brevo Branded Subdomain (Root)"
}

resource "cloudflare_dns_record" "brevo_brand_r_news" {
  count   = var.enable_brevo_dns ? 1 : 0
  zone_id = local.app_zone_id
  name    = "r.news.${var.dns_zone_name}"
  type    = "CNAME"
  content = "news-chorisma-leipzig-app.r.brand.brevosend.com"
  ttl     = 1
  proxied = false
  comment = "Brevo Branded Subdomain (Link Routing)"
}

resource "cloudflare_dns_record" "brevo_brand_img_news" {
  count   = var.enable_brevo_dns ? 1 : 0
  zone_id = local.app_zone_id
  name    = "img.news.${var.dns_zone_name}"
  type    = "CNAME"
  content = "news-chorisma-leipzig-app.img.brand.brevosend.com"
  ttl     = 1
  proxied = false
  comment = "Brevo Branded Subdomain (Image Routing)"
}
