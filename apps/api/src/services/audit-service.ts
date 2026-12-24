import { desc } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import { auditLogs } from '../db/schema.js';
import type { AuthContextUser } from '../env.js';

export type AuditActor = Pick<AuthContextUser, 'id' | 'email' | 'role'> | null;

export interface AuditEventInput {
    actor: AuditActor;
    action: string;
    targetType: string;
    targetId?: string | null;
    summary: string;
    createdAt?: Date;
}

/**
 * Erstellt ein Drizzle-Insert-Statement für das append-only Security Audit Log,
 * das direkt in `runAtomicBatch` mit Fachoperationen gebündelt werden kann.
 * Wichtig: Niemals Passwörter, Tokens oder vollständige PII-Payloads loggen!
 */
export function buildAuditLogInsert(db: AppDb, input: AuditEventInput) {
    return db.insert(auditLogs).values({
        id: crypto.randomUUID(),
        actorUserId: input.actor?.id ?? null,
        actorEmail: input.actor?.email ?? null,
        actorRole: input.actor?.role ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        summary: input.summary.slice(0, 500),
        createdAt: input.createdAt ?? new Date(),
    });
}

export async function recordAuditEvent(
    db: AppDb,
    input: AuditEventInput,
): Promise<void> {
    await buildAuditLogInsert(db, input);
}

export async function listAuditLogs(db: AppDb, limit = 150) {
    const safeLimit = Math.min(Math.max(limit, 1), 300);
    const rows = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(safeLimit);

    return rows.map((row) => ({
        id: row.id,
        actorUserId: row.actorUserId,
        actorEmail: row.actorEmail,
        actorRole: row.actorRole,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        summary: row.summary,
        createdAt: row.createdAt.getTime(),
    }));
}
