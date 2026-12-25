import { desc, eq, isNotNull } from 'drizzle-orm';
import type { MemberStatus, Tariff, UserRole } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { duesSettings, invitations, members } from '../db/schema.js';
import type { Env } from '../env.js';
import { generateSecureToken, sha256Hex } from './crypto.js';
import { sendEmail } from './email.js';
import { renderChorismaEmailHtml } from './email-template.js';

export function normalizeNullable(value: string | null | undefined): string | null {
    if (value === undefined || value === null) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

export function todayIsoDate(now = new Date()): string {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Ermittelt die nächste fortlaufende Mitgliedsnummer (z. B. M-026).
 */
export async function getNextMemberNumber(db: AppDb): Promise<string> {
    const rows = await db
        .select({ memberNumber: members.memberNumber })
        .from(members)
        .where(isNotNull(members.memberNumber));

    let maxNum = 0;
    for (const row of rows) {
        if (!row.memberNumber) continue;
        const match = /^M-(\d+)$/i.exec(row.memberNumber.trim());
        if (match) {
            const parsed = Number.parseInt(match[1]!, 10);
            if (parsed > maxNum) maxNum = parsed;
        }
    }

    return `M-${String(maxNum + 1).padStart(3, '0')}`;
}

export function computeAmountDueCents(
    status: MemberStatus,
    tariff: Tariff,
    settings: {
        fullAmountCents: number;
        reducedAmountCents: number;
        passiveAmountCents: number;
    },
): number {
    if (tariff === 'exempt') return 0;
    if (status === 'passive') return settings.passiveAmountCents;
    if (tariff === 'reduced') return settings.reducedAmountCents;
    return settings.fullAmountCents;
}

export async function ensureDuesSettingsForYear(db: AppDb, year: number) {
    const [existing] = await db
        .select()
        .from(duesSettings)
        .where(eq(duesSettings.year, year))
        .limit(1);

    if (existing) return existing;

    const [latest] = await db
        .select()
        .from(duesSettings)
        .orderBy(desc(duesSettings.year))
        .limit(1);

    const now = new Date();
    const created = {
        year,
        fullAmountCents: latest?.fullAmountCents ?? 20000,
        reducedAmountCents: latest?.reducedAmountCents ?? 13000,
        passiveAmountCents: latest?.passiveAmountCents ?? 6000,
        notes: `Automatisch angelegt für ${year}`,
        createdAt: now,
        updatedAt: now,
    };

    await db.insert(duesSettings).values(created);
    return created;
}

export async function createInvitationForMember(
    db: AppDb,
    env: Env,
    options: {
        memberId: string;
        email: string;
        firstName: string;
        role: UserRole;
        invitedByUserId: string;
        expiresInDays?: number;
    },
): Promise<{
    id: string;
    token: string;
    inviteUrl: string;
    expiresAt: number;
}> {
    const now = new Date();
    const days = options.expiresInDays ?? 14;
    const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const token = generateSecureToken(24);
    const tokenHash = await sha256Hex(token);
    const id = crypto.randomUUID();
    const normalizedEmail = options.email.trim().toLowerCase();

    await db.insert(invitations).values({
        id,
        tokenHash,
        email: normalizedEmail,
        memberId: options.memberId,
        role: options.role,
        invitedByUserId: options.invitedByUserId,
        expiresAt,
        createdAt: now,
    });

    const baseUrl = env.APP_URL.replace(/\/$/, '');
    const inviteUrl = `${baseUrl}/invite?token=${token}`;
    const greeting = `Hallo ${options.firstName},`;
    const bodyMarkdown = [
        'du wurdest für die interne Mitglieder-App von **CHORisma Leipzig e.V.** eingeladen.',
        `Über deinen persönlichen Einmal-Link kannst du dein Passwort festlegen und dich direkt anmelden. Der Link ist **${days} Tage** gültig.`,
    ].join('\n\n');

    await sendEmail(env, {
        to: normalizedEmail,
        toName: options.firstName,
        subject: 'Einladung zur CHORisma Leipzig Mitglieder-App',
        text: [
            greeting,
            '',
            'du wurdest für die Mitglieder-App von CHORisma Leipzig e.V. eingeladen.',
            `Über diesen persönlichen Einmal-Link kannst du dein Passwort festlegen: ${inviteUrl}`,
            '',
            `Der Link ist ${days} Tage gültig.`,
        ].join('\n'),
        html: renderChorismaEmailHtml({
            preheader: `Einladung zur CHORisma Leipzig Mitglieder-App (${days} Tage gültig)`,
            eyebrow: 'CHORisma Leipzig e.V. · Einladung',
            headline: 'Willkommen in der Mitglieder-App',
            greeting,
            bodyMarkdown,
            cta: {
                label: 'Zugang jetzt aktivieren',
                url: inviteUrl,
            },
            closingLines: ['Herzliche Grüße', 'Dein Vorstand · CHORisma Leipzig e.V.'],
            appUrl: baseUrl,
        }),
    });

    return {
        id,
        token,
        inviteUrl,
        expiresAt: expiresAt.getTime(),
    };
}
