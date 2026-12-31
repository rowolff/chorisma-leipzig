output "staging_d1_database_id" {
  description = "D1 Database ID für Staging (für GitHub Secret STAGING_D1_DATABASE_ID / wrangler.toml)"
  value       = cloudflare_d1_database.staging.id
}

output "prod_d1_database_id" {
  description = "D1 Database ID für Production (für GitHub Secret PROD_D1_DATABASE_ID / wrangler.toml)"
  value       = cloudflare_d1_database.prod.id
}

output "staging_url" {
  description = "Kanonische URL für Staging Web-App (Cloudflare Worker mit Static Assets)"
  value       = "https://${var.staging_custom_domain}"
}

output "prod_url" {
  description = "Kanonische URL für Production Web-App"
  value       = "https://${var.prod_custom_domain}"
}
