import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { createDb, type AppDb } from './db/index.js';
import type { AppBindings } from './env.js';
import { createAuth } from './lib/auth.js';
import { getAllowedOrigins } from './lib/origins.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createRateLimitMiddleware } from './middleware/rate-limit.js';
import { createBoardAbsenceRoutes } from './routes/board-absences.js';
import { createBoardAuditRoutes } from './routes/board-audit.js';
import { createBoardBirthdayRoutes } from './routes/board-birthdays.js';
import { createBoardDuesRoutes } from './routes/board-dues.js';
import { createBoardInvitationRoutes } from './routes/board-invitations.js';
import { createBoardMemberRoutes } from './routes/board-members.js';
import { createBoardRehearsalRoutes } from './routes/board-rehearsals.js';
import { createBoardTrialRoutes } from './routes/board-trials.js';
import { createBoardRoutes } from './routes/board.js';
import { createDirectoryRoutes } from './routes/directory.js';
import { createInvitationRoutes } from './routes/invitations.js';
import { createMeRoutes } from './routes/me.js';
import {
    createBoardNewsRoutes,
    createMemberNewsRoutes,
} from './routes/news.js';
import { createRehearsalRoutes } from './routes/rehearsals.js';
import {
    createBoardTelemetryRoutes,
    createPublicTelemetryRoutes,
    recordAnonymizedError,
} from './routes/telemetry.js';
import type { EmailSenderOptions } from './lib/email.js';
import { sanitizeRoutePath, scrubPii } from './lib/pii-scrub.js';
import {
    wrapR2Bucket,
    type AttachmentStorage,
} from './services/news-service.js';

export interface CreateAppOptions {
    storageOverride?: AttachmentStorage;
    emailOptions?: EmailSenderOptions;
}

