variable "cloudflare_account_id" {
  type        = string
  description = "Cloudflare Account ID (aus `npx wrangler whoami` oder Dashboard URL)"
}

variable "enable_r2_attachments" {
  type        = bool
  default     = true
  description = "Phase 2: legt EU-R2-Buckets für Newsfeed-PDF-Anhänge an"
}

variable "enable_custom_domains" {
  type        = bool
  default     = true
  description = "Verknüpft Custom Domains (chorisma-leipzig.app & staging.chorisma-leipzig.app) inkl. DNS-CNAMEs"
}

variable "dns_zone_name" {
  type        = string
  default     = "chorisma-leipzig.app"
  description = "Cloudflare DNS-Zone für die Mitglieder-App"
}

variable "staging_custom_domain" {
  type        = string
  default     = "staging.chorisma-leipzig.app"
  description = "Custom Domain für Staging (Cloudflare Pages)"
}

variable "prod_custom_domain" {
  type        = string
  default     = "chorisma-leipzig.app"
  description = "Custom Domain für Production (Cloudflare Pages)"
}

variable "enable_brevo_dns" {
  type        = bool
  default     = true
  description = "Verwaltet die Brevo-Authentifizierungs-DNS-Records (Brevo-Code, DKIM 1 & 2, DMARC) per OpenTofu"
}

variable "brevo_verification_code" {
  type        = string
  default     = "brevo-code:30d25cfdc1daf61bb20270e261fe710c"
  description = "Brevo Domain-Verifizierungs-TXT-Wert für chorisma-leipzig.app"
}

variable "enable_edge_security" {
  type        = bool
  default     = true
  description = "Aktiviert Cloudflare-Edge-Schutz (WAF Custom Rules, Auth-Rate-Limit, Bot Fight Mode, AI-Scraper-Block, HSTS)"
}

variable "enable_legacy_pages_prod" {
  type        = bool
  default     = true
  description = "Hält das bisherige Cloudflare-Pages-Projekt für Production bis zum bewussten Cutover auf Workers Static Assets aktiv"
}
