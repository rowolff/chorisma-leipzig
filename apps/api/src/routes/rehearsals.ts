import { Hono } from 'hono';
import { and, asc, eq, gte } from 'drizzle-orm';
import { QrCheckinSchema, SubmitRsvpSchema } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { rehearsalAttendance, rehearsals } from '../db/schema.js';
import type { AppBindings } from '../env.js';

function todayIsoDate(): string {
    return new Date().toISOString().slice(0, 10);
}

export function createRehearsalRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/upcoming', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const today = todayIsoDate();
        const upcomingRows = await db
            .select({
                id: rehearsals.id,
                rehearsalDate: rehearsals.rehearsalDate,
                startTime: rehearsals.startTime,
                endTime: rehearsals.endTime,
                title: rehearsals.title,
                location: rehearsals.location,
                status: rehearsals.status,
            })
            .from(rehearsals)
            .where(gte(rehearsals.rehearsalDate, today))
            .orderBy(asc(rehearsals.rehearsalDate))
            .limit(8);

        const attendanceByRehearsal = new Map<
            string,
            {
                rsvpStatus: 'none' | 'attending' | 'excused';
                rsvpNote: string | null;
                checkedInAt: number | null;
            }
        >();

        if (currentUser.memberId && upcomingRows.length > 0) {
            const myAttendance = await db
                .select({
                    rehearsalId: rehearsalAttendance.rehearsalId,
                    rsvpStatus: rehearsalAttendance.rsvpStatus,
                    rsvpNote: rehearsalAttendance.rsvpNote,
                    checkedInAt: rehearsalAttendance.checkedInAt,
                })
                .from(rehearsalAttendance)
                .where(eq(rehearsalAttendance.memberId, currentUser.memberId));

            for (const row of myAttendance) {
                attendanceByRehearsal.set(row.rehearsalId, {
                    rsvpStatus: row.rsvpStatus,
                    rsvpNote: row.rsvpNote,
                    checkedInAt: row.checkedInAt
                        ? row.checkedInAt.getTime()
                        : null,
                });
            }
        }

        return c.json({
            rehearsals: upcomingRows.map((r) => {
                const att = attendanceByRehearsal.get(r.id);
                return {
                    ...r,
                    myRsvpStatus: att?.rsvpStatus ?? 'none',
                    myRsvpNote: att?.rsvpNote ?? null,
                    checkedInAt: att?.checkedInAt ?? null,
                };
            }),
        });
    });

    router.put('/:id/rsvp', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser?.memberId) {
            return c.json(
                { error: 'Kein verknüpftes Mitgliederprofil vorhanden.' },
                404,
            );
        }

        const rehearsalId = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = SubmitRsvpSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Rückmeldung.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const [rehearsal] = await db
            .select({ id: rehearsals.id, status: rehearsals.status })
            .from(rehearsals)
            .where(eq(rehearsals.id, rehearsalId))
            .limit(1);

        if (!rehearsal) {
            return c.json({ error: 'Probe nicht gefunden.' }, 404);
        }
        if (rehearsal.status === 'cancelled') {
            return c.json(
                { error: 'Diese Probe wurde abgesagt.' },
                400,
            );
        }

        const now = new Date();
        const [existing] = await db
            .select({ id: rehearsalAttendance.id })
            .from(rehearsalAttendance)
            .where(
                and(
                    eq(rehearsalAttendance.rehearsalId, rehearsalId),
                    eq(rehearsalAttendance.memberId, currentUser.memberId),
                ),
            )
            .limit(1);

        if (existing) {
            await db
                .update(rehearsalAttendance)
                .set({
                    rsvpStatus: parsed.data.status,
                    rsvpNote: parsed.data.note ?? null,
                    rsvpUpdatedAt: now,
                    updatedAt: now,
                })
                .where(eq(rehearsalAttendance.id, existing.id));
        } else {
            await db.insert(rehearsalAttendance).values({
                id: crypto.randomUUID(),
                rehearsalId,
                memberId: currentUser.memberId,
                rsvpStatus: parsed.data.status,
                rsvpNote: parsed.data.note ?? null,
                rsvpUpdatedAt: now,
                createdAt: now,
                updatedAt: now,
            });
        }

        return c.json({
            ok: true,
            rsvpStatus: parsed.data.status,
            rsvpNote: parsed.data.note ?? null,
        });
    });

    router.post('/checkin/qr', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser?.memberId) {
            return c.json(
                { error: 'Kein verknüpftes Mitgliederprofil vorhanden.' },
                404,
            );
        }

        const body = await c.req.json().catch(() => null);
        const parsed = QrCheckinSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'Ungültiger QR-Token.' }, 400);
        }

        const [rehearsal] = await db
            .select()
            .from(rehearsals)
            .where(eq(rehearsals.qrToken, parsed.data.token))
            .limit(1);

        if (!rehearsal) {
            return c.json({ error: 'QR-Code nicht erkannt.' }, 404);
        }
        if (rehearsal.status === 'cancelled') {
            return c.json(
                { error: 'Diese Probe wurde abgesagt.' },
                400,
            );
        }

        const now = new Date();
        if (now < rehearsal.checkinOpensAt) {
            return c.json(
                { error: 'Das Check-in-Zeitfenster für diese Probe ist noch nicht geöffnet.' },
                403,
            );
        }
        if (now > rehearsal.checkinClosesAt) {
            return c.json(
                { error: 'Das Check-in-Zeitfenster für diese Probe ist bereits geschlossen.' },
                403,
            );
        }

        const [existing] = await db
            .select({ id: rehearsalAttendance.id })
            .from(rehearsalAttendance)
            .where(
                and(
                    eq(rehearsalAttendance.rehearsalId, rehearsal.id),
                    eq(rehearsalAttendance.memberId, currentUser.memberId),
                ),
            )
            .limit(1);

        if (existing) {
            await db
                .update(rehearsalAttendance)
                .set({
                    checkedInAt: now,
                    checkinMethod: 'qr',
                    checkedInByUserId: currentUser.id,
                    updatedAt: now,
                })
                .where(eq(rehearsalAttendance.id, existing.id));
        } else {
            await db.insert(rehearsalAttendance).values({
                id: crypto.randomUUID(),
                rehearsalId: rehearsal.id,
                memberId: currentUser.memberId,
                rsvpStatus: 'attending',
                checkedInAt: now,
                checkinMethod: 'qr',
                checkedInByUserId: currentUser.id,
                createdAt: now,
                updatedAt: now,
            });
        }

        return c.json({
            ok: true,
            rehearsalId: rehearsal.id,
            rehearsalDate: rehearsal.rehearsalDate,
            title: rehearsal.title,
            checkedInAt: now.getTime(),
        });
    });

    return router;
}
