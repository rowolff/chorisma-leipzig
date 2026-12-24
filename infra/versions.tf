terraform {
  required_version = ">= 1.10.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.0"
    }
  }

  # Remote-State in Cloudflare R2 (EU-Bucket `chorisma-tfstate`, S3-kompatibel).
  # Endpoint wird bei `tofu init` dynamisch übergeben (ohne Account-ID im Git):
  #   -backend-config="endpoints={s3=\"https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com\"}"
  # Credentials über Env: AWS_ACCESS_KEY_ID & AWS_SECRET_ACCESS_KEY (R2 API Token).
  backend "s3" {
    bucket                      = "chorisma-tfstate"
    key                         = "cloudflare/terraform.tfstate"
    region                      = "auto"
    use_lockfile                = true
    use_path_style              = true
    skip_credentials_validation = true
    skip_metadata_api_check     = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_s3_checksum            = true
  }
}

provider "cloudflare" {
  # Authentifizierung automatisch über Umgebungsvariable CLOUDFLARE_API_TOKEN
}
