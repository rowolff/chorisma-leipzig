import { Hono } from 'hono';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
    DuesRolloverSchema,
    RecordDuesPaymentSchema,
    UpsertDuesSettingsSchema,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import {
    duesAssessments,
    duesPayments,
    duesSettings,
    members,
} from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { computeAmountDueCents, normalizeNullable } from '../lib/member-helpers.js';
import { recordAuditEvent } from '../services/audit-service.js';

export function createBoardDuesRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const yearParam = Number.parseInt(
            c.req.query('year') ?? String(new Date().getFullYear()),
            10,
        );
        const year = Number.isNaN(yearParam)
            ? new Date().getFullYear()
            : yearParam;

        const allSettings = await db
            .select()
            .from(duesSettings)
            .orderBy(desc(duesSettings.year));

        const currentSettings =
            allSettings.find((s) => s.year === year) ?? null;

        const assessmentRows = await db
            .select({
                assessment: duesAssessments,
                memberNumber: members.memberNumber,
                firstName: members.firstName,
                lastName: members.lastName,
                status: members.status,
                voiceGroup: members.voiceGroup,
                paymentInterval: members.paymentInterval,
            })
            .from(duesAssessments)
            .innerJoin(members, eq(duesAssessments.memberId, members.id))
            .where(eq(duesAssessments.year, year))
            .orderBy(asc(members.lastName), asc(members.firstName));

        const paymentRows = await db
            .select()
            .from(duesPayments)
            .where(eq(duesPayments.year, year))
            .orderBy(desc(duesPayments.paidAt), desc(duesPayments.createdAt));

        const paymentsByAssessment = new Map<
            string,
            Array<{
                id: string;
                amountCents: number;
                paidAt: string;
                method: string;
                reference: string | null;
            }>
        >();

        for (const p of paymentRows) {
            const list = paymentsByAssessment.get(p.assessmentId) ?? [];
            list.push({
                id: p.id,
                amountCents: p.amountCents,
                paidAt: p.paidAt,
                method: p.method,
                reference: p.reference,
            });
            paymentsByAssessment.set(p.assessmentId, list);
        }

        let totalDueCents = 0;
        let totalPaidCents = 0;

        const items = assessmentRows.map((row) => {
            const payments = paymentsByAssessment.get(row.assessment.id) ?? [];
            const amountPaidCents = payments.reduce(
                (sum, p) => sum + p.amountCents,
                0,
            );
            const balanceCents = row.assessment.amountDueCents - amountPaidCents;
            totalDueCents += row.assessment.amountDueCents;
            totalPaidCents += amountPaidCents;

            return {
                assessmentId: row.assessment.id,
                memberId: row.assessment.memberId,
                memberNumber: row.memberNumber,
                firstName: row.firstName,
                lastName: row.lastName,
                memberStatus: row.status,
                voiceGroup: row.voiceGroup,
                paymentInterval: row.paymentInterval,
                year: row.assessment.year,
                tariff: row.assessment.tariff,
                amountDueCents: row.assessment.amountDueCents,
                amountPaidCents,
                balanceCents,
                payments,
            };
        });

        return c.json({
            year,
            availableYears: allSettings.map((s) => s.year),
            settings: currentSettings
                ? {
                      year: currentSettings.year,
                      fullAmountCents: currentSettings.fullAmountCents,
                      reducedAmountCents: currentSettings.reducedAmountCents,
                      passiveAmountCents: currentSettings.passiveAmountCents,
                      notes: currentSettings.notes,
                  }
                : null,
            totals: {
                totalDueCents,
                totalPaidCents,
                totalOpenCents: Math.max(0, totalDueCents - totalPaidCents),
            },
            items,
        });
    });

    router.put('/settings/:year', async (c) => {
        const db = getDb(c);
        const year = Number.parseInt(c.req.param('year'), 10);
        if (Number.isNaN(year) || year < 2020 || year > 2100) {
            return c.json({ error: 'Ungültiges Beitragsjahr.' }, 400);
        }

        const body = await c.req.json().catch(() => null);
        const parsed = UpsertDuesSettingsSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Beitragssätze.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const now = new Date();
        const [existing] = await db
            .select({ year: duesSettings.year })
            .from(duesSettings)
            .where(eq(duesSettings.year, year))
            .limit(1);

        if (existing) {
            await db
                .update(duesSettings)
                .set({
                    fullAmountCents: parsed.data.fullAmountCents,
                    reducedAmountCents: parsed.data.reducedAmountCents,
                    passiveAmountCents: parsed.data.passiveAmountCents,
                    notes: normalizeNullable(parsed.data.notes),
                    updatedAt: now,
                })
                .where(eq(duesSettings.year, year));
        } else {
            await db.insert(duesSettings).values({
                year,
                fullAmountCents: parsed.data.fullAmountCents,
                reducedAmountCents: parsed.data.reducedAmountCents,
                passiveAmountCents: parsed.data.passiveAmountCents,
                notes: normalizeNullable(parsed.data.notes),
                createdAt: now,
                updatedAt: now,
            });
        }

        await recordAuditEvent(db, {
            actor: c.get('user'),
            action: 'dues.settings_updated',
            targetType: 'dues_settings',
            targetId: String(year),
            summary: `Beitragssätze ${year} gespeichert (${parsed.data.fullAmountCents}/${parsed.data.reducedAmountCents}/${parsed.data.passiveAmountCents} Cent)`,
        });

        return c.json({ ok: true, year });
    });

    router.post('/payments', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = RecordDuesPaymentSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Zahlungsdaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const [assessment] = await db
            .select()
            .from(duesAssessments)
            .where(eq(duesAssessments.id, parsed.data.assessmentId))
            .limit(1);

        if (!assessment) {
            return c.json({ error: 'Beitragskonto nicht gefunden.' }, 404);
        }

        const id = crypto.randomUUID();
        await db.insert(duesPayments).values({
            id,
            assessmentId: assessment.id,
            memberId: assessment.memberId,
            year: assessment.year,
            amountCents: parsed.data.amountCents,
            paidAt: parsed.data.paidAt,
            method: parsed.data.method,
            reference: normalizeNullable(parsed.data.reference),
            recordedByUserId: currentUser?.id ?? null,
            createdAt: new Date(),
        });

        await recordAuditEvent(db, {
            actor: currentUser,
            action: 'dues.payment_recorded',
            targetType: 'dues_payment',
            targetId: id,
            summary: `Beitragszahlung ${parsed.data.amountCents} Cent (${assessment.year}) für Mitglied ${assessment.memberId.slice(0, 8)} verbucht`,
        });

        return c.json({ ok: true, id }, 201);
    });

    router.delete('/payments/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');

        const [existing] = await db
            .select({
                id: duesPayments.id,
                amountCents: duesPayments.amountCents,
                year: duesPayments.year,
            })
            .from(duesPayments)
            .where(eq(duesPayments.id, id))
            .limit(1);
        if (!existing) {
            return c.json({ error: 'Zahlung nicht gefunden.' }, 404);
        }

        await db.delete(duesPayments).where(eq(duesPayments.id, id));
        await recordAuditEvent(db, {
            actor: c.get('user'),
            action: 'dues.payment_deleted',
            targetType: 'dues_payment',
            targetId: id,
            summary: `Beitragszahlung ${existing.amountCents} Cent (${existing.year}) storniert`,
        });
        return c.json({ ok: true });
    });

    /**
     * POST /api/board/dues/rollover
     * Jahreswechsel-Assistent: speichert Jahres-Sätze und legt für alle aktiven & passiven
     * Mitglieder idempotent die Beitrags-Sollstellungen für targetYear an.
     */
    router.post('/rollover', async (c) => {
        const db = getDb(c);
        const body = await c.req.json().catch(() => null);
        const parsed = DuesRolloverSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Jahreswechsel-Daten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const {
            targetYear,
            fullAmountCents,
            reducedAmountCents,
            passiveAmountCents,
            notes,
        } = parsed.data;
        const now = new Date();

        const [existingSettings] = await db
            .select({ year: duesSettings.year })
            .from(duesSettings)
            .where(eq(duesSettings.year, targetYear))
            .limit(1);

        if (existingSettings) {
            await db
                .update(duesSettings)
                .set({
                    fullAmountCents,
                    reducedAmountCents,
                    passiveAmountCents,
                    notes: normalizeNullable(notes),
                    updatedAt: now,
                })
                .where(eq(duesSettings.year, targetYear));
        } else {
            await db.insert(duesSettings).values({
                year: targetYear,
                fullAmountCents,
                reducedAmountCents,
                passiveAmountCents,
                notes: normalizeNullable(notes),
                createdAt: now,
                updatedAt: now,
            });
        }

        const eligibleMembers = await db
            .select({
                id: members.id,
                status: members.status,
                tariff: members.tariff,
            })
            .from(members)
            .where(inArray(members.status, ['active', 'passive']));

        const existingAssessments = await db
            .select({ memberId: duesAssessments.memberId })
            .from(duesAssessments)
            .where(eq(duesAssessments.year, targetYear));
        const existingMemberIds = new Set(
            existingAssessments.map((a) => a.memberId),
        );

        let createdCount = 0;
        for (const m of eligibleMembers) {
            if (existingMemberIds.has(m.id)) continue;
            const amountDueCents = computeAmountDueCents(m.status, m.tariff, {
                fullAmountCents,
                reducedAmountCents,
                passiveAmountCents,
            });
            await db.insert(duesAssessments).values({
                id: crypto.randomUUID(),
                memberId: m.id,
                year: targetYear,
                tariff: m.tariff,
                amountDueCents,
                notes: `Jahreswechsel ${targetYear}`,
                createdAt: now,
                updatedAt: now,
            });
            createdCount += 1;
        }

        await recordAuditEvent(db, {
            actor: c.get('user'),
            action: 'dues.rollover',
            targetType: 'dues_settings',
            targetId: String(targetYear),
            summary: `Jahreswechsel ${targetYear} ausgeführt (${createdCount} neu angelegt, ${eligibleMembers.length - createdCount} übersprungen)`,
        });

        return c.json(
            {
                ok: true,
                targetYear,
                createdCount,
                skippedCount: eligibleMembers.length - createdCount,
            },
            201,
        );
    });

    return router;
}
