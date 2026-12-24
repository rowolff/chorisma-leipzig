import { Hono } from 'hono';
import { desc, eq } from 'drizzle-orm';
import { CreateInvitationSchema, hasPermission } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { invitations, members, user } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { createInvitationForMember } from '../lib/member-helpers.js';
import { recordAuditEvent } from '../services/audit-service.js';

export function createBoardInvitationRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const rows = await db
            .select({
                id: invitations.id,
                email: invitations.email,
                role: invitations.role,
                memberId: invitations.memberId,
                expiresAt: invitations.expiresAt,
                acceptedAt: invitations.acceptedAt,
                revokedAt: invitations.revokedAt,
                createdAt: invitations.createdAt,
                firstName: members.firstName,
                lastName: members.lastName,
                memberNumber: members.memberNumber,
            })
            .from(invitations)
            .innerJoin(members, eq(invitations.memberId, members.id))
            .orderBy(desc(invitations.createdAt))
            .limit(100);

        const nowMs = Date.now();
        return c.json({
            invitations: rows.map((row) => {
                const status = row.revokedAt
                    ? 'revoked'
                    : row.acceptedAt
                      ? 'accepted'
                      : row.expiresAt.getTime() < nowMs
                        ? 'expired'
                        : 'open';
                return {
                    id: row.id,
                    email: row.email,
                    role: row.role,
                    memberId: row.memberId,
                    firstName: row.firstName,
                    lastName: row.lastName,
                    memberNumber: row.memberNumber,
                    status,
                    expiresAt: row.expiresAt.getTime(),
                    acceptedAt: row.acceptedAt?.getTime() ?? null,
                    revokedAt: row.revokedAt?.getTime() ?? null,
                    createdAt: row.createdAt.getTime(),
                };
            }),
        });
    });

    router.post('/', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const body = await c.req.json().catch(() => null);
        const parsed = CreateInvitationSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Einladungsdaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        if (
            parsed.data.role === 'admin' &&
            !hasPermission(currentUser.role, 'admin:manage_roles')
        ) {
            return c.json(
                { error: 'Nur Admins dürfen Admin-Einladungen erstellen.' },
                403,
            );
        }

        const [member] = await db
            .select()
            .from(members)
            .where(eq(members.id, parsed.data.memberId))
            .limit(1);

        if (!member) {
            return c.json({ error: 'Mitglied nicht gefunden.' }, 404);
        }
        if (!member.email) {
            return c.json(
                { error: 'Für dieses Mitglied ist keine E-Mail-Adresse hinterlegt.' },
                400,
            );
        }
        if (member.status === 'left') {
            return c.json(
                { error: 'Ausgetretene Mitglieder können nicht eingeladen werden.' },
                400,
            );
        }

        const [existingAccount] = await db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.memberId, member.id))
            .limit(1);

        if (existingAccount) {
            return c.json(
                { error: 'Dieses Mitglied besitzt bereits einen aktiven Zugang.' },
                409,
            );
        }

        const created = await createInvitationForMember(db, c.env, {
            memberId: member.id,
            email: member.email,
            firstName: member.firstName,
            role: parsed.data.role,
            invitedByUserId: currentUser.id,
            expiresInDays: parsed.data.expiresInDays,
        });

        await recordAuditEvent(db, {
            actor: currentUser,
            action: 'invitation.created',
            targetType: 'invitation',
            targetId: created.id,
            summary: `Einladung mit Rolle "${parsed.data.role}" für ${member.memberNumber ?? member.id.slice(0, 8)} erstellt`,
        });

        return c.json(
            {
                ok: true,
                invitation: {
                    id: created.id,
                    email: member.email.toLowerCase(),
                    role: parsed.data.role,
                    inviteUrl: created.inviteUrl,
                    expiresAt: created.expiresAt,
                },
            },
            201,
        );
    });

    router.delete('/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');

        const [existing] = await db
            .select({ id: invitations.id, acceptedAt: invitations.acceptedAt })
            .from(invitations)
            .where(eq(invitations.id, id))
            .limit(1);

        if (!existing) {
            return c.json({ error: 'Einladung nicht gefunden.' }, 404);
        }
        if (existing.acceptedAt) {
            return c.json(
                { error: 'Bereits angenommene Einladungen können nicht widerrufen werden.' },
                400,
            );
        }

        await db
            .update(invitations)
            .set({ revokedAt: new Date() })
            .where(eq(invitations.id, id));

        await recordAuditEvent(db, {
            actor: c.get('user'),
            action: 'invitation.revoked',
            targetType: 'invitation',
            targetId: id,
            summary: `Einladung ${id.slice(0, 8)} widerrufen`,
        });

        return c.json({ ok: true });
    });

    return router;
}
