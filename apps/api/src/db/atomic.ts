import type { BatchItem } from 'drizzle-orm/batch';
import type { AppDb } from './index.js';

type D1BatchCapable = {
    batch: (queries: readonly [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]) => Promise<unknown>;
};

type BetterSqliteTxCapable = {
    transaction: <T>(fn: () => T) => T;
};

/**
 * Führt mehrere Drizzle-Schreibstatements atomar aus:
 * - Auf Cloudflare D1 über natives `db.batch([...])` (eine atomare SQLite-Transaktion).
 * - In Vitest (`better-sqlite3`) über `db.transaction(...)` (synchron atomar).
 */
export async function runAtomicBatch(
    db: AppDb,
    statements: readonly [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]],
): Promise<void> {
    const candidate = db as unknown as Partial<D1BatchCapable & BetterSqliteTxCapable>;

    if (typeof candidate.batch === 'function') {
        await candidate.batch(statements);
        return;
    }

    if (typeof candidate.transaction === 'function') {
        candidate.transaction(() => {
            for (const stmt of statements) {
                const runnable = stmt as unknown as { run?: () => unknown };
                if (typeof runnable.run === 'function') {
                    runnable.run();
                }
            }
        });
        return;
    }

    for (const stmt of statements) {
        await stmt;
    }
}
