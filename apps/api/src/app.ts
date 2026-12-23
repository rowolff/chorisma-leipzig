import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createDb, type AppDb } from './db/index.js';
import type { AppBindings } from './env.js';
import { createAuth } from './lib/auth.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createBoardRoutes } from './routes/board.js';
import { createDirectoryRoutes } from './routes/directory.js';
import { createInvitationRoutes } from './routes/invitations.js';
import { createMeRoutes } from './routes/me.js';
import { createRehearsalRoutes } from './routes/rehearsals.js';

export function createApp(dbOverride?: AppDb) {
    const app = new Hono<AppBindings>();
    const getDb = (c: { env: AppBindings['Bindings'] }): AppDb =>
        dbOverride ?? createDb(c.env.DB);

    app.use('/api/*', async (c, next) => {
        const allowedOrigins = new Set([
            c.env.APP_URL,
            'http://localhost:5173',
            'http://127.0.0.1:5173',
        ]);
        const corsMiddleware = cors({
            origin: (origin) => (allowedOrigins.has(origin) ? origin : ''),
            allowHeaders: ['Content-Type', 'Authorization'],
            allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
            exposeHeaders: ['set-auth-token'],
            credentials: true,
        });
        return corsMiddleware(c, next);
    });

    // Health-Check (öffentlich, keine Vereinsdaten)
    app.get('/api/health', (c) => {
        return c.json({
            ok: true,
            service: 'chorisma-api',
            env: c.env.APP_ENV,
            emailMode: c.env.EMAIL_MODE,
        });
    });

    // Strictly Invite-Only: öffentliche Registrierung explizit blockieren
    app.all('/api/auth/sign-up/*', (c) => {
        return c.json(
            {
                error: 'Öffentliche Registrierung ist deaktiviert. Zugang nur per persönlicher Einladung.',
            },
            403,
        );
    });
    app.all('/api/auth/sign-up', (c) => {
        return c.json(
            {
                error: 'Öffentliche Registrierung ist deaktiviert. Zugang nur per persönlicher Einladung.',
            },
            403,
        );
    });

    // Better Auth (HttpOnly Cookies + Bearer Token Plugin)
    app.on(['GET', 'POST'], '/api/auth/*', (c) => {
        const auth = createAuth(c.env, getDb(c));
        return auth.handler(c.req.raw);
    });

    // Einladungs-Verifizierung & -Annahme (öffentlich mit Einmal-Token)
    app.route('/api/invitations', createInvitationRoutes(getDb));

    // Geschützte API-Routen
    const { requireAuth, requirePermission } = createAuthMiddleware(getDb);

    app.use('/api/me', requireAuth);
    app.use('/api/me/*', requireAuth);
    app.route('/api/me', createMeRoutes(getDb));

    app.use('/api/directory', requireAuth, requirePermission('directory:read'));
    app.use('/api/directory/*', requireAuth, requirePermission('directory:read'));
    app.route('/api/directory', createDirectoryRoutes(getDb));

    app.use('/api/rehearsals', requireAuth, requirePermission('rehearsal:read'));
    app.use('/api/rehearsals/*', requireAuth, requirePermission('rehearsal:read'));
    app.route('/api/rehearsals', createRehearsalRoutes(getDb));

    app.use('/api/board', requireAuth, requirePermission('members:read_all'));
    app.use('/api/board/*', requireAuth, requirePermission('members:read_all'));
    app.route('/api/board', createBoardRoutes(getDb));

    return app;
}
