import { z } from 'zod';

/**
 * Aktuelle Version der Datenschutzerklärung.
 * Bei wesentlichen Änderungen (z. B. Start Phase 2 / E-Mail-Versand) hochzählen,
 * damit Geräte-Hinweis & serverseitige Bestätigung erneut ausgelöst werden.
 */
export const CURRENT_PRIVACY_POLICY_VERSION = '2026-12-v4';

export const IMPRINT_INFO = {
    organizationName: 'Chorisma e. V.',
    registerCourt: 'Amtsgericht Leipzig',
    registerNumber: 'VR 3338',
    addressLines: [
        'Chorisma e. V.',
        'c/o Michael Haffner',
        'Philipp-Reis-Str. 83',
        '04179 Leipzig',
    ],
    boardMembers: ['Sandy Krause', 'Robert Wolff', 'Martin Helbig'],
    boardRepresentationNote: 'jeweils einzelvertretungsberechtigt',
    email: 'chorisma2000@gmail.com',
    website: 'https://www.chorisma-leipzig.de/',
} as const;

export const AcceptPrivacyPolicySchema = z.object({
    version: z.string().min(1).max(32),
});
export type AcceptPrivacyPolicy = z.infer<typeof AcceptPrivacyPolicySchema>;

export const ErrorTelemetrySourceSchema = z.enum([
    'window_error',
    'unhandled_rejection',
    'svelte_error',
    'api_error',
    'server_error',
]);
export type ErrorTelemetrySource = z.infer<typeof ErrorTelemetrySourceSchema>;

export const ReportClientErrorSchema = z.object({
    source: z.enum([
        'window_error',
        'unhandled_rejection',
        'svelte_error',
        'api_error',
    ]),
    severity: z.enum(['error', 'warn']).default('error'),
    message: z.string().min(1).max(500),
    stack: z.string().max(4000).optional(),
    route: z.string().min(1).max(200),
    statusCode: z.number().int().min(100).max(599).optional(),
    browserFamily: z.string().max(40).optional(),
    osFamily: z.string().max(40).optional(),
    appVersion: z.string().max(40).optional(),
});
export type ReportClientError = z.infer<typeof ReportClientErrorSchema>;