export function createApp(dbOverride?: AppDb, options?: CreateAppOptions) {
    const app = new Hono<AppBindings>();
    const getDb = (c: { env: AppBindings['Bindings'] }): AppDb =>
        dbOverride ?? createDb(c.env.DB);
    const getStorage = (c: {
        env: AppBindings['Bindings'];
    }): AttachmentStorage | null =>
        options?.storageOverride ?? wrapR2Bucket(c.env.ATTACHMENTS);

    app.use(
        '/api/*',
        secureHeaders({
            xFrameOptions: 'DENY',
            xContentTypeOptions: 'nosniff',
            referrerPolicy: 'no-referrer',
            strictTransportSecurity: 'max-age=31536000; includeSubDomains',
            permissionsPolicy: {
                camera: [],
                microphone: [],
                geolocation: [],
                payment: [],
            },
        }),
    );

    app.use('/api/*', async (c, next) => {
        const allowedOrigins = new Set(getAllowedOrigins(c.env));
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

    // Rate-Limiting auf öffentlichen Auth-, Einladungs- & Telemetrie-Endpunkten
    app.use(
        '/api/auth/sign-in/*',
        createRateLimitMiddleware(getDb, {
            bucket: 'auth:signin',
            maxRequests: 15,
            windowSeconds: 15 * 60,
        }),
    );
    app.use(
        '/api/auth/request-password-reset',
        createRateLimitMiddleware(getDb, {
            bucket: 'auth:reset',
            maxRequests: 5,
            windowSeconds: 15 * 60,
        }),
    );
    app.use(
        '/api/invitations/*',
        createRateLimitMiddleware(getDb, {
            bucket: 'invitations',
            maxRequests: 15,
            windowSeconds: 15 * 60,
        }),
    );
    app.use(
        '/api/telemetry/*',
        createRateLimitMiddleware(getDb, {
            bucket: 'telemetry',
            maxRequests: 30,
            windowSeconds: 15 * 60,
        }),
    );

    // Better Auth (HttpOnly Cookies + Bearer Token Plugin)
    app.on(['GET', 'POST'], '/api/auth/*', (c) => {
        const auth = createAuth(c.env, getDb(c));
        return auth.handler(c.req.raw);
    });

    // Einladungs-Verifizierung & -Annahme (öffentlich mit Einmal-Token)
    app.route('/api/invitations', createInvitationRoutes(getDb));

    // Anonymisierte Fehler-Telemetrie (öffentlich für Pre-Login-Fehler, ohne PII)
    app.route('/api/telemetry', createPublicTelemetryRoutes(getDb));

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

    app.use('/api/news', requireAuth, requirePermission('news:read'));
    app.use('/api/news/*', requireAuth, requirePermission('news:read'));
    app.route('/api/news', createMemberNewsRoutes(getDb, getStorage));

    // Board-/Verwaltungsrouten: Basis-Auth + feingranulare RBAC je Bereich
    // (damit `choir_director` News & Proben verwalten kann, aber keinen Zugriff auf Finanzen/Mitglieder hat)
    app.use('/api/board', requireAuth);
    app.use('/api/board/*', requireAuth);

    app.use('/api/board/summary', requirePermission('rehearsal:manage'));
    app.route('/api/board', createBoardRoutes(getDb));

    app.use('/api/board/news', requirePermission('news:manage'));
    app.use('/api/board/news/*', requirePermission('news:manage'));
    app.route(
        '/api/board/news',
        createBoardNewsRoutes(getDb, getStorage, options?.emailOptions),
    );

    app.use('/api/board/invitations', requirePermission('invitations:manage'));
    app.use('/api/board/invitations/*', requirePermission('invitations:manage'));
    app.route('/api/board/invitations', createBoardInvitationRoutes(getDb));

    app.use('/api/board/trials', requirePermission('members:manage'));
    app.use('/api/board/trials/*', requirePermission('members:manage'));
    app.route('/api/board/trials', createBoardTrialRoutes(getDb));

    app.use('/api/board/members', requirePermission('members:manage'));
    app.use('/api/board/members/*', requirePermission('members:manage'));
    app.route('/api/board/members', createBoardMemberRoutes(getDb));

    app.use('/api/board/rehearsals', requirePermission('rehearsal:manage'));
    app.use('/api/board/rehearsals/*', requirePermission('rehearsal:manage'));
    app.route('/api/board/rehearsals', createBoardRehearsalRoutes(getDb));

    app.use('/api/board/absences', requirePermission('rehearsal:manage'));
    app.use('/api/board/absences/*', requirePermission('rehearsal:manage'));
    app.route('/api/board/absences', createBoardAbsenceRoutes(getDb));

    app.use('/api/board/dues', requirePermission('dues:manage'));
    app.use('/api/board/dues/*', requirePermission('dues:manage'));
    app.route('/api/board/dues', createBoardDuesRoutes(getDb));

    app.use('/api/board/birthdays', requirePermission('birthdays:manage'));
    app.use('/api/board/birthdays/*', requirePermission('birthdays:manage'));
    app.route('/api/board/birthdays', createBoardBirthdayRoutes(getDb));

    app.use('/api/board/audit', requirePermission('audit:read'));
    app.use('/api/board/audit/*', requirePermission('audit:read'));
    app.route('/api/board/audit', createBoardAuditRoutes(getDb));

    app.use('/api/board/telemetry', requirePermission('admin:manage_roles'));
    app.use('/api/board/telemetry/*', requirePermission('admin:manage_roles'));
    app.route('/api/board/telemetry', createBoardTelemetryRoutes(getDb));

    // Globaler, PII-freier Error-Handler für unerwartete Serverfehler
    app.onError(async (err, c) => {
        const route = sanitizeRoutePath(c.req.path);
        const safeMessage = scrubPii(err.message || 'Internal Server Error', 500);
        const safeStack = err.stack ? scrubPii(err.stack, 3500) : null;

        console.error(
            JSON.stringify({
                event: 'api_unhandled_error',
                route,
                method: c.req.method,
                message: safeMessage,
            }),
        );

        try {
            await recordAnonymizedError(getDb(c), {
                source: 'server_error',
                severity: 'error',
                message: safeMessage,
                stack: safeStack,
                route,
                statusCode: 500,
            });
        } catch {
            // Telemetrie-Ausfall darf niemals die Fehlerantwort blockieren
        }

        return c.json(
            { error: 'Ein interner Serverfehler ist aufgetreten.' },
            500,
        );
    });

    return app;
}
