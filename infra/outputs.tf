output "staging_d1_database_id" {
  description = "D1 Database ID für Staging (für GitHub Secret STAGING_D1_DATABASE_ID / wrangler.toml)"
  value       = cloudflare_d1_database.staging.id
}

output "prod_d1_database_id" {
  description = "D1 Database ID für Production (für GitHub Secret PROD_D1_DATABASE_ID / wrangler.toml)"
  value       = cloudflare_d1_database.prod.id
}

output "staging_pages_url" {
  description = "Standard-URL für Staging Web-App (inkl. Same-Origin /api/* Proxy)"
  value       = "https://${cloudflare_pages_project.web_staging.subdomain}"
}

output "prod_pages_url" {
  description = "Standard-URL für Production Web-App (inkl. Same-Origin /api/* Proxy)"
  value       = "https://${cloudflare_pages_project.web_prod.subdomain}"
}
