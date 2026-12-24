import { and, eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type {
    ChangeMemberStatus,
    PromoteTrial,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { runAtomicBatch } from '../db/atomic.js';
import {
    duesAssessments,
    members,
    memberStatusHistory,
    session,
    user,
} from '../db/schema.js';
import type { AuthContextUser, Env } from '../env.js';
import {
    computeAmountDueCents,
    createInvitationForMember,
    ensureDuesSettingsForYear,
    getNextMemberNumber,
    normalizeNullable,
    todayIsoDate,
} from '../lib/member-helpers.js';
import { buildAuditLogInsert, recordAuditEvent } from './audit-service.js';

export class DomainError extends Error {
    constructor(
        message: string,
        public readonly status: 400 | 403 | 404 | 409 = 400,
    ) {
        super(message);
        this.name = 'DomainError';
    }
}

/**
 * Domain-Service für die 1-Klick-Vollaufnahme eines Schnupperers:
 * vergibt M-XXX-Nummer, setzt Status auf `active`, legt Beitrags-Sollstellung an,
 * protokolliert Historie & Audit-Log atomar und verschickt optional eine Einladung.
 */
export async function promoteTrialMember(
    db: AppDb,
    env: Env,
    actor: AuthContextUser,
    memberId: string,
    input: PromoteTrial,
) {
    const [trial] = await db
        .select()
        .from(members)
        .where(eq(members.id, memberId))
        .limit(1);

    if (!trial) {
        throw new DomainError('Schnupperer nicht gefunden.', 404);
    }
    if (
        trial.status !== 'trial' &&
        trial.status !== 'trial_form_open' &&
        trial.status !== 'trial_declined'
    ) {
        throw new DomainError(
            'Diese Person ist bereits reguläres Mitglied.',
            400,
        );
    }

    const now = new Date();
    const joinedAt = input.joinedAt ?? todayIsoDate(now);
    const targetYear = input.year ?? Number.parseInt(joinedAt.slice(0, 4), 10);
    const memberNumber = trial.memberNumber ?? (await getNextMemberNumber(db));

    const settings = await ensureDuesSettingsForYear(db, targetYear);
    const amountDueCents = computeAmountDueCents(
        'active',
        input.tariff,
        settings,
    );

    const [existingAssessment] = await db
        .select({ id: duesAssessments.id })
        .from(duesAssessments)
        .where(
            and(
                eq(duesAssessments.memberId, memberId),
                eq(duesAssessments.year, targetYear),
            ),
        )
        .limit(1);

    const statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
        db
            .update(members)
            .set({
                memberNumber,
                status: 'active',
                joinedAt,
                voiceGroup:
                    input.voiceGroup !== undefined
                        ? input.voiceGroup
                        : trial.voiceGroup,
                tariff: input.tariff,
                paymentInterval: input.paymentInterval,
                updatedAt: now,
            })
            .where(eq(members.id, memberId)),
        db.insert(memberStatusHistory).values({
            id: crypto.randomUUID(),
            memberId,
            fromStatus: trial.status,
            toStatus: 'active',
            effectiveDate: joinedAt,
            reason: `Vollaufnahme (${memberNumber})`,
            changedByUserId: actor.id,
            createdAt: now,
        }),
        buildAuditLogInsert(db, {
            actor,
            action: 'member.promoted',
            targetType: 'member',
            targetId: memberId,
            summary: `Schnupperer ${memberNumber} als aktives Mitglied aufgenommen (Beitragsjahr ${targetYear})`,
            createdAt: now,
        }),
    ];

    if (!existingAssessment) {
        statements.push(
            db.insert(duesAssessments).values({
                id: crypto.randomUUID(),
                memberId,
                year: targetYear,
                tariff: input.tariff,
                amountDueCents,
                notes: `Aufnahme ${joinedAt}`,
                createdAt: now,
                updatedAt: now,
            }),
        );
    }

    await runAtomicBatch(db, statements);

    let invitation: { id: string; inviteUrl: string; expiresAt: number } | null =
        null;
    if (input.createInvite && trial.email) {
        const created = await createInvitationForMember(db, env, {
            memberId,
            email: trial.email,
            firstName: trial.firstName,
            role: input.inviteRole,
            invitedByUserId: actor.id,
        });
        await recordAuditEvent(db, {
            actor,
            action: 'invitation.created',
            targetType: 'invitation',
            targetId: created.id,
            summary: `Einladung mit Rolle "${input.inviteRole}" bei Vollaufnahme von ${memberNumber} erstellt`,
        });
        invitation = {
            id: created.id,
            inviteUrl: created.inviteUrl,
            expiresAt: created.expiresAt,
        };
    }

    return {
        memberId,
        memberNumber,
        year: targetYear,
        amountDueCents,
        invitation,
    };
}

/**
 * Domain-Service für Mitglieder-Statuswechsel inkl. sofortiger Account-Sperre
 * und Session-Widerruf bei Austritt (`left`), Status-Historie und Audit-Log.
 */
export async function changeMemberStatus(
    db: AppDb,
    actor: AuthContextUser | null,
    memberId: string,
    input: ChangeMemberStatus,
) {
    const [existing] = await db
        .select()
        .from(members)
        .where(eq(members.id, memberId))
        .limit(1);

    if (!existing) {
        throw new DomainError('Mitglied nicht gefunden.', 404);
    }

    const now = new Date();
    const effectiveDate = input.effectiveDate ?? todayIsoDate(now);
    const toStatus = input.toStatus;

    const updates: Partial<typeof members.$inferInsert> = {
        status: toStatus,
        updatedAt: now,
    };

    if (toStatus === 'left') {
        updates.leftAt = effectiveDate;
    } else if (existing.status === 'left') {
        updates.leftAt = null;
    }

    if (toStatus === 'active' && !existing.memberNumber) {
        updates.memberNumber = await getNextMemberNumber(db);
        updates.joinedAt = existing.joinedAt ?? effectiveDate;
    }

    const [linkedUser] = await db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.memberId, memberId))
        .limit(1);

    const memberRef = existing.memberNumber ?? memberId.slice(0, 8);
    const statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
        db.update(members).set(updates).where(eq(members.id, memberId)),
        db.insert(memberStatusHistory).values({
            id: crypto.randomUUID(),
            memberId,
            fromStatus: existing.status,
            toStatus,
            effectiveDate,
            reason: normalizeNullable(input.reason),
            changedByUserId: actor?.id ?? null,
            createdAt: now,
        }),
        buildAuditLogInsert(db, {
            actor,
            action: 'member.status_changed',
            targetType: 'member',
            targetId: memberId,
            summary: `Status von ${memberRef}: ${existing.status} -> ${toStatus} (ab ${effectiveDate})${toStatus === 'left' && linkedUser ? ' inkl. Account-Sperre' : ''}`,
            createdAt: now,
        }),
    ];

    if (linkedUser) {
        if (toStatus === 'left') {
            statements.push(
                db
                    .update(user)
                    .set({
                        banned: true,
                        banReason: `Austritt zum ${effectiveDate}`,
                        updatedAt: now,
                    })
                    .where(eq(user.id, linkedUser.id)),
                db.delete(session).where(eq(session.userId, linkedUser.id)),
            );
        } else if (existing.status === 'left') {
            statements.push(
                db
                    .update(user)
                    .set({
                        banned: false,
                        banReason: null,
                        updatedAt: now,
                    })
                    .where(eq(user.id, linkedUser.id)),
            );
        }
    }

    await runAtomicBatch(db, statements);

    return { status: toStatus, effectiveDate };
}
