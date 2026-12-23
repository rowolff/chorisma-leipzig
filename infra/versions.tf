terraform {
  required_version = ">= 1.6.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }

  # Optional (empfohlen für GitHub Actions / Team-Nutzung):
  # Kostenloser Remote-State in Cloudflare R2 (S3-kompatibel).
  # Nach Anlegen eines R2-State-Buckets via `tofu init -backend-config=...` aktivierbar:
  #
  # backend "s3" {
  #   bucket                      = "chorisma-tfstate"
  #   key                         = "cloudflare/terraform.tfstate"
  #   region                      = "auto"
  #   skip_credentials_validation = true
  #   skip_metadata_api_check     = true
  #   skip_region_validation      = true
  #   skip_requesting_account_id  = true
  #   skip_s3_checksum            = true
  #   use_path_style              = true
  # }
}

provider "cloudflare" {
  # Authentifizierung automatisch über Umgebungsvariable CLOUDFLARE_API_TOKEN
}
