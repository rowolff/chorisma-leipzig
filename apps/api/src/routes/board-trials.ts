import { Hono } from 'hono';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
    CreateTrialSchema,
    hasPermission,
    PromoteTrialSchema,
    UpdateTrialSchema,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import {
    members,
    memberStatusHistory,
    rehearsalAttendance,
    rehearsals,
} from '../db/schema.js';
import type { AppBindings } from '../env.js';
import {
    normalizeNullable,
    todayIsoDate,
} from '../lib/member-helpers.js';
import {
    DomainError,
    promoteTrialMember,
    updateMemberMasterData,
} from '../services/member-service.js';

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
        if (
            existing.status !== 'trial' &&
            existing.status !== 'trial_form_open' &&
            existing.status !== 'trial_declined'
        ) {
            return c.json(
                { error: 'Diese Person ist kein Schnupperer.' },
                400,
            );
        }

        const hasMasterDataUpdate =
            parsed.data.voiceGroup !== undefined ||
            parsed.data.email !== undefined ||
            parsed.data.phone !== undefined ||
            parsed.data.notes !== undefined;

        if (hasMasterDataUpdate) {
            try {
                await updateMemberMasterData(
                    db,
                    currentUser,
                    id,
                    {
                        voiceGroup: parsed.data.voiceGroup,
                        email: parsed.data.email,
                        phone: parsed.data.phone,
                        notes: parsed.data.notes,
                    },
                    c.get('sessionId'),
                );
            } catch (err) {
                if (err instanceof DomainError) {
                    return c.json({ error: err.message }, err.status);
                }
                throw err;
            }
        }

        if (parsed.data.status && parsed.data.status !== existing.status) {
            const now = new Date();
            await db
                .update(members)
                .set({ status: parsed.data.status, updatedAt: now })
                .where(eq(members.id, id));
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

        try {
            const result = await promoteTrialMember(
                db,
                c.env,
                currentUser,
                id,
                parsed.data,
            );
            return c.json({ ok: true, ...result });
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    return router;
}
