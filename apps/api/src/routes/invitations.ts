import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { hashPassword } from 'better-auth/crypto';
import { AcceptInvitationSchema } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { runAtomicBatch } from '../db/atomic.js';
import { account, invitations, members, user } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { sha256Hex } from '../lib/crypto.js';

export function createInvitationRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/verify', async (c) => {
        const db = getDb(c);
        const token = c.req.query('token');
        if (!token || token.length < 16) {
            return c.json({ error: 'Ungültiger Einladungslink.' }, 400);
        }

        const tokenHash = await sha256Hex(token);
        const [invite] = await db
            .select({
                id: invitations.id,
                email: invitations.email,
                role: invitations.role,
                memberId: invitations.memberId,
                expiresAt: invitations.expiresAt,
                acceptedAt: invitations.acceptedAt,
                revokedAt: invitations.revokedAt,
            })
            .from(invitations)
            .where(eq(invitations.tokenHash, tokenHash))
            .limit(1);

        if (!invite || invite.revokedAt || invite.acceptedAt) {
            return c.json(
                { error: 'Dieser Einladungslink ist nicht mehr gültig.' },
                404,
            );
        }

        if (invite.expiresAt.getTime() < Date.now()) {
            return c.json(
                { error: 'Dieser Einladungslink ist abgelaufen.' },
                410,
            );
        }

        const [member] = await db
            .select({
                firstName: members.firstName,
                lastName: members.lastName,
            })
            .from(members)
            .where(eq(members.id, invite.memberId))
            .limit(1);

        return c.json({
            valid: true,
            email: invite.email,
            role: invite.role,
            firstName: member?.firstName ?? '',
            lastName: member?.lastName ?? '',
            expiresAt: invite.expiresAt.getTime(),
        });
    });

    router.post('/accept', async (c) => {
        const db = getDb(c);
        const body = await c.req.json().catch(() => null);
        const parsed = AcceptInvitationSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Bitte gib ein gültiges Passwort (mind. 10 Zeichen) ein.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const tokenHash = await sha256Hex(parsed.data.token);
        const [invite] = await db
            .select()
            .from(invitations)
            .where(eq(invitations.tokenHash, tokenHash))
            .limit(1);

        if (!invite || invite.revokedAt || invite.acceptedAt) {
            return c.json(
                { error: 'Dieser Einladungslink ist nicht mehr gültig.' },
                404,
            );
        }

        if (invite.expiresAt.getTime() < Date.now()) {
            return c.json(
                { error: 'Dieser Einladungslink ist abgelaufen.' },
                410,
            );
        }

        const [member] = await db
            .select({
                id: members.id,
                firstName: members.firstName,
                lastName: members.lastName,
                status: members.status,
            })
            .from(members)
            .where(eq(members.id, invite.memberId))
            .limit(1);

        if (!member || member.status === 'left') {
            return c.json(
                { error: 'Das verknüpfte Mitgliedsprofil ist nicht aktiv.' },
                403,
            );
        }

        const [existingUser] = await db
            .select({ id: user.id })
            .from(user)
            .where(eq(user.email, invite.email.toLowerCase()))
            .limit(1);

        if (existingUser) {
            return c.json(
                { error: 'Für diese E-Mail-Adresse existiert bereits ein Zugang.' },
                409,
            );
        }

        const now = new Date();
        const userId = crypto.randomUUID();
        const passwordHash = await hashPassword(parsed.data.password);

        await runAtomicBatch(db, [
            db.insert(user).values({
                id: userId,
                name: `${member.firstName} ${member.lastName}`.trim(),
                email: invite.email.toLowerCase(),
                emailVerified: true,
                role: invite.role,
                memberId: member.id,
                banned: false,
                privacyAcceptedAt: parsed.data.privacyPolicyVersion ? now : null,
                privacyPolicyVersion: parsed.data.privacyPolicyVersion ?? null,
                createdAt: now,
                updatedAt: now,
            }),
            db.insert(account).values({
                id: crypto.randomUUID(),
                accountId: userId,
                providerId: 'credential',
                userId,
                password: passwordHash,
                createdAt: now,
                updatedAt: now,
            }),
            db
                .update(invitations)
                .set({ acceptedAt: now })
                .where(eq(invitations.id, invite.id)),
        ]);

        return c.json({ ok: true, email: invite.email.toLowerCase() }, 201);
    });

    return router;
}
