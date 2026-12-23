variable "cloudflare_account_id" {
  type        = string
  description = "Cloudflare Account ID (aus `npx wrangler whoami` oder Dashboard URL)"
}

variable "enable_r2_attachments" {
  type        = bool
  default     = false
  description = "Für Phase 2 aktivieren: legt EU-R2-Buckets für Newsfeed-PDF-Anhänge an"
}

variable "enable_custom_domains" {
  type        = bool
  default     = false
  description = "Aktivieren, sobald chorisma-leipzig.de DNS-Records auf Cloudflare zeigen"
}

variable "staging_custom_domain" {
  type        = string
  default     = "staging-app.chorisma-leipzig.de"
  description = "Spätere Custom Domain für Staging"
}

variable "prod_custom_domain" {
  type        = string
  default     = "app.chorisma-leipzig.de"
  description = "Spätere Custom Domain für Production"
}
