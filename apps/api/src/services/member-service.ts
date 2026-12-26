import { and, eq, gt, isNull, like, ne } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import {
    hasPermission,
    type ChangeMemberStatus,
    type PromoteTrial,
    type UpdateMemberBoard,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { runAtomicBatch } from '../db/atomic.js';
import {
    duesAssessments,
    invitations,
    members,
    memberStatusHistory,
    session,
    user,
    verification,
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

/**
 * Domain-Service für Stammdaten-Änderungen durch Vereinsleitung / Admin.
 * Synchronisiert Namens- und Login-E-Mail-Änderungen atomar mit dem verknüpften
 * Better-Auth-Account (`user`), schützt Login-E-Mail-Änderungen auf Admin-Ebene,
 * widerruft bei Login-E-Mail-Wechsel bestehende Sitzungen (Passwort bleibt erhalten)
 * und widerruft offene Einladungen bei E-Mail-Korrektur vor Account-Erstellung.
 */
export async function updateMemberMasterData(
    db: AppDb,
    actor: AuthContextUser | null,
    memberId: string,
    input: UpdateMemberBoard,
    currentSessionId?: string | null,
): Promise<{
    loginEmailUpdated: boolean;
    sessionsRevoked: boolean;
    invitationsRevoked: boolean;
}> {
    const [existing] = await db
        .select()
        .from(members)
        .where(eq(members.id, memberId))
        .limit(1);

    if (!existing) {
        throw new DomainError('Mitglied nicht gefunden.', 404);
    }

    const [linkedUser] = await db
        .select({
            id: user.id,
            email: user.email,
            name: user.name,
        })
        .from(user)
        .where(eq(user.memberId, memberId))
        .limit(1);

    const now = new Date();
    const updates: Partial<typeof members.$inferInsert> = {
        updatedAt: now,
    };

    const nextFirstName =
        input.firstName !== undefined ? input.firstName.trim() : existing.firstName;
    const nextLastName =
        input.lastName !== undefined ? input.lastName.trim() : existing.lastName;
    const nextEmail =
        input.email !== undefined
            ? (normalizeNullable(input.email)?.toLowerCase() ?? null)
            : (existing.email?.toLowerCase() ?? null);

    const existingMemberEmail = existing.email?.toLowerCase() ?? null;
    const memberEmailChanged =
        input.email !== undefined && nextEmail !== existingMemberEmail;
    const loginEmailChanged = Boolean(
        linkedUser &&
            input.email !== undefined &&
            nextEmail !== linkedUser.email.toLowerCase(),
    );

    if (loginEmailChanged) {
        if (!actor || !hasPermission(actor.role, 'admin:manage_roles')) {
            throw new DomainError(
                'Die Login-E-Mail eines aktiven App-Zugangs darf nur von Admins geändert werden.',
                403,
            );
        }
        if (!nextEmail) {
            throw new DomainError(
                'Die E-Mail-Adresse eines aktiven App-Zugangs darf nicht entfernt werden.',
                400,
            );
        }
    }

    if ((memberEmailChanged || loginEmailChanged) && nextEmail) {
        const [duplicateMember] = await db
            .select({ id: members.id })
            .from(members)
            .where(and(eq(members.email, nextEmail), ne(members.id, memberId)))
            .limit(1);

        if (duplicateMember) {
            throw new DomainError(
                'Diese E-Mail-Adresse wird bereits von einem anderen Mitglied verwendet.',
                409,
            );
        }

        const userConflictCondition = linkedUser
            ? and(eq(user.email, nextEmail), ne(user.id, linkedUser.id))
            : eq(user.email, nextEmail);

        const [duplicateUser] = await db
            .select({ id: user.id })
            .from(user)
            .where(userConflictCondition)
            .limit(1);

        if (duplicateUser) {
            throw new DomainError(
                'Diese E-Mail-Adresse ist bereits mit einem anderen App-Zugang verknüpft.',
                409,
            );
        }
    }

    if (input.firstName !== undefined) updates.firstName = nextFirstName;
    if (input.lastName !== undefined) updates.lastName = nextLastName;
    if (input.nameTag !== undefined) updates.nameTag = normalizeNullable(input.nameTag);
    if (input.voiceGroup !== undefined) updates.voiceGroup = input.voiceGroup;
    if (input.email !== undefined) updates.email = nextEmail;
    if (input.phone !== undefined) updates.phone = normalizeNullable(input.phone);
    if (input.address !== undefined) updates.address = normalizeNullable(input.address);
    if (input.birthday !== undefined) updates.birthday = normalizeNullable(input.birthday);
    if (input.chocolateWish !== undefined)
        updates.chocolateWish = normalizeNullable(input.chocolateWish);
    if (input.photoConsent !== undefined) updates.photoConsent = input.photoConsent;
    if (input.tariff !== undefined) updates.tariff = input.tariff;
    if (input.paymentInterval !== undefined)
        updates.paymentInterval = input.paymentInterval;
    if (input.joinedAt !== undefined) updates.joinedAt = normalizeNullable(input.joinedAt);
    if (input.leftAt !== undefined) updates.leftAt = normalizeNullable(input.leftAt);
    if (input.notes !== undefined) updates.notes = normalizeNullable(input.notes);

    const changedParts: string[] = [];
    if (nextFirstName !== existing.firstName || nextLastName !== existing.lastName) {
        changedParts.push('Name');
    }
    if (loginEmailChanged) {
        changedParts.push('Login-E-Mail (Sessions widerrufen)');
    } else if (memberEmailChanged) {
        changedParts.push('E-Mail');
    }
    if (input.joinedAt !== undefined && normalizeNullable(input.joinedAt) !== existing.joinedAt) {
        changedParts.push('Eintrittsdatum');
    }

    const memberRef = existing.memberNumber ?? memberId.slice(0, 8);
    const detailSuffix =
        changedParts.length > 0 ? ` (${changedParts.join(', ')})` : '';

    const statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
        db.update(members).set(updates).where(eq(members.id, memberId)),
        buildAuditLogInsert(db, {
            actor,
            action: loginEmailChanged ? 'member.login_email_changed' : 'member.updated',
            targetType: 'member',
            targetId: memberId,
            summary: `Stammdaten von ${memberRef} bearbeitet${detailSuffix}`,
            createdAt: now,
        }),
    ];

    let hasOpenInvitation = false;
    if (memberEmailChanged || loginEmailChanged) {
        const [openInvite] = await db
            .select({ id: invitations.id })
            .from(invitations)
            .where(
                and(
                    eq(invitations.memberId, memberId),
                    isNull(invitations.acceptedAt),
                    isNull(invitations.revokedAt),
                    gt(invitations.expiresAt, now),
                ),
            )
            .limit(1);
        hasOpenInvitation = Boolean(openInvite);
    }

    if (linkedUser) {
        const nameFieldsRequested =
            input.firstName !== undefined || input.lastName !== undefined;
        const nextFullName = `${nextFirstName} ${nextLastName}`.trim();
        const nameChanged =
            nameFieldsRequested && nextFullName !== linkedUser.name;

        if (nameChanged || loginEmailChanged) {
            const userUpdates: Partial<typeof user.$inferInsert> = {
                updatedAt: now,
            };
            if (nameChanged) {
                userUpdates.name = nextFullName;
            }
            if (loginEmailChanged && nextEmail) {
                userUpdates.email = nextEmail;
            }
            statements.push(
                db
                    .update(user)
                    .set(userUpdates)
                    .where(eq(user.id, linkedUser.id)),
            );
        }

        if (loginEmailChanged) {
            // Bei Änderung der eigenen Admin-E-Mail die aktuelle Sitzung beibehalten,
            // bei anderen Accounts alle aktiven Sitzungen widerrufen.
            const revokeCondition =
                actor && linkedUser.id === actor.id && currentSessionId
                    ? and(
                          eq(session.userId, linkedUser.id),
                          ne(session.id, currentSessionId),
                      )
                    : eq(session.userId, linkedUser.id);
            statements.push(
                db.delete(session).where(revokeCondition),
                // Vorherige Passwort-Reset-Links an das alte Postfach ungültig machen
                db
                    .delete(verification)
                    .where(
                        and(
                            like(verification.identifier, 'reset-password:%'),
                            eq(verification.value, linkedUser.id),
                        ),
                    ),
            );
        }
    }

    if (memberEmailChanged || loginEmailChanged) {
        // Alle noch offenen, nicht abgelaufenen Einladungen für die alte E-Mail-Adresse widerrufen
        statements.push(
            db
                .update(invitations)
                .set({ revokedAt: now })
                .where(
                    and(
                        eq(invitations.memberId, memberId),
                        isNull(invitations.acceptedAt),
                        isNull(invitations.revokedAt),
                        gt(invitations.expiresAt, now),
                    ),
                ),
        );
    }

    await runAtomicBatch(db, statements);

    return {
        loginEmailUpdated: loginEmailChanged,
        sessionsRevoked: loginEmailChanged,
        invitationsRevoked: hasOpenInvitation,
    };
}
