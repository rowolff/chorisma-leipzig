# CHORisma Leipzig e.V. – Mitglieder- & Vereins-App

API-first Web-App (PWA) für **CHORisma Leipzig e.V.** auf Basis eines `pnpm`-Monorepos:

- `packages/shared`: Gemeinsame Zod-Schemas, TypeScript-Typen, Rollen/Berechtigungen und Formatierer (`de-DE`, `€`).
- `apps/api`: Hono (TypeScript) auf Cloudflare Workers + Cloudflare D1 (SQLite) mit Drizzle ORM + Better Auth (strictly Invite-Only, `HttpOnly`-Cookies & Bearer-Tokens).
- `apps/web`: SvelteKit (Svelte 5 Runes), TypeScript, Tailwind CSS v4, PWA-Manifest und CHORisma-Design-Tokens (`apps/web/src/lib/styles/tokens.css`).

## Lokaler Schnellstart (nur Fantasiedaten!)

Voraussetzung: Node.js `v26.15.1` (siehe `.nvmrc`) und `pnpm`.

1. Abhängigkeiten installieren:
   ```bash
   pnpm install
   ```
2. Lokale D1-Datenbank migrieren und mit Fantasiedaten befüllen:
   ```bash
   pnpm db:migrate:local
   pnpm db:seed:local
   ```
3. API (`http://localhost:8787`) und Web-App (`http://localhost:5173`) gemeinsam starten:
   ```bash
   pnpm dev
   ```

### Lokale Demo-Zugänge (ausschließlich `localhost`, Passwort: `ChorismaDev2026!`)
- `admin@example.test` (Rolle: `admin`)
- `vorstand@example.test` (Rolle: `board`)
- `chorleitung@example.test` (Rolle: `board`)
- `mitglied@example.test` (Rolle: `member`)

*(Hinweis: Auf **Staging** wird das lokale Demo-Passwort vom Seed-Skript hart abgelehnt – dort ist ein eigenes `STAGING_SEED_PASSWORD`-Secret erforderlich, es wird kein statisches Dev-Einladungstoken angelegt und **Cloudflare Access** ist vorgeschaltet. Nach dem erstmaligen Hinterlegen von `STAGING_SEED_PASSWORD` muss der manuelle Workflow **„Seed Staging D1“** einmalig ausgeführt werden, damit bestehende Staging-Passwörter, Sessions und Einladungen vollständig zurückgesetzt und ersetzt werden.)*

## Qualitätssicherung
- `pnpm typecheck` – TypeScript- & Svelte-Prüfung über alle Workspaces
- `pnpm test` – Vitest-Tests (Seed-Guard, Invite-Only Auth, RBAC, Directory-Datenschutz, QR-Check-in-Zeitfenster, Datenschutz & Fehlertelemetrie)
- `pnpm build` – Produktions-Build (Cloudflare Pages / Workers)

## Cloudflare Infrastruktur (IaC) & CI/CD
- Deklaratives **OpenTofu / Terraform**-Setup für Cloudflare D1 (EU-Jurisdiktion), Cloudflare Pages und vorbereitete R2-Buckets liegt unter [`infra/`](./infra/README.md).
- Automatisierte Workflows für CI, Infra (OpenTofu), Staging-Deploy, Staging-Seed, Staging-Destroy und Production-Deploy liegen unter `.github/workflows/`.

## Architektur & Sicherheit
- Systemdiagramme (Mermaid), Domain-Driven-Design-Bewertung und SOC-2-Sicherheitsanalyse: [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).
