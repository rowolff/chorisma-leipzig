import { Hono } from 'hono';
import { desc, eq, inArray } from 'drizzle-orm';
import { UpdateOutreachSchema } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { members, rehearsalAttendance, rehearsals } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { normalizeNullable } from '../lib/member-helpers.js';

export function createBoardAbsenceRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    /**
     * GET /api/board/absences
     * Fehlzeiten-Radar: Auswertung längerer Fehlzeiten in Folge inkl. letzter Anwesenheit
     * und Vorstands-Notiz (last_outreach_at, last_outreach_note).
     */
    router.get('/', async (c) => {
        const db = getDb(c);
        const minStreakParam = Number.parseInt(c.req.query('minStreak') ?? '1', 10);
        const minStreak = Number.isNaN(minStreakParam) ? 1 : Math.max(0, minStreakParam);

        const completedRehearsals = await db
            .select({
                id: rehearsals.id,
                rehearsalDate: rehearsals.rehearsalDate,
            })
            .from(rehearsals)
            .where(eq(rehearsals.status, 'completed'))
            .orderBy(desc(rehearsals.rehearsalDate))
            .limit(24);

        const activeMembers = await db
            .select({
                id: members.id,
                memberNumber: members.memberNumber,
                firstName: members.firstName,
                lastName: members.lastName,
                voiceGroup: members.voiceGroup,
                email: members.email,
                phone: members.phone,
                joinedAt: members.joinedAt,
                lastOutreachAt: members.lastOutreachAt,
                lastOutreachNote: members.lastOutreachNote,
            })
            .from(members)
            .where(eq(members.status, 'active'));

        const rehearsalIds = completedRehearsals.map((r) => r.id);
        const attendanceMap = new Map<
            string,
            Map<string, { checkedIn: boolean; excused: boolean }>
        >();

        if (rehearsalIds.length > 0) {
            const rows = await db
                .select({
                    rehearsalId: rehearsalAttendance.rehearsalId,
                    memberId: rehearsalAttendance.memberId,
                    rsvpStatus: rehearsalAttendance.rsvpStatus,
                    checkedInAt: rehearsalAttendance.checkedInAt,
                })
                .from(rehearsalAttendance)
                .where(inArray(rehearsalAttendance.rehearsalId, rehearsalIds));

            for (const row of rows) {
                let perMember = attendanceMap.get(row.memberId);
                if (!perMember) {
                    perMember = new Map();
                    attendanceMap.set(row.memberId, perMember);
                }
                perMember.set(row.rehearsalId, {
                    checkedIn: Boolean(row.checkedInAt),
                    excused: row.rsvpStatus === 'excused',
                });
            }
        }

        const radarEntries = activeMembers
            .map((member) => {
                const perMember = attendanceMap.get(member.id);
                let consecutiveMissed = 0;
                let consecutiveUnexcused = 0;
                let lastAttendedDate: string | null = null;
                let countingStreak = true;
                let countingUnexcusedStreak = true;

                for (const reh of completedRehearsals) {
                    // Proben vor Eintritt des Mitglieds ignorieren
                    if (member.joinedAt && reh.rehearsalDate < member.joinedAt) {
                        break;
                    }
                    const rec = perMember?.get(reh.id);
                    if (rec?.checkedIn) {
                        if (!lastAttendedDate) {
                            lastAttendedDate = reh.rehearsalDate;
                        }
                        countingStreak = false;
                        countingUnexcusedStreak = false;
                    } else {
                        if (countingStreak) consecutiveMissed += 1;
                        if (countingUnexcusedStreak) {
                            if (rec?.excused) {
                                countingUnexcusedStreak = false;
                            } else {
                                consecutiveUnexcused += 1;
                            }
                        }
                    }
                }

                return {
                    memberId: member.id,
                    memberNumber: member.memberNumber,
                    firstName: member.firstName,
                    lastName: member.lastName,
                    voiceGroup: member.voiceGroup,
                    email: member.email,
                    phone: member.phone,
                    consecutiveMissed,
                    consecutiveUnexcused,
                    lastAttendedDate,
                    lastOutreachAt: member.lastOutreachAt?.getTime() ?? null,
                    lastOutreachNote: member.lastOutreachNote,
                };
            })
            .filter((entry) => entry.consecutiveMissed >= minStreak)
            .sort((a, b) => {
                if (b.consecutiveMissed !== a.consecutiveMissed) {
                    return b.consecutiveMissed - a.consecutiveMissed;
                }
                return b.consecutiveUnexcused - a.consecutiveUnexcused;
            });

        return c.json({
            evaluatedRehearsalsCount: completedRehearsals.length,
            latestRehearsalDate: completedRehearsals[0]?.rehearsalDate ?? null,
            entries: radarEntries,
        });
    });

    router.patch('/:memberId/outreach', async (c) => {
        const db = getDb(c);
        const memberId = c.req.param('memberId');
        const body = await c.req.json().catch(() => null);
        const parsed = UpdateOutreachSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'Ungültige Notiz.' }, 400);
        }

        const [existing] = await db
            .select({ id: members.id })
            .from(members)
            .where(eq(members.id, memberId))
            .limit(1);

        if (!existing) {
            return c.json({ error: 'Mitglied nicht gefunden.' }, 404);
        }

        const outreachAt = parsed.data.outreachAt
            ? new Date(parsed.data.outreachAt)
            : new Date();

        await db
            .update(members)
            .set({
                lastOutreachAt: outreachAt,
                lastOutreachNote: normalizeNullable(parsed.data.note),
                updatedAt: new Date(),
            })
            .where(eq(members.id, memberId));

        return c.json({
            ok: true,
            lastOutreachAt: outreachAt.getTime(),
            lastOutreachNote: normalizeNullable(parsed.data.note),
        });
    });

    return router;
}
