import { Hono } from 'hono';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { UpdateBirthdayGiftSchema } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { birthdayGifts, members } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { normalizeNullable, todayIsoDate } from '../lib/member-helpers.js';

function computeDaysUntilBirthday(birthdayIso: string, referenceDate: Date): number {
    const [, monthStr, dayStr] = birthdayIso.split('-');
    const month = Number.parseInt(monthStr ?? '1', 10) - 1;
    const day = Number.parseInt(dayStr ?? '1', 10);

    const todayMidnight = Date.UTC(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate(),
    );
    let candidate = Date.UTC(referenceDate.getFullYear(), month, day);
    if (candidate < todayMidnight) {
        candidate = Date.UTC(referenceDate.getFullYear() + 1, month, day);
    }
    return Math.round((candidate - todayMidnight) / (24 * 60 * 60 * 1000));
}

export function createBoardBirthdayRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const now = new Date();
        const yearParam = Number.parseInt(
            c.req.query('year') ?? String(now.getFullYear()),
            10,
        );
        const year = Number.isNaN(yearParam) ? now.getFullYear() : yearParam;

        const memberRows = await db
            .select({
                id: members.id,
                memberNumber: members.memberNumber,
                firstName: members.firstName,
                lastName: members.lastName,
                voiceGroup: members.voiceGroup,
                status: members.status,
                birthday: members.birthday,
                chocolateWish: members.chocolateWish,
            })
            .from(members)
            .where(
                and(
                    inArray(members.status, ['active', 'passive']),
                    isNotNull(members.birthday),
                ),
            );

        const giftRows = await db
            .select()
            .from(birthdayGifts)
            .where(eq(birthdayGifts.year, year));
        const giftByMember = new Map(giftRows.map((g) => [g.memberId, g]));

        const entries = memberRows
            .filter((m) => m.birthday && /^\d{4}-\d{2}-\d{2}$/.test(m.birthday))
            .map((m) => {
                const gift = giftByMember.get(m.id);
                const monthDay = m.birthday!.slice(5); // MM-DD
                return {
                    memberId: m.id,
                    memberNumber: m.memberNumber,
                    firstName: m.firstName,
                    lastName: m.lastName,
                    voiceGroup: m.voiceGroup,
                    status: m.status,
                    birthday: m.birthday!,
                    monthDay,
                    daysUntilNext: computeDaysUntilBirthday(m.birthday!, now),
                    chocolateWish: m.chocolateWish,
                    bought: gift?.bought ?? false,
                    boughtAt: gift?.boughtAt ?? null,
                    handedOver: gift?.handedOver ?? false,
                    handedOverAt: gift?.handedOverAt ?? null,
                    note: gift?.note ?? null,
                };
            })
            .sort((a, b) => a.monthDay.localeCompare(b.monthDay));

        return c.json({
            year,
            entries,
        });
    });

    router.put('/:memberId', async (c) => {
        const db = getDb(c);
        const memberId = c.req.param('memberId');
        const body = await c.req.json().catch(() => null);
        const parsed = UpdateBirthdayGiftSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                { error: 'Ungültige Eingabe.', details: parsed.error.flatten() },
                400,
            );
        }

        const [member] = await db
            .select({ id: members.id })
            .from(members)
            .where(eq(members.id, memberId))
            .limit(1);
        if (!member) {
            return c.json({ error: 'Mitglied nicht gefunden.' }, 404);
        }

        const now = new Date();
        const today = todayIsoDate(now);
        const [existing] = await db
            .select()
            .from(birthdayGifts)
            .where(
                and(
                    eq(birthdayGifts.memberId, memberId),
                    eq(birthdayGifts.year, parsed.data.year),
                ),
            )
            .limit(1);

        const boughtAt = parsed.data.bought
            ? existing?.boughtAt ?? today
            : null;
        const handedOverAt = parsed.data.handedOver
            ? existing?.handedOverAt ?? today
            : null;

        if (existing) {
            await db
                .update(birthdayGifts)
                .set({
                    bought: parsed.data.bought,
                    boughtAt,
                    handedOver: parsed.data.handedOver,
                    handedOverAt,
                    note:
                        parsed.data.note !== undefined
                            ? normalizeNullable(parsed.data.note)
                            : existing.note,
                    updatedAt: now,
                })
                .where(eq(birthdayGifts.id, existing.id));
        } else {
            await db.insert(birthdayGifts).values({
                id: crypto.randomUUID(),
                memberId,
                year: parsed.data.year,
                bought: parsed.data.bought,
                boughtAt,
                handedOver: parsed.data.handedOver,
                handedOverAt,
                note: normalizeNullable(parsed.data.note),
                updatedAt: now,
            });
        }

        return c.json({
            ok: true,
            bought: parsed.data.bought,
            boughtAt,
            handedOver: parsed.data.handedOver,
            handedOverAt,
        });
    });

    return router;
}
