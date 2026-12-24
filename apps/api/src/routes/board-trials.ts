import { Hono } from 'hono';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
    CreateTrialSchema,
    hasPermission,
    PromoteTrialSchema,
    UpdateTrialSchema,
} from '@chorisma/shared';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppDb } from '../db/index.js';
import { runAtomicBatch } from '../db/atomic.js';
import {
    duesAssessments,
    members,
    memberStatusHistory,
    rehearsalAttendance,
    rehearsals,
} from '../db/schema.js';
import type { AppBindings } from '../env.js';
import {
    computeAmountDueCents,
    createInvitationForMember,
    ensureDuesSettingsForYear,
    getNextMemberNumber,
    normalizeNullable,
    todayIsoDate,
} from '../lib/member-helpers.js';

export function createBoardTrialRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    /**
     * GET /api/board/trials
     * Listet alle Schnupperer inkl. automatischer Zählung der 1.–4. besuchten Probe.
     */
    router.get('/', async (c) => {
        const db = getDb(c);

        const trialMembers = await db
            .select()
            .from(members)
            .where(
                inArray(members.status, [
                    'trial',
                    'trial_form_open',
                    'trial_declined',
                ]),
            )
            .orderBy(asc(members.lastName), asc(members.firstName));

        const trialIds = trialMembers.map((m) => m.id);
        const attendanceByMember = new Map<string, string[]>();

        if (trialIds.length > 0) {
            const attendedRows = await db
                .select({
                    memberId: rehearsalAttendance.memberId,
                    rehearsalDate: rehearsals.rehearsalDate,
                })
                .from(rehearsalAttendance)
                .innerJoin(
                    rehearsals,
                    eq(rehearsalAttendance.rehearsalId, rehearsals.id),
                )
                .where(
                    and(
                        inArray(rehearsalAttendance.memberId, trialIds),
                        isNotNull(rehearsalAttendance.checkedInAt),
                    ),
                )
                .orderBy(asc(rehearsals.rehearsalDate));

            for (const row of attendedRows) {
                const list = attendanceByMember.get(row.memberId) ?? [];
                list.push(row.rehearsalDate);
                attendanceByMember.set(row.memberId, list);
            }
        }

        return c.json({
            trials: trialMembers.map((m) => {
                const dates = attendanceByMember.get(m.id) ?? [];
                return {
                    id: m.id,
                    status: m.status,
                    firstName: m.firstName,
                    lastName: m.lastName,
                    nameTag: m.nameTag,
                    voiceGroup: m.voiceGroup,
                    email: m.email,
                    phone: m.phone,
                    notes: m.notes,
                    attendedCount: dates.length,
                    attendedDates: dates,
                    createdAt: m.createdAt.getTime(),
                };
            }),
        });
    });

    router.post('/', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = CreateTrialSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Schnupperer-Daten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const now = new Date();
        const id = crypto.randomUUID();
        const email = normalizeNullable(parsed.data.email)?.toLowerCase() ?? null;

        await db.insert(members).values({
            id,
            memberNumber: null,
            status: 'trial',
            firstName: parsed.data.firstName.trim(),
            lastName: parsed.data.lastName.trim(),
            nameTag:
                normalizeNullable(parsed.data.nameTag) ??
                parsed.data.firstName.trim(),
            voiceGroup: parsed.data.voiceGroup ?? null,
            email,
            phone: normalizeNullable(parsed.data.phone),
            tariff: 'full',
            paymentInterval: 'none',
            notes: normalizeNullable(parsed.data.notes),
            createdAt: now,
            updatedAt: now,
        });

        await db.insert(memberStatusHistory).values({
            id: crypto.randomUUID(),
            memberId: id,
            fromStatus: null,
            toStatus: 'trial',
            effectiveDate: todayIsoDate(now),
            reason: 'Als Schnupperer angelegt',
            changedByUserId: currentUser?.id ?? null,
            createdAt: now,
        });

        return c.json({ ok: true, id }, 201);
    });

    router.patch('/:id', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        const id = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = UpdateTrialSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                { error: 'Ungültige Daten.', details: parsed.error.flatten() },
                400,
            );
        }

        const [existing] = await db
            .select()
            .from(members)
            .where(eq(members.id, id))
            .limit(1);

        if (!existing) {
            return c.json({ error: 'Schnupperer nicht gefunden.' }, 404);
        }

        const now = new Date();
        const updates: Partial<typeof members.$inferInsert> = {
            updatedAt: now,
        };
        if (parsed.data.status !== undefined) updates.status = parsed.data.status;
        if (parsed.data.voiceGroup !== undefined)
            updates.voiceGroup = parsed.data.voiceGroup;
        if (parsed.data.email !== undefined)
            updates.email = normalizeNullable(parsed.data.email)?.toLowerCase() ?? null;
        if (parsed.data.phone !== undefined)
            updates.phone = normalizeNullable(parsed.data.phone);
        if (parsed.data.notes !== undefined)
            updates.notes = normalizeNullable(parsed.data.notes);

        await db.update(members).set(updates).where(eq(members.id, id));

        if (parsed.data.status && parsed.data.status !== existing.status) {
            await db.insert(memberStatusHistory).values({
                id: crypto.randomUUID(),
                memberId: id,
                fromStatus: existing.status,
                toStatus: parsed.data.status,
                effectiveDate: todayIsoDate(now),
                reason: 'Schnupper-Status aktualisiert',
                changedByUserId: currentUser?.id ?? null,
                createdAt: now,
            });
        }

        return c.json({ ok: true });
    });

    /**
     * POST /api/board/trials/:id/promote
     * 1-Klick-Vollaufnahme: vergibt nächste M-XXX-ID, setzt active,
     * legt Beitragsjahr an und erstellt optional direkt einen Einladungslink.
     */
    router.post('/:id/promote', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const id = c.req.param('id');
        const body = await c.req.json().catch(() => ({}));
        const parsed = PromoteTrialSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Aufnahmedaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        if (
            parsed.data.createInvite &&
            parsed.data.inviteRole === 'admin' &&
            !hasPermission(currentUser.role, 'admin:manage_roles')
        ) {
            return c.json(
                { error: 'Nur Admins dürfen Admin-Einladungen vergeben.' },
                403,
            );
        }

        const [trial] = await db
            .select()
            .from(members)
            .where(eq(members.id, id))
            .limit(1);

        if (!trial) {
            return c.json({ error: 'Schnupperer nicht gefunden.' }, 404);
        }
        if (
            trial.status !== 'trial' &&
            trial.status !== 'trial_form_open' &&
            trial.status !== 'trial_declined'
        ) {
            return c.json(
                { error: 'Diese Person ist bereits reguläres Mitglied.' },
                400,
            );
        }

        const now = new Date();
        const joinedAt = parsed.data.joinedAt ?? todayIsoDate(now);
        const targetYear = parsed.data.year ?? Number.parseInt(joinedAt.slice(0, 4), 10);
        const memberNumber = trial.memberNumber ?? (await getNextMemberNumber(db));

        // Beitragssatz für das Zieljahr sicherstellen & bestehende Sollstellung prüfen
        const settings = await ensureDuesSettingsForYear(db, targetYear);
        const amountDueCents = computeAmountDueCents(
            'active',
            parsed.data.tariff,
            settings,
        );

        const [existingAssessment] = await db
            .select({ id: duesAssessments.id })
            .from(duesAssessments)
            .where(
                and(
                    eq(duesAssessments.memberId, id),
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
                        parsed.data.voiceGroup !== undefined
                            ? parsed.data.voiceGroup
                            : trial.voiceGroup,
                    tariff: parsed.data.tariff,
                    paymentInterval: parsed.data.paymentInterval,
                    updatedAt: now,
                })
                .where(eq(members.id, id)),
            db.insert(memberStatusHistory).values({
                id: crypto.randomUUID(),
                memberId: id,
                fromStatus: trial.status,
                toStatus: 'active',
                effectiveDate: joinedAt,
                reason: `Vollaufnahme (${memberNumber})`,
                changedByUserId: currentUser.id,
                createdAt: now,
            }),
        ];

        if (!existingAssessment) {
            statements.push(
                db.insert(duesAssessments).values({
                    id: crypto.randomUUID(),
                    memberId: id,
                    year: targetYear,
                    tariff: parsed.data.tariff,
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
        if (parsed.data.createInvite && trial.email) {
            const created = await createInvitationForMember(db, c.env, {
                memberId: id,
                email: trial.email,
                firstName: trial.firstName,
                role: parsed.data.inviteRole,
                invitedByUserId: currentUser.id,
            });
            invitation = {
                id: created.id,
                inviteUrl: created.inviteUrl,
                expiresAt: created.expiresAt,
            };
        }

        return c.json({
            ok: true,
            memberId: id,
            memberNumber,
            year: targetYear,
            amountDueCents,
            invitation,
        });
    });

    return router;
}
