import type { MiddlewareHandler } from 'hono';
import { eq } from 'drizzle-orm';
import {
    hasPermission,
    type Permission,
    type UserRole,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { members, user as userTable } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { createAuth } from '../lib/auth.js';

export function createAuthMiddleware(getDb: (c: { env: AppBindings['Bindings'] }) => AppDb) {
    const requireAuth: MiddlewareHandler<AppBindings> = async (c, next) => {
        const db = getDb(c);
        const auth = createAuth(c.env, db);
        const sessionData = await auth.api.getSession({
            headers: c.req.raw.headers,
        });

        if (!sessionData?.user || !sessionData.session) {
            return c.json(
                { error: 'Nicht angemeldet. Bitte melde dich zuerst an.' },
                401,
            );
        }

        const [dbUser] = await db
            .select({
                id: userTable.id,
                email: userTable.email,
                name: userTable.name,
                role: userTable.role,
                memberId: userTable.memberId,
                banned: userTable.banned,
                privacyAcceptedAt: userTable.privacyAcceptedAt,
                privacyPolicyVersion: userTable.privacyPolicyVersion,
            })
            .from(userTable)
            .where(eq(userTable.id, sessionData.user.id))
            .limit(1);

        if (!dbUser || dbUser.banned) {
            return c.json(
                { error: 'Dein Zugang wurde gesperrt. Bitte wende dich an den Vorstand.' },
                403,
            );
        }

        if (dbUser.memberId) {
            const [linkedMember] = await db
                .select({ status: members.status })
                .from(members)
                .where(eq(members.id, dbUser.memberId))
                .limit(1);

            if (linkedMember?.status === 'left') {
                return c.json(
                    { error: 'Dein Zugang ist nach Austritt deaktiviert.' },
                    403,
                );
            }
        }

        c.set('user', {
            id: dbUser.id,
            email: dbUser.email,
            name: dbUser.name,
            role: dbUser.role as UserRole,
            memberId: dbUser.memberId,
            banned: dbUser.banned,
            privacyAcceptedAt: dbUser.privacyAcceptedAt?.getTime() ?? null,
            privacyPolicyVersion: dbUser.privacyPolicyVersion ?? null,
        });
        c.set('sessionId', sessionData.session.id);

        await next();
    };

    const requirePermission = (
        permission: Permission,
    ): MiddlewareHandler<AppBindings> => {
        return async (c, next) => {
            const currentUser = c.get('user');
            if (!currentUser) {
                return c.json({ error: 'Nicht angemeldet.' }, 401);
            }
            if (!hasPermission(currentUser.role, permission)) {
                return c.json(
                    { error: 'Keine Berechtigung für diese Aktion.' },
                    403,
                );
            }
            await next();
        };
    };

    return { requireAuth, requirePermission };
}
