import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { VOICE_GROUPS, VoiceGroupSchema, type VoiceGroup } from '@chorisma/shared';
import { generateSecureToken, sha256Hex } from '../lib/crypto.js';

const BootstrapAdminInputSchema = z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: z.string().trim().email().max(200),
    voiceGroup: VoiceGroupSchema.nullable().default(null),
    memberNumber: z.string().trim().min(1).max(32).default('M-001'),
    appUrl: z.string().url().default('https://chorisma-leipzig.app'),
    expiresInHours: z.number().int().min(1).max(168).default(48),
});

export type BootstrapAdminInput = z.input<typeof BootstrapAdminInputSchema>;

function sqlLiteral(value: unknown): string {
    if (value === null || value === undefined) return 'NULL';
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return 'NULL';
        return String(value);
    }
    if (typeof value === 'boolean') return value ? '1' : '0';
    return `'${String(value).replace(/'/g, "''")}'`;
}

function todayIsoDate(now: Date): string {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export interface BootstrapAdminResult {
    sql: string;
    memberId: string;
    invitationId: string;
    email: string;
    token: string;
    inviteUrl: string;
    expiresAt: Date;
}

/**
 * Erzeugt ein D1-kompatibles Einmal-SQL für den allerersten Production-Admin-Account.
 * Enthält KEIN Passwort – lediglich den SHA-256-Hash eines zeitlich begrenzten
 * Einmal-Einladungstokens (`role = 'admin'`). Bestehende Daten bleiben unangetastet.
 */
export async function buildBootstrapAdminSql(
    rawInput: BootstrapAdminInput,
    now = new Date(),
): Promise<BootstrapAdminResult> {
    const data = BootstrapAdminInputSchema.parse(rawInput);
    const email = data.email.toLowerCase();
    const memberId = crypto.randomUUID();
    const historyId = crypto.randomUUID();
    const invitationId = crypto.randomUUID();
    const auditId = crypto.randomUUID();

    const token = generateSecureToken(24);
    const tokenHash = await sha256Hex(token);
    const nowMs = now.getTime();
    const expiresAt = new Date(nowMs + data.expiresInHours * 60 * 60 * 1000);
    const joinedAt = todayIsoDate(now);
    const inviteUrl = `${data.appUrl.replace(/\/$/, '')}/invite?token=${token}`;

    const lines = [
        '-- CHORisma Leipzig e.V. – Einmaliger Production Admin-Bootstrap',
        '-- Diese Datei enthält KEIN Passwort und sollte direkt nach der Ausführung gelöscht werden.',
        `INSERT INTO "members" ("id", "member_number", "status", "first_name", "last_name", "name_tag", "voice_group", "email", "photo_consent", "tariff", "payment_interval", "joined_at", "scarf_issued", "folder_issued", "created_at", "updated_at") VALUES (${[
            memberId,
            data.memberNumber,
            'active',
            data.firstName,
            data.lastName,
            data.firstName,
            data.voiceGroup,
            email,
            false,
            'full',
            'yearly',
            joinedAt,
            false,
            false,
            nowMs,
            nowMs,
        ]
            .map(sqlLiteral)
            .join(', ')});`,
        `INSERT INTO "member_status_history" ("id", "member_id", "from_status", "to_status", "effective_date", "reason", "changed_by_user_id", "created_at") VALUES (${[
            historyId,
            memberId,
            null,
            'active',
            joinedAt,
            'Initialer Production Admin-Bootstrap',
            null,
            nowMs,
        ]
            .map(sqlLiteral)
            .join(', ')});`,
        `INSERT INTO "invitations" ("id", "token_hash", "email", "member_id", "role", "invited_by_user_id", "expires_at", "accepted_at", "revoked_at", "created_at") VALUES (${[
            invitationId,
            tokenHash,
            email,
            memberId,
            'admin',
            null,
            expiresAt.getTime(),
            null,
            null,
            nowMs,
        ]
            .map(sqlLiteral)
            .join(', ')});`,
        `INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_email", "actor_role", "action", "target_type", "target_id", "summary", "created_at") VALUES (${[
            auditId,
            null,
            'bootstrap-cli',
            'admin',
            'system.admin_bootstrap',
            'invitation',
            invitationId,
            `Initiale Admin-Einladung für ${data.memberNumber} erzeugt (gültig ${data.expiresInHours}h)`,
            nowMs,
        ]
            .map(sqlLiteral)
            .join(', ')});`,
    ];

    return {
        sql: `${lines.join('\n')}\n`,
        memberId,
        invitationId,
        email,
        token,
        inviteUrl,
        expiresAt,
    };
}

async function runCli(): Promise<void> {
    const rl = readline.createInterface({ input, output });
    try {
        console.log('\nCHORisma Leipzig e.V. – Production Admin-Bootstrap (Invite-Only)');
        console.log('Es werden KEINE Passwörter im Terminal abgefragt und KEINE Daten in Git gespeichert.\n');

        const firstName = (await rl.question('Vorname: ')).trim();
        const lastName = (await rl.question('Nachname: ')).trim();
        const email = (await rl.question('E-Mail-Adresse: ')).trim();
        const memberNumber =
            (await rl.question('Mitgliedsnummer [M-001]: ')).trim() || 'M-001';

        console.log(`Stimmgruppen: ${VOICE_GROUPS.join(', ')}`);
        const voiceRaw = (
            await rl.question('Stimmgruppe (leer lassen für keine): ')
        ).trim();
        const voiceGroup: VoiceGroup | null = voiceRaw
            ? VoiceGroupSchema.parse(voiceRaw)
            : null;

        const appUrl =
            (
                await rl.question('App-URL [https://chorisma-leipzig.app]: ')
            ).trim() || 'https://chorisma-leipzig.app';
        const prodD1Id = (
            await rl.question('Production D1 Database ID (aus Cloudflare / OpenTofu): ')
        ).trim();
        if (!prodD1Id) {
            throw new Error('Production D1 Database ID darf nicht leer sein.');
        }

        const result = await buildBootstrapAdminSql({
            firstName,
            lastName,
            email,
            voiceGroup,
            memberNumber,
            appUrl,
            expiresInHours: 48,
        });

        const __filename = fileURLToPath(import.meta.url);
        const apiRoot = path.resolve(path.dirname(__filename), '../..');
        const wranglerDir = path.join(apiRoot, '.wrangler');
        fs.mkdirSync(wranglerDir, { recursive: true });

        const sqlPath = path.join(wranglerDir, 'bootstrap-admin.sql');
        const cfgPath = path.join(wranglerDir, 'bootstrap-d1.toml');

        fs.writeFileSync(sqlPath, result.sql, { encoding: 'utf-8', mode: 0o600 });
        fs.writeFileSync(
            cfgPath,
            [
                'name = "chorisma-api-prod"',
                'compatibility_date = "2026-01-01"',
                '',
                '[[d1_databases]]',
                'binding = "DB"',
                'database_name = "chorisma-db-prod"',
                `database_id = "${prodD1Id}"`,
                '',
            ].join('\n'),
            { encoding: 'utf-8', mode: 0o600 },
        );

        console.log('\n✅ Bootstrap-Dateien lokal unter apps/api/.wrangler/ (im .gitignore) erzeugt.');
        console.log('\n1) Einmalig gegen Production D1 ausführen und Dateien sofort wieder löschen:');
        console.log(
            '   cd apps/api && npx wrangler d1 execute chorisma-db-prod --config .wrangler/bootstrap-d1.toml --remote --file=.wrangler/bootstrap-admin.sql && rm -f .wrangler/bootstrap-admin.sql .wrangler/bootstrap-d1.toml',
        );
        console.log('\n2) Danach diesen persönlichen Einmal-Link im Browser öffnen und dein Passwort festlegen:');
        console.log(`   ${result.inviteUrl}`);
        console.log(
            `   (Gültig bis: ${result.expiresAt.toLocaleString('de-DE')})\n`,
        );
    } finally {
        rl.close();
    }
}

const isDirectExecution =
    process.argv[1] !== undefined &&
    path.resolve(process.argv[1]) ===
        path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
    runCli().catch((err) => {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    });
}
