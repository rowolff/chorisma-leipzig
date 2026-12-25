import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index.js';
import * as dbSchema from '../db/schema.js';
import type { Env } from '../env.js';
import { sendEmail } from './email.js';
import { renderChorismaEmailHtml } from './email-template.js';
import { getAllowedOrigins } from './origins.js';

const LOCAL_DEV_FALLBACK_SECRET =
    'local-dev-only-secret-change-in-staging-and-prod-32chars';

export function resolveAuthSecret(env: Env): string {
    if (env.BETTER_AUTH_SECRET && env.BETTER_AUTH_SECRET.length >= 32) {
        return env.BETTER_AUTH_SECRET;
    }
    if (env.APP_ENV === 'local') {
        return LOCAL_DEV_FALLBACK_SECRET;
    }
    throw new Error(
        'BETTER_AUTH_SECRET fehlt oder ist zu kurz (mind. 32 Zeichen erforderlich).',
    );
}

export function createAuth(env: Env, dbOverride?: ReturnType<typeof createDb>) {
    const db = dbOverride ?? createDb(env.DB);
    const baseURL = env.BETTER_AUTH_URL || env.APP_URL || 'http://localhost:8787';

    return betterAuth({
        appName: 'CHORisma Leipzig e.V.',
        baseURL,
        basePath: '/api/auth',
        secret: resolveAuthSecret(env),
        trustedOrigins: getAllowedOrigins(env),
        database: drizzleAdapter(db, {
            provider: 'sqlite',
            schema: {
                user: dbSchema.user,
                session: dbSchema.session,
                account: dbSchema.account,
                verification: dbSchema.verification,
            },
        }),
        // Strictly Invite-Only: keine öffentliche Registrierung!
        emailAndPassword: {
            enabled: true,
            disableSignUp: true,
            minPasswordLength: 10,
            maxPasswordLength: 128,
            async sendResetPassword({ user: targetUser, url }) {
                const greeting = `Hallo ${targetUser.name},`;
                const bodyMarkdown = [
                    'du hast ein Zurücksetzen deines Passworts für die CHORisma-Mitglieder-App angefordert.',
                    'Falls du diese Anfrage nicht gestellt hast, kannst du diese Nachricht einfach ignorieren – dein aktuelles Passwort bleibt unverändert.',
                ].join('\n\n');
                await sendEmail(env, {
                    to: targetUser.email,
                    toName: targetUser.name,
                    subject: 'CHORisma Leipzig – Passwort zurücksetzen',
                    text: [
                        greeting,
                        '',
                        'du hast ein Zurücksetzen deines Passworts für die CHORisma-App angefordert.',
                        `Link: ${url}`,
                        '',
                        'Falls du das nicht warst, ignoriere diese Nachricht einfach.',
                    ].join('\n'),
                    html: renderChorismaEmailHtml({
                        preheader: 'Link zum Zurücksetzen deines Passworts für die CHORisma-App',
                        eyebrow: 'CHORisma Leipzig e.V. · Passwort zurücksetzen',
                        headline: 'Neues Passwort festlegen',
                        greeting,
                        bodyMarkdown,
                        cta: {
                            label: 'Neues Passwort festlegen',
                            url,
                        },
                        closingLines: ['Herzliche Grüße', 'CHORisma Leipzig e.V.'],
                        appUrl: env.APP_URL,
                    }),
                });
            },
        },
        user: {
            additionalFields: {
                role: {
                    type: 'string',
                    required: false,
                    defaultValue: 'member',
                    input: false,
                },
                memberId: {
                    type: 'string',
                    required: false,
                    input: false,
                },
                banned: {
                    type: 'boolean',
                    required: false,
                    defaultValue: false,
                    input: false,
                },
                banReason: {
                    type: 'string',
                    required: false,
                    input: false,
                },
            },
        },
        session: {
            expiresIn: 60 * 60 * 24 * 14, // 14 Tage
            updateAge: 60 * 60 * 24, // 1 Tag
            cookieCache: {
                enabled: false,
            },
        },
        advanced: {
            defaultCookieAttributes: {
                httpOnly: true,
                sameSite: 'lax',
                secure: env.APP_ENV !== 'local',
                path: '/',
            },
        },
        databaseHooks: {
            session: {
                create: {
                    async before(newSession) {
                        const [foundUser] = await db
                            .select({
                                id: dbSchema.user.id,
                                banned: dbSchema.user.banned,
                                memberId: dbSchema.user.memberId,
                            })
                            .from(dbSchema.user)
                            .where(eq(dbSchema.user.id, newSession.userId))
                            .limit(1);

                        if (!foundUser || foundUser.banned) {
                            return false;
                        }

                        if (foundUser.memberId) {
                            const [linkedMember] = await db
                                .select({ status: dbSchema.members.status })
                                .from(dbSchema.members)
                                .where(eq(dbSchema.members.id, foundUser.memberId))
                                .limit(1);

                            if (linkedMember?.status === 'left') {
                                return false;
                            }
                        }

                        return { data: newSession };
                    },
                },
            },
        },
        plugins: [
            // Bearer-Token-Unterstützung für künftige native iOS/Android-Apps
            bearer(),
        ],
    });
}

export type AppAuth = ReturnType<typeof createAuth>;
