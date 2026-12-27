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
  count = (var.enable_custom_domains || var.enable_brevo_dns || var.enable_edge_security) ? 1 : 0
  name  = var.dns_zone_name
  account = {
    id = var.cloudflare_account_id
  }
}

locals {
  app_zone_id = (var.enable_custom_domains || var.enable_brevo_dns || var.enable_edge_security) ? data.cloudflare_zones.app[0].result[0].id : null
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

# --- 5. Cloudflare Edge Security (WAF, Rate-Limit, Bot Fight Mode & HSTS) ----
# Schützt die interne Vereins-App bereits am Cloudflare-Edge vor Scannern und
# Auslands-Bots (0 Worker-Aufrufe, 0 D1-Queries, 0 EUR im Cloudflare Free Plan).

resource "cloudflare_ruleset" "waf_custom_rules" {
  count       = var.enable_edge_security ? 1 : 0
  zone_id     = local.app_zone_id
  name        = "CHORisma WAF Custom Rules"
  description = "Blockt typische Exploit-Scanner-Pfade und stellt Traffic außerhalb Europas eine Managed Challenge"
  kind        = "zone"
  phase       = "http_request_firewall_custom"

  rules = [
    {
      ref         = "block_scanner_paths"
      description = "Typische Exploit- und CMS-Scanner-Pfade direkt am Edge blocken"
      expression  = "(lower(http.request.uri.path) contains \"/wp-\" or lower(http.request.uri.path) contains \".php\" or lower(http.request.uri.path) contains \"/.env\" or lower(http.request.uri.path) contains \"/.git\" or lower(http.request.uri.path) contains \"/xmlrpc\" or lower(http.request.uri.path) contains \"/phpmyadmin\" or lower(http.request.uri.path) contains \"/cgi-bin\" or lower(http.request.uri.path) contains \"/actuator\")"
      action      = "block"
      enabled     = true
    },
    {
      ref         = "challenge_non_europe"
      description = "Managed Challenge für Seitenaufrufe außerhalb der europäischen Allowlist (bewusst ohne RU/BY; API, JS-Chunks und PWA-Assets bleiben ungestört)"
      expression  = "(not ip.src.country in {\"DE\" \"AT\" \"CH\" \"NL\" \"BE\" \"LU\" \"FR\" \"IT\" \"ES\" \"PT\" \"PL\" \"CZ\" \"SK\" \"HU\" \"DK\" \"SE\" \"NO\" \"FI\" \"GB\" \"IE\" \"HR\" \"SI\" \"GR\" \"EE\" \"LV\" \"LT\" \"RO\" \"BG\" \"CY\" \"MT\" \"IS\" \"LI\" \"AD\" \"MC\" \"SM\" \"VA\" \"AL\" \"BA\" \"MD\" \"ME\" \"MK\" \"RS\" \"UA\"} and not starts_with(http.request.uri.path, \"/api/\") and not starts_with(http.request.uri.path, \"/_app/\") and not http.request.uri.path in {\"/robots.txt\" \"/.well-known/security.txt\" \"/manifest.webmanifest\" \"/icon.svg\" \"/favicon.ico\"})"
      action      = "managed_challenge"
      enabled     = true
    },
  ]
}

resource "cloudflare_ruleset" "edge_rate_limit" {
  count       = var.enable_edge_security ? 1 : 0
  zone_id     = local.app_zone_id
  name        = "CHORisma Auth Edge Rate Limit"
  description = "Schützt öffentliche Auth- und Einladungs-Endpunkte bereits am Edge vor Brute-Force-Wellen"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules = [
    {
      ref         = "rate_limit_auth_endpoints"
      description = "Max. 20 Requests pro 10 Sekunden je IP auf /api/auth/* und /api/invitations/accept"
      expression  = "(starts_with(http.request.uri.path, \"/api/auth/\") or http.request.uri.path eq \"/api/invitations/accept\")"
      action      = "block"
      enabled     = true
      ratelimit = {
        characteristics     = ["cf.colo.id", "ip.src"]
        period              = 10
        requests_per_period = 20
        mitigation_timeout  = 10
      }
    },
  ]
}

resource "cloudflare_bot_management" "zone" {
  count                 = (var.enable_custom_domains || var.enable_brevo_dns || var.enable_edge_security) ? 1 : 0
  zone_id               = local.app_zone_id
  fight_mode            = var.enable_edge_security
  ai_bots_protection    = var.enable_edge_security ? "block" : "disabled"
  is_robots_txt_managed = false
}

resource "cloudflare_zone_setting" "hsts" {
  count      = (var.enable_custom_domains || var.enable_brevo_dns || var.enable_edge_security) ? 1 : 0
  zone_id    = local.app_zone_id
  setting_id = "security_header"
  value = {
    strict_transport_security = {
      enabled            = var.enable_edge_security
      max_age            = var.enable_edge_security ? 31536000 : 0
      include_subdomains = var.enable_edge_security
      nosniff            = var.enable_edge_security
      preload            = false
    }
  }
}
