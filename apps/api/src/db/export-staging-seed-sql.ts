import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { schema } from './schema.js';
import {
    assertSeedAllowed,
    DEV_INVITE_TOKEN,
    resolveSeedPassword,
    seedDatabase,
    type SeedDatabaseOptions,
} from './seed.js';

const DELETE_ORDER = [
    'rate_limit_buckets',
    'app_error_logs',
    'audit_logs',
    'news_comments',
    'news_attachments',
    'news_posts',
    'birthday_gifts',
    'dues_payments',
    'dues_assessments',
    'dues_settings',
    'rehearsal_attendance',
    'rehearsals',
    'member_status_history',
    'invitations',
    'session',
    'account',
    'verification',
    'user',
    'members',
] as const;

const INSERT_ORDER = [
    'members',
    'user',
    'account',
    'verification',
    'session',
    'invitations',
    'member_status_history',
    'rehearsals',
    'rehearsal_attendance',
    'dues_settings',
    'dues_assessments',
    'dues_payments',
    'birthday_gifts',
    'news_posts',
    'news_attachments',
    'news_comments',
    'audit_logs',
] as const;

function sqlLiteral(value: unknown): string {
    if (value === null || value === undefined) return 'NULL';
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return 'NULL';
        return String(value);
    }
    if (typeof value === 'boolean') return value ? '1' : '0';
    const str = String(value).replace(/'/g, "''");
    return `'${str}'`;
}

function applyMigrationsToSqlite(sqlite: Database.Database): void {
    const __filename = fileURLToPath(import.meta.url);
    const migrationsDir = path.resolve(path.dirname(__filename), '../../drizzle');
    const sqlFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

    for (const file of sqlFiles) {
        const sqlContent = fs.readFileSync(
            path.join(migrationsDir, file),
            'utf-8',
        );
        const statements = sqlContent
            .split('--> statement-breakpoint')
            .map((s) => s.trim())
            .filter(Boolean);
        for (const stmt of statements) {
            sqlite.exec(stmt);
        }
    }
}

/**
 * Erzeugt aus der zentralen `seedDatabase()`-Quelle eine D1-kompatible SQL-Datei
 * (ohne BEGIN/COMMIT, da Cloudflare D1 --file eigene Batches verwendet).
 */
export async function generateFantasySeedSql(
    options: SeedDatabaseOptions = {},
): Promise<string> {
    const sqlite = new Database(':memory:');
    sqlite.pragma('foreign_keys = ON');

    try {
        applyMigrationsToSqlite(sqlite);
        const db = drizzle(sqlite, { schema });
        await seedDatabase(db, new Date(), options);

        const lines: string[] = [
            '-- CHORisma Leipzig e.V. – Fantasiedaten-Seed (NUR Local/Staging, niemals Production!)',
        ];

        for (const table of DELETE_ORDER) {
            lines.push(`DELETE FROM "${table}";`);
        }

        for (const table of INSERT_ORDER) {
            const rows = sqlite
                .prepare(`SELECT * FROM "${table}"`)
                .all() as Record<string, unknown>[];

            for (const row of rows) {
                const cols = Object.keys(row);
                const colSql = cols.map((c) => `"${c}"`).join(', ');
                const valSql = cols.map((c) => sqlLiteral(row[c])).join(', ');
                lines.push(`INSERT INTO "${table}" (${colSql}) VALUES (${valSql});`);
            }
        }

        return `${lines.join('\n')}\n`;
    } finally {
        sqlite.close();
    }
}

async function runCli(): Promise<void> {
    // Harte Schutzregel (AGENTS.md §4.1)
    const env = {
        APP_ENV: process.env.APP_ENV,
        ALLOW_SEED: process.env.ALLOW_SEED,
        SEED_PASSWORD: process.env.SEED_PASSWORD,
    };
    assertSeedAllowed(env);

    if (env.APP_ENV !== 'staging' && env.APP_ENV !== 'local') {
        throw new Error(
            `ABBRUCH: Staging-SQL-Export nur für APP_ENV="staging" oder "local" erlaubt (erhalten: "${env.APP_ENV ?? ''}").`,
        );
    }

    const seedPassword = resolveSeedPassword(env);
    // In Staging niemals das öffentliche DEV_INVITE_TOKEN aus dem Repo verwenden
    const inviteToken =
        env.APP_ENV === 'staging'
            ? crypto.randomBytes(24).toString('base64url')
            : DEV_INVITE_TOKEN;

    const outArg = process.argv[2] ?? '.wrangler/staging-seed.sql';
    const outPath = path.resolve(process.cwd(), outArg);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    const sql = await generateFantasySeedSql({ seedPassword, inviteToken });
    if (fs.existsSync(outPath)) {
        fs.unlinkSync(outPath);
    }
    fs.writeFileSync(outPath, sql, { encoding: 'utf-8', mode: 0o600 });
    fs.chmodSync(outPath, 0o600);
    console.log(
        `Staging-Seed-SQL erfolgreich erzeugt: ${outPath} (${sql.split('\n').length} Zeilen)`,
    );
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
