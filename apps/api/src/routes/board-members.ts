import { Hono } from 'hono';
import { asc, desc, eq } from 'drizzle-orm';
import {
    ChangeMemberStatusSchema,
    CreateMemberSchema,
    hasPermission,
    UpdateMemberBoardSchema,
    UpdateMemberRoleSchema,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import {
    duesAssessments,
    invitations,
    members,
    memberStatusHistory,
    session,
    user,
} from '../db/schema.js';
import type { AppBindings } from '../env.js';
import {
    getNextMemberNumber,
    normalizeNullable,
    todayIsoDate,
} from '../lib/member-helpers.js';

export function createBoardMemberRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const statusParam = c.req.query('status');
        const voiceGroupParam = c.req.query('voiceGroup');
        const searchParam = c.req.query('q')?.trim().toLowerCase();

        const rows = await db
            .select({
                member: members,
                accountId: user.id,
                accountRole: user.role,
                accountBanned: user.banned,
            })
            .from(members)
            .leftJoin(user, eq(user.memberId, members.id))
            .orderBy(asc(members.lastName), asc(members.firstName));

        let list = rows.map((r) => ({
            ...r.member,
            createdAt: r.member.createdAt.getTime(),
            updatedAt: r.member.updatedAt.getTime(),
            lastOutreachAt: r.member.lastOutreachAt?.getTime() ?? null,
            hasAccount: Boolean(r.accountId),
            accountRole: r.accountRole ?? null,
            accountBanned: Boolean(r.accountBanned),
        }));

        if (statusParam) {
            list = list.filter((m) => m.status === statusParam);
        }
        if (voiceGroupParam) {
            list = list.filter((m) => m.voiceGroup === voiceGroupParam);
        }
        if (searchParam) {
            list = list.filter((m) => {
                const hay = [
                    m.firstName,
                    m.lastName,
                    m.nameTag ?? '',
                    m.memberNumber ?? '',
                    m.email ?? '',
                ]
                    .join(' ')
                    .toLowerCase();
                return hay.includes(searchParam);
            });
        }

        return c.json({ members: list });
    });

    router.post('/', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = CreateMemberSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Mitgliederdaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const now = new Date();
        const id = crypto.randomUUID();
        const isTrial = parsed.data.status.startsWith('trial');
        const memberNumber = isTrial ? null : await getNextMemberNumber(db);
        const joinedAt =
            normalizeNullable(parsed.data.joinedAt) ??
            (isTrial ? null : todayIsoDate(now));

        await db.insert(members).values({
            id,
            memberNumber,
            status: parsed.data.status,
            firstName: parsed.data.firstName.trim(),
            lastName: parsed.data.lastName.trim(),
            nameTag:
                normalizeNullable(parsed.data.nameTag) ??
                parsed.data.firstName.trim(),
            voiceGroup: parsed.data.voiceGroup ?? null,
            email: normalizeNullable(parsed.data.email)?.toLowerCase() ?? null,
            phone: normalizeNullable(parsed.data.phone),
            address: normalizeNullable(parsed.data.address),
            birthday: normalizeNullable(parsed.data.birthday),
            chocolateWish: normalizeNullable(parsed.data.chocolateWish),
            photoConsent: parsed.data.photoConsent,
            tariff: parsed.data.tariff,
            paymentInterval: parsed.data.paymentInterval,
            joinedAt,
            scarfIssued: parsed.data.scarfIssued,
            folderIssued: parsed.data.folderIssued,
            notes: normalizeNullable(parsed.data.notes),
            createdAt: now,
            updatedAt: now,
        });

        await db.insert(memberStatusHistory).values({
            id: crypto.randomUUID(),
            memberId: id,
            fromStatus: null,
            toStatus: parsed.data.status,
            effectiveDate: joinedAt ?? todayIsoDate(now),
            reason: 'Mitglied durch Vorstand angelegt',
            changedByUserId: currentUser?.id ?? null,
            createdAt: now,
        });

        return c.json({ ok: true, id, memberNumber }, 201);
    });

    router.get('/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');

        const [member] = await db
            .select()
            .from(members)
            .where(eq(members.id, id))
            .limit(1);

        if (!member) {
            return c.json({ error: 'Mitglied nicht gefunden.' }, 404);
        }

        const [accountRow] = await db
            .select({
                id: user.id,
                email: user.email,
                role: user.role,
                banned: user.banned,
                banReason: user.banReason,
            })
            .from(user)
            .where(eq(user.memberId, id))
            .limit(1);

        const history = await db
            .select()
            .from(memberStatusHistory)
            .where(eq(memberStatusHistory.memberId, id))
            .orderBy(desc(memberStatusHistory.effectiveDate), desc(memberStatusHistory.createdAt));

        const memberInvites = await db
            .select({
                id: invitations.id,
                email: invitations.email,
                role: invitations.role,
                expiresAt: invitations.expiresAt,
                acceptedAt: invitations.acceptedAt,
                revokedAt: invitations.revokedAt,
                createdAt: invitations.createdAt,
            })
            .from(invitations)
            .where(eq(invitations.memberId, id))
            .orderBy(desc(invitations.createdAt));

        const assessments = await db
            .select()
            .from(duesAssessments)
            .where(eq(duesAssessments.memberId, id))
            .orderBy(desc(duesAssessments.year));

        return c.json({
            member: {
                ...member,
                createdAt: member.createdAt.getTime(),
                updatedAt: member.updatedAt.getTime(),
                lastOutreachAt: member.lastOutreachAt?.getTime() ?? null,
            },
            account: accountRow ?? null,
            statusHistory: history.map((h) => ({
                ...h,
                createdAt: h.createdAt.getTime(),
            })),
            invitations: memberInvites.map((inv) => ({
                ...inv,
                expiresAt: inv.expiresAt.getTime(),
                acceptedAt: inv.acceptedAt?.getTime() ?? null,
                revokedAt: inv.revokedAt?.getTime() ?? null,
                createdAt: inv.createdAt.getTime(),
            })),
            assessments: assessments.map((a) => ({
                ...a,
                createdAt: a.createdAt.getTime(),
                updatedAt: a.updatedAt.getTime(),
            })),
        });
    });

    router.patch('/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = UpdateMemberBoardSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Stammdaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const [existing] = await db
            .select({ id: members.id })
            .from(members)
            .where(eq(members.id, id))
            .limit(1);

        if (!existing) {
            return c.json({ error: 'Mitglied nicht gefunden.' }, 404);
        }

        const d = parsed.data;
        const updates: Partial<typeof members.$inferInsert> = {
            updatedAt: new Date(),
        };
        if (d.firstName !== undefined) updates.firstName = d.firstName.trim();
        if (d.lastName !== undefined) updates.lastName = d.lastName.trim();
        if (d.nameTag !== undefined) updates.nameTag = normalizeNullable(d.nameTag);
        if (d.voiceGroup !== undefined) updates.voiceGroup = d.voiceGroup;
        if (d.email !== undefined)
            updates.email = normalizeNullable(d.email)?.toLowerCase() ?? null;
        if (d.phone !== undefined) updates.phone = normalizeNullable(d.phone);
        if (d.address !== undefined) updates.address = normalizeNullable(d.address);
        if (d.birthday !== undefined) updates.birthday = normalizeNullable(d.birthday);
        if (d.chocolateWish !== undefined)
            updates.chocolateWish = normalizeNullable(d.chocolateWish);
        if (d.photoConsent !== undefined) updates.photoConsent = d.photoConsent;
        if (d.tariff !== undefined) updates.tariff = d.tariff;
        if (d.paymentInterval !== undefined)
            updates.paymentInterval = d.paymentInterval;
        if (d.joinedAt !== undefined) updates.joinedAt = normalizeNullable(d.joinedAt);
        if (d.leftAt !== undefined) updates.leftAt = normalizeNullable(d.leftAt);
        if (d.scarfIssued !== undefined) updates.scarfIssued = d.scarfIssued;
        if (d.scarfReturnedAt !== undefined)
            updates.scarfReturnedAt = normalizeNullable(d.scarfReturnedAt);
        if (d.folderIssued !== undefined) updates.folderIssued = d.folderIssued;
        if (d.folderReturnedAt !== undefined)
            updates.folderReturnedAt = normalizeNullable(d.folderReturnedAt);
        if (d.notes !== undefined) updates.notes = normalizeNullable(d.notes);

        await db.update(members).set(updates).where(eq(members.id, id));
        return c.json({ ok: true });
    });

    /**
     * POST /api/board/members/:id/status
     * Statuswechsel inkl. Status-Historie, Rückgabe Tuch/Mappe und Account-Sperre bei Austritt!
     */
    router.post('/:id/status', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        const id = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = ChangeMemberStatusSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültiger Statuswechsel.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const [existing] = await db
            .select()
            .from(members)
            .where(eq(members.id, id))
            .limit(1);

        if (!existing) {
            return c.json({ error: 'Mitglied nicht gefunden.' }, 404);
        }

        const now = new Date();
        const effectiveDate = parsed.data.effectiveDate ?? todayIsoDate(now);
        const toStatus = parsed.data.toStatus;

        const updates: Partial<typeof members.$inferInsert> = {
            status: toStatus,
            updatedAt: now,
        };

        if (toStatus === 'left') {
            updates.leftAt = effectiveDate;
            if (parsed.data.scarfReturnedAt !== undefined) {
                updates.scarfReturnedAt = normalizeNullable(
                    parsed.data.scarfReturnedAt,
                );
                if (updates.scarfReturnedAt) updates.scarfIssued = false;
            }
            if (parsed.data.folderReturnedAt !== undefined) {
                updates.folderReturnedAt = normalizeNullable(
                    parsed.data.folderReturnedAt,
                );
                if (updates.folderReturnedAt) updates.folderIssued = false;
            }
        } else if (existing.status === 'left') {
            updates.leftAt = null;
        }

        if (toStatus === 'active' && !existing.memberNumber) {
            updates.memberNumber = await getNextMemberNumber(db);
            updates.joinedAt = existing.joinedAt ?? effectiveDate;
        }

        await db.update(members).set(updates).where(eq(members.id, id));

        await db.insert(memberStatusHistory).values({
            id: crypto.randomUUID(),
            memberId: id,
            fromStatus: existing.status,
            toStatus,
            effectiveDate,
            reason: normalizeNullable(parsed.data.reason),
            changedByUserId: currentUser?.id ?? null,
            createdAt: now,
        });

        // Account-Sperre bei Austritt + sofortiges Löschen offener Sessions
        const [linkedUser] = await db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.memberId, id))
            .limit(1);

        if (linkedUser) {
            if (toStatus === 'left') {
                await db
                    .update(user)
                    .set({
                        banned: true,
                        banReason: `Austritt zum ${effectiveDate}`,
                        updatedAt: now,
                    })
                    .where(eq(user.id, linkedUser.id));
                await db
                    .delete(session)
                    .where(eq(session.userId, linkedUser.id));
            } else if (existing.status === 'left') {
                await db
                    .update(user)
                    .set({
                        banned: false,
                        banReason: null,
                        updatedAt: now,
                    })
                    .where(eq(user.id, linkedUser.id));
            }
        }

        return c.json({ ok: true, status: toStatus, effectiveDate });
    });

    router.patch('/:id/role', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser || !hasPermission(currentUser.role, 'admin:manage_roles')) {
            return c.json(
                { error: 'Nur Admins dürfen Benutzerrollen ändern.' },
                403,
            );
        }

        const memberId = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = UpdateMemberRoleSchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'Ungültige Rolle.' }, 400);
        }

        const [linkedUser] = await db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.memberId, memberId))
            .limit(1);

        if (!linkedUser) {
            return c.json(
                { error: 'Dieses Mitglied hat noch keinen Benutzeraccount.' },
                404,
            );
        }
        if (linkedUser.id === currentUser.id && parsed.data.role !== 'admin') {
            return c.json(
                { error: 'Du kannst dir deine eigene Admin-Rolle nicht selbst entziehen.' },
                400,
            );
        }

        await db
            .update(user)
            .set({ role: parsed.data.role, updatedAt: new Date() })
            .where(eq(user.id, linkedUser.id));

        return c.json({ ok: true, role: parsed.data.role });
    });

    return router;
}
