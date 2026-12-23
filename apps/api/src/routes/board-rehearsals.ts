import { Hono } from 'hono';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
    GenerateRehearsalsSchema,
    ManualCheckinSchema,
    UpdateRehearsalBoardSchema,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { members, rehearsalAttendance, rehearsals } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { generateSecureToken } from '../lib/crypto.js';
import { normalizeNullable } from '../lib/member-helpers.js';

function parseIsoDateUtc(iso: string): Date {
    const [y, m, d] = iso.split('-').map((n) => Number.parseInt(n, 10));
    return new Date(Date.UTC(y!, m! - 1, d!));
}

function formatUtcDateIso(date: Date): string {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function buildCheckinWindow(
    isoDate: string,
    startTime: string,
    endTime: string,
): { opensAt: Date; closesAt: Date } {
    const [y, m, d] = isoDate.split('-').map((n) => Number.parseInt(n, 10));
    const [sh, sm] = startTime.split(':').map((n) => Number.parseInt(n, 10));
    const [eh, em] = endTime.split(':').map((n) => Number.parseInt(n, 10));

    // Standard-Fenster: 45 Min vor Probenbeginn bis 30 Min nach Probenende
    const start = new Date(y!, m! - 1, d!, sh!, sm!, 0);
    const end = new Date(y!, m! - 1, d!, eh!, em!, 0);
    return {
        opensAt: new Date(start.getTime() - 45 * 60 * 1000),
        closesAt: new Date(end.getTime() + 30 * 60 * 1000),
    };
}

export function createBoardRehearsalRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const rows = await db
            .select()
            .from(rehearsals)
            .orderBy(desc(rehearsals.rehearsalDate))
            .limit(60);

        const allAttendance = await db
            .select({
                rehearsalId: rehearsalAttendance.rehearsalId,
                rsvpStatus: rehearsalAttendance.rsvpStatus,
                checkedInAt: rehearsalAttendance.checkedInAt,
            })
            .from(rehearsalAttendance);

        const statsMap = new Map<
            string,
            { present: number; excused: number; attendingRsvp: number }
        >();
        for (const a of allAttendance) {
            const entry = statsMap.get(a.rehearsalId) ?? {
                present: 0,
                excused: 0,
                attendingRsvp: 0,
            };
            if (a.checkedInAt) entry.present += 1;
            if (a.rsvpStatus === 'excused') entry.excused += 1;
            if (a.rsvpStatus === 'attending') entry.attendingRsvp += 1;
            statsMap.set(a.rehearsalId, entry);
        }

        const appUrl = c.env.APP_URL.replace(/\/$/, '');
        return c.json({
            rehearsals: rows.map((r) => {
                const stats = statsMap.get(r.id) ?? {
                    present: 0,
                    excused: 0,
                    attendingRsvp: 0,
                };
                return {
                    id: r.id,
                    rehearsalDate: r.rehearsalDate,
                    startTime: r.startTime,
                    endTime: r.endTime,
                    title: r.title,
                    location: r.location,
                    status: r.status,
                    qrToken: r.qrToken,
                    checkinUrl: `${appUrl}/checkin?token=${r.qrToken}`,
                    checkinOpensAt: r.checkinOpensAt.getTime(),
                    checkinClosesAt: r.checkinClosesAt.getTime(),
                    notes: r.notes,
                    stats,
                };
            }),
        });
    });

    /**
     * POST /api/board/rehearsals/generate
     * Serien-Generator für Donnerstagsproben im Zeitraum fromDate..toDate.
     */
    router.post('/generate', async (c) => {
        const db = getDb(c);
        const body = await c.req.json().catch(() => null);
        const parsed = GenerateRehearsalsSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültiger Zeitraum oder Uhrzeit.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const { fromDate, toDate, startTime, endTime, location } = parsed.data;
        if (fromDate > toDate) {
            return c.json(
                { error: 'Das Startdatum muss vor dem Enddatum liegen.' },
                400,
            );
        }

        const cursor = parseIsoDateUtc(fromDate);
        const end = parseIsoDateUtc(toDate);
        const thursdays: string[] = [];

        while (cursor <= end && thursdays.length < 104) {
            if (cursor.getUTCDay() === 4) {
                thursdays.push(formatUtcDateIso(cursor));
            }
            cursor.setUTCDate(cursor.getUTCDate() + 1);
        }

        if (thursdays.length === 0) {
            return c.json({
                ok: true,
                createdCount: 0,
                skippedCount: 0,
                createdDates: [],
            });
        }

        const existingRows = await db
            .select({ rehearsalDate: rehearsals.rehearsalDate })
            .from(rehearsals)
            .where(inArray(rehearsals.rehearsalDate, thursdays));
        const existingSet = new Set(existingRows.map((r) => r.rehearsalDate));

        const now = new Date();
        const createdDates: string[] = [];

        for (const dateIso of thursdays) {
            if (existingSet.has(dateIso)) continue;
            const { opensAt, closesAt } = buildCheckinWindow(
                dateIso,
                startTime,
                endTime,
            );
            await db.insert(rehearsals).values({
                id: crypto.randomUUID(),
                rehearsalDate: dateIso,
                startTime,
                endTime,
                title: 'Donnerstagsprobe',
                location: normalizeNullable(location),
                status: 'scheduled',
                qrToken: `qr-${dateIso}-${generateSecureToken(12)}`,
                checkinOpensAt: opensAt,
                checkinClosesAt: closesAt,
                createdAt: now,
                updatedAt: now,
            });
            createdDates.push(dateIso);
        }

        return c.json(
            {
                ok: true,
                createdCount: createdDates.length,
                skippedCount: thursdays.length - createdDates.length,
                createdDates,
            },
            201,
        );
    });

    /**
     * GET /api/board/rehearsals/:id
     * Vorstands-Ansicht je Probe: Anwesend, Entschuldigt, Unentschuldigt gefehlt + Schnupperer.
     */
    router.get('/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');

        const [rehearsal] = await db
            .select()
            .from(rehearsals)
            .where(eq(rehearsals.id, id))
            .limit(1);

        if (!rehearsal) {
            return c.json({ error: 'Probe nicht gefunden.' }, 404);
        }

        const activeAndTrialMembers = await db
            .select({
                id: members.id,
                memberNumber: members.memberNumber,
                status: members.status,
                firstName: members.firstName,
                lastName: members.lastName,
                nameTag: members.nameTag,
                voiceGroup: members.voiceGroup,
            })
            .from(members)
            .where(
                inArray(members.status, [
                    'active',
                    'trial',
                    'trial_form_open',
                ]),
            )
            .orderBy(asc(members.voiceGroup), asc(members.lastName), asc(members.firstName));

        const attendanceRows = await db
            .select()
            .from(rehearsalAttendance)
            .where(eq(rehearsalAttendance.rehearsalId, id));

        const attendanceByMember = new Map(
            attendanceRows.map((row) => [row.memberId, row]),
        );

        // Automatische Schnupper-Probenzählung über alle Proben
        const trialIds = activeAndTrialMembers
            .filter((m) => m.status !== 'active')
            .map((m) => m.id);
        const trialTotalCountMap = new Map<string, number>();

        if (trialIds.length > 0) {
            const trialAttRows = await db
                .select({ memberId: rehearsalAttendance.memberId })
                .from(rehearsalAttendance)
                .where(
                    and(
                        inArray(rehearsalAttendance.memberId, trialIds),
                        isNotNull(rehearsalAttendance.checkedInAt),
                    ),
                );
            for (const row of trialAttRows) {
                trialTotalCountMap.set(
                    row.memberId,
                    (trialTotalCountMap.get(row.memberId) ?? 0) + 1,
                );
            }
        }

        const present: Array<{
            memberId: string;
            memberNumber: string | null;
            firstName: string;
            lastName: string;
            nameTag: string | null;
            voiceGroup: string | null;
            checkedInAt: number;
            checkinMethod: string | null;
            rsvpStatus: string;
        }> = [];
        const excused: Array<{
            memberId: string;
            memberNumber: string | null;
            firstName: string;
            lastName: string;
            nameTag: string | null;
            voiceGroup: string | null;
            rsvpNote: string | null;
            rsvpUpdatedAt: number | null;
        }> = [];
        const unexcused: Array<{
            memberId: string;
            memberNumber: string | null;
            firstName: string;
            lastName: string;
            nameTag: string | null;
            voiceGroup: string | null;
            rsvpStatus: string;
        }> = [];
        const trials: Array<{
            memberId: string;
            status: string;
            firstName: string;
            lastName: string;
            voiceGroup: string | null;
            checkedInAt: number | null;
            checkinMethod: string | null;
            totalAttendedCount: number;
        }> = [];

        for (const m of activeAndTrialMembers) {
            const att = attendanceByMember.get(m.id);
            if (m.status !== 'active') {
                trials.push({
                    memberId: m.id,
                    status: m.status,
                    firstName: m.firstName,
                    lastName: m.lastName,
                    voiceGroup: m.voiceGroup,
                    checkedInAt: att?.checkedInAt?.getTime() ?? null,
                    checkinMethod: att?.checkinMethod ?? null,
                    totalAttendedCount: trialTotalCountMap.get(m.id) ?? 0,
                });
                continue;
            }

            if (att?.checkedInAt) {
                present.push({
                    memberId: m.id,
                    memberNumber: m.memberNumber,
                    firstName: m.firstName,
                    lastName: m.lastName,
                    nameTag: m.nameTag,
                    voiceGroup: m.voiceGroup,
                    checkedInAt: att.checkedInAt.getTime(),
                    checkinMethod: att.checkinMethod,
                    rsvpStatus: att.rsvpStatus,
                });
            } else if (att?.rsvpStatus === 'excused') {
                excused.push({
                    memberId: m.id,
                    memberNumber: m.memberNumber,
                    firstName: m.firstName,
                    lastName: m.lastName,
                    nameTag: m.nameTag,
                    voiceGroup: m.voiceGroup,
                    rsvpNote: att.rsvpNote,
                    rsvpUpdatedAt: att.rsvpUpdatedAt?.getTime() ?? null,
                });
            } else {
                unexcused.push({
                    memberId: m.id,
                    memberNumber: m.memberNumber,
                    firstName: m.firstName,
                    lastName: m.lastName,
                    nameTag: m.nameTag,
                    voiceGroup: m.voiceGroup,
                    rsvpStatus: att?.rsvpStatus ?? 'none',
                });
            }
        }

        const appUrl = c.env.APP_URL.replace(/\/$/, '');
        return c.json({
            rehearsal: {
                id: rehearsal.id,
                rehearsalDate: rehearsal.rehearsalDate,
                startTime: rehearsal.startTime,
                endTime: rehearsal.endTime,
                title: rehearsal.title,
                location: rehearsal.location,
                status: rehearsal.status,
                qrToken: rehearsal.qrToken,
                checkinUrl: `${appUrl}/checkin?token=${rehearsal.qrToken}`,
                checkinOpensAt: rehearsal.checkinOpensAt.getTime(),
                checkinClosesAt: rehearsal.checkinClosesAt.getTime(),
                notes: rehearsal.notes,
            },
            present,
            excused,
            unexcused,
            trials,
        });
    });

    router.patch('/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = UpdateRehearsalBoardSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Probendaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const [existing] = await db
            .select()
            .from(rehearsals)
            .where(eq(rehearsals.id, id))
            .limit(1);

        if (!existing) {
            return c.json({ error: 'Probe nicht gefunden.' }, 404);
        }

        const d = parsed.data;
        const updates: Partial<typeof rehearsals.$inferInsert> = {
            updatedAt: new Date(),
        };
        if (d.title !== undefined) updates.title = d.title.trim();
        if (d.startTime !== undefined) updates.startTime = d.startTime;
        if (d.endTime !== undefined) updates.endTime = d.endTime;
        if (d.location !== undefined) updates.location = normalizeNullable(d.location);
        if (d.status !== undefined) updates.status = d.status;
        if (d.checkinOpensAt !== undefined)
            updates.checkinOpensAt = new Date(d.checkinOpensAt);
        if (d.checkinClosesAt !== undefined)
            updates.checkinClosesAt = new Date(d.checkinClosesAt);
        if (d.notes !== undefined) updates.notes = normalizeNullable(d.notes);

        await db.update(rehearsals).set(updates).where(eq(rehearsals.id, id));
        return c.json({ ok: true });
    });

    /**
     * POST /api/board/rehearsals/:id/manual-checkin
     * Manueller 1-Klick-Check-in (oder Rücknahme) als Fallback für den Vorstand.
     */
    router.post('/:id/manual-checkin', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const rehearsalId = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = ManualCheckinSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'Ungültige Anfrage.' }, 400);
        }

        const [rehearsal] = await db
            .select({ id: rehearsals.id })
            .from(rehearsals)
            .where(eq(rehearsals.id, rehearsalId))
            .limit(1);
        if (!rehearsal) {
            return c.json({ error: 'Probe nicht gefunden.' }, 404);
        }

        const [member] = await db
            .select({ id: members.id })
            .from(members)
            .where(eq(members.id, parsed.data.memberId))
            .limit(1);
        if (!member) {
            return c.json({ error: 'Mitglied nicht gefunden.' }, 404);
        }

        const now = new Date();
        const [existing] = await db
            .select({ id: rehearsalAttendance.id })
            .from(rehearsalAttendance)
            .where(
                and(
                    eq(rehearsalAttendance.rehearsalId, rehearsalId),
                    eq(rehearsalAttendance.memberId, parsed.data.memberId),
                ),
            )
            .limit(1);

        if (parsed.data.checkedIn) {
            if (existing) {
                await db
                    .update(rehearsalAttendance)
                    .set({
                        checkedInAt: now,
                        checkinMethod: 'manual',
                        checkedInByUserId: currentUser.id,
                        updatedAt: now,
                    })
                    .where(eq(rehearsalAttendance.id, existing.id));
            } else {
                await db.insert(rehearsalAttendance).values({
                    id: crypto.randomUUID(),
                    rehearsalId,
                    memberId: parsed.data.memberId,
                    rsvpStatus: 'attending',
                    checkedInAt: now,
                    checkinMethod: 'manual',
                    checkedInByUserId: currentUser.id,
                    createdAt: now,
                    updatedAt: now,
                });
            }
        } else if (existing) {
            await db
                .update(rehearsalAttendance)
                .set({
                    checkedInAt: null,
                    checkinMethod: null,
                    checkedInByUserId: null,
                    updatedAt: now,
                })
                .where(eq(rehearsalAttendance.id, existing.id));
        }

        return c.json({ ok: true, checkedIn: parsed.data.checkedIn });
    });

    return router;
}
