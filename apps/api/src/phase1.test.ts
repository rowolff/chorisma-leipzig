import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { getPaymentDueDateInfo } from '@chorisma/shared';
import { createApp } from './app.js';
import type { AppDb } from './db/index.js';
import { schema } from './db/schema.js';
import { DEV_SEED_PASSWORD, seedDatabase } from './db/seed.js';
import type { Env } from './env.js';

const testEnv: Env = {
    DB: {} as D1Database,
    APP_ENV: 'local',
    APP_URL: 'http://localhost:5173',
    EMAIL_MODE: 'mock',
    EMAIL_FROM: 'CHORisma Test <noreply@example.test>',
    EMAIL_REPLY_TO: 'chorisma2000@gmail.com',
    ALLOW_SEED: 'true',
    BETTER_AUTH_SECRET:
        'test-secret-for-vitest-only-must-be-at-least-32-chars',
    BETTER_AUTH_URL: 'http://localhost:8787',
};

function applyDrizzleMigrations(sqlite: Database.Database): void {
    const __filename = fileURLToPath(import.meta.url);
    const migrationsDir = path.resolve(path.dirname(__filename), '../drizzle');
    const sqlFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

    for (const file of sqlFiles) {
        const sqlContent = fs.readFileSync(
            path.join(migrationsDir, file),
            'utf-8',
        );
        const statements = sqlContent
            .split('--> statement-breakpoint')
            .map((s) => s.trim())
            .filter(Boolean);
        for (const stmt of statements) {
            sqlite.exec(stmt);
        }
    }
}

async function signIn(
    app: ReturnType<typeof createApp>,
    email: string,
    password = DEV_SEED_PASSWORD,
): Promise<string> {
    const res = await app.request(
        '/api/auth/sign-in/email',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'http://localhost:5173',
            },
            body: JSON.stringify({ email, password }),
        },
        testEnv,
    );
    expect(res.status).toBe(200);
    const token = res.headers.get('set-auth-token');
    expect(token).toBeTruthy();
    return token!;
}

describe('Phase 1 Vorstands-Verwaltung, Proben-Tracking & Finanzen', () => {
    let sqlite: Database.Database;
    let db: ReturnType<typeof drizzle<typeof schema>>;
    let app: ReturnType<typeof createApp>;
    let memberToken: string;
    let boardToken: string;
    let adminToken: string;

    beforeAll(async () => {
        sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(sqlite);
        db = drizzle(sqlite, { schema });
        await seedDatabase(db);
        app = createApp(db as unknown as AppDb);

        memberToken = await signIn(app, 'mitglied@example.test');
        boardToken = await signIn(app, 'vorstand@example.test');
        adminToken = await signIn(app, 'admin@example.test');
    });

    it('sperrt alle Vorstands-Endpunkte für normale Mitglieder (403)', async () => {
        const endpoints = [
            '/api/board/trials',
            '/api/board/members',
            '/api/board/rehearsals',
            '/api/board/absences',
            '/api/board/dues',
            '/api/board/birthdays',
            '/api/board/invitations',
        ];
        for (const url of endpoints) {
            const res = await app.request(
                url,
                { headers: { Authorization: `Bearer ${memberToken}` } },
                testEnv,
            );
            expect(res.status, `Erwartet 403 für ${url}`).toBe(403);
        }
    });

    it('zählt Schnupper-Proben automatisch und führt 1-Klick-Vollaufnahme (promote) durch', async () => {
        const listRes = await app.request(
            '/api/board/trials',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(listRes.status).toBe(200);
        const listData = (await listRes.json()) as {
            trials: Array<{
                id: string;
                firstName: string;
                attendedCount: number;
            }>;
        };
        expect(listData.trials.length).toBe(3);
        const greta = listData.trials.find((t) => t.firstName === 'Greta');
        expect(greta).toBeDefined();
        expect(greta!.attendedCount).toBe(3);

        // 1-Klick-Vollaufnahme mit Beitrag + Invite
        const promoteRes = await app.request(
            `/api/board/trials/${greta!.id}/promote`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    tariff: 'reduced',
                    paymentInterval: 'half_yearly',
                    createInvite: true,
                    inviteRole: 'member',
                }),
            },
            testEnv,
        );
        expect(promoteRes.status).toBe(200);
        const promoted = (await promoteRes.json()) as {
            memberNumber: string;
            amountDueCents: number;
            invitation: { inviteUrl: string } | null;
        };
        expect(promoted.memberNumber).toBe('M-026');
        expect(promoted.amountDueCents).toBe(12000);
        expect(promoted.invitation?.inviteUrl).toContain('/invite?token=');

        // Einladungs-Token direkt verifizierbar
        const inviteToken = new URL(promoted.invitation!.inviteUrl).searchParams.get(
            'token',
        );
        const verifyRes = await app.request(
            `/api/invitations/verify?token=${inviteToken}`,
            {},
            testEnv,
        );
        expect(verifyRes.status).toBe(200);
    });

    it('generiert Donnerstagsproben-Serien idempotent und erlaubt manuellen Check-in', async () => {
        const genRes = await app.request(
            '/api/board/rehearsals/generate',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    fromDate: '2027-02-01',
                    toDate: '2027-02-28',
                    startTime: '19:00',
                    endTime: '21:00',
                    location: 'Testsaal Leipzig',
                }),
            },
            testEnv,
        );
        expect(genRes.status).toBe(201);
        const genData = (await genRes.json()) as {
            createdCount: number;
            createdDates: string[];
        };
        // Februar 2027 hat 4 Donnerstage: 04., 11., 18., 25.
        expect(genData.createdCount).toBe(4);
        expect(genData.createdDates).toEqual([
            '2027-02-04',
            '2027-02-11',
            '2027-02-18',
            '2027-02-25',
        ]);

        // Zweiter Aufruf überspringt bereits existierende Termine
        const genAgain = await app.request(
            '/api/board/rehearsals/generate',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    fromDate: '2027-02-01',
                    toDate: '2027-02-28',
                }),
            },
            testEnv,
        );
        const againData = (await genAgain.json()) as {
            createdCount: number;
            skippedCount: number;
        };
        expect(againData.createdCount).toBe(0);
        expect(againData.skippedCount).toBe(4);

        // Detailansicht & manueller Check-in
        const listRes = await app.request(
            '/api/board/rehearsals',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        const list = (await listRes.json()) as {
            rehearsals: Array<{ id: string; rehearsalDate: string }>;
        };
        const feb4 = list.rehearsals.find((r) => r.rehearsalDate === '2027-02-04')!;

        const detailBefore = (await (
            await app.request(
                `/api/board/rehearsals/${feb4.id}`,
                { headers: { Authorization: `Bearer ${boardToken}` } },
                testEnv,
            )
        ).json()) as {
            present: unknown[];
            unexcused: Array<{ memberId: string }>;
        };
        expect(detailBefore.present.length).toBe(0);
        const sampleMemberId = detailBefore.unexcused[0]!.memberId;

        const checkinRes = await app.request(
            `/api/board/rehearsals/${feb4.id}/manual-checkin`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({ memberId: sampleMemberId, checkedIn: true }),
            },
            testEnv,
        );
        expect(checkinRes.status).toBe(200);

        const detailAfter = (await (
            await app.request(
                `/api/board/rehearsals/${feb4.id}`,
                { headers: { Authorization: `Bearer ${boardToken}` } },
                testEnv,
            )
        ).json()) as { present: Array<{ memberId: string }> };
        expect(detailAfter.present.some((p) => p.memberId === sampleMemberId)).toBe(
            true,
        );
    });

    it('erkennt Fehlzeiten-Streaks im Fehlzeiten-Radar und speichert Kontakt-Notizen', async () => {
        const res = await app.request(
            '/api/board/absences?minStreak=3',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(res.status).toBe(200);
        const data = (await res.json()) as {
            entries: Array<{
                memberId: string;
                memberNumber: string | null;
                consecutiveMissed: number;
                consecutiveUnexcused: number;
            }>;
        };
        const m017 = data.entries.find((e) => e.memberNumber === 'M-017');
        expect(m017).toBeDefined();
        expect(m017!.consecutiveMissed).toBe(4);
        expect(m017!.consecutiveUnexcused).toBe(4);

        const outreachRes = await app.request(
            `/api/board/absences/${m017!.memberId}/outreach`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    note: 'Angeschrieben wegen möglichem Wechsel auf passiv',
                }),
            },
            testEnv,
        );
        expect(outreachRes.status).toBe(200);
    });

    it('führt Jahreswechsel-Assistent (rollover) aus und verbucht Ratenzahlungen in Cent', async () => {
        const rolloverRes = await app.request(
            '/api/board/dues/rollover',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    targetYear: 2027,
                    fullAmountCents: 20000,
                    reducedAmountCents: 13000,
                    passiveAmountCents: 6000,
                    notes: 'Beitragsanpassung 2027',
                }),
            },
            testEnv,
        );
        expect(rolloverRes.status).toBe(201);
        const roll = (await rolloverRes.json()) as { createdCount: number };
        expect(roll.createdCount).toBeGreaterThanOrEqual(20);

        const duesRes = await app.request(
            '/api/board/dues?year=2027',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(duesRes.status).toBe(200);
        const dues = (await duesRes.json()) as {
            items: Array<{
                assessmentId: string;
                amountDueCents: number;
                balanceCents: number;
            }>;
        };
        const firstPayable = dues.items.find((i) => i.amountDueCents === 20000)!;
        expect(firstPayable).toBeDefined();

        // Teilzahlung 100,00 € (10000 Cent)
        const payRes = await app.request(
            '/api/board/dues/payments',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    assessmentId: firstPayable.assessmentId,
                    amountCents: 10000,
                    paidAt: '2027-01-15',
                    method: 'bank_transfer',
                    reference: '1. Rate 2027',
                }),
            },
            testEnv,
        );
        expect(payRes.status).toBe(201);
        const payData = (await payRes.json()) as { id: string };

        const afterPay = (await (
            await app.request(
                '/api/board/dues?year=2027',
                { headers: { Authorization: `Bearer ${boardToken}` } },
                testEnv,
            )
        ).json()) as {
            items: Array<{
                assessmentId: string;
                amountPaidCents: number;
                balanceCents: number;
            }>;
        };
        const updated = afterPay.items.find(
            (i) => i.assessmentId === firstPayable.assessmentId,
        )!;
        expect(updated.amountPaidCents).toBe(10000);
        expect(updated.balanceCents).toBe(10000);

        // Storno
        const delRes = await app.request(
            `/api/board/dues/payments/${payData.id}`,
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${boardToken}` },
            },
            testEnv,
        );
        expect(delRes.status).toBe(200);
    });

    it('verwaltet Geburtstagsliste (Schokolade besorgt/überreicht)', async () => {
        const res = await app.request(
            '/api/board/birthdays?year=2026',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(res.status).toBe(200);
        const data = (await res.json()) as {
            entries: Array<{
                memberId: string;
                chocolateWish: string | null;
                bought: boolean;
            }>;
        };
        expect(data.entries.length).toBeGreaterThan(15);
        const target = data.entries[0]!;

        const toggleRes = await app.request(
            `/api/board/birthdays/${target.memberId}`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    year: 2026,
                    bought: true,
                    handedOver: true,
                }),
            },
            testEnv,
        );
        expect(toggleRes.status).toBe(200);
    });

    it('synchronisiert Name, Eintrittsdatum & Admin-only Login-E-Mail inkl. Session-Widerruf und Passwort-Erhalt', async () => {
        const choirToken = await signIn(app, 'chorleitung@example.test');
        const initialChoirMe = (await (
            await app.request(
                '/api/me',
                { headers: { Authorization: `Bearer ${choirToken}` } },
                testEnv,
            )
        ).json()) as { member: { id: string } };
        const targetMemberId = initialChoirMe.member.id;

        // 1. Vereinsleitung darf Name & Eintrittsdatum ändern (inkl. Sync auf user.name)
        const nameRes = await app.request(
            `/api/board/members/${targetMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    firstName: 'Clara',
                    lastName: 'Schumann-Neu',
                    joinedAt: '2024-01-22',
                }),
            },
            testEnv,
        );
        expect(nameRes.status).toBe(200);

        const meAfterName = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${choirToken}` } },
            testEnv,
        );
        expect(meAfterName.status).toBe(200);
        const meAfterNameBody = (await meAfterName.json()) as {
            user: { name: string; email: string };
            member: { firstName: string; lastName: string; joinedAt: string | null };
        };
        expect(meAfterNameBody.user.name).toBe('Clara Schumann-Neu');
        expect(meAfterNameBody.member.lastName).toBe('Schumann-Neu');
        expect(meAfterNameBody.member.joinedAt).toBe('2024-01-22');

        // 2. Vereinsleitung darf Login-E-Mail eines aktiven Accounts NICHT ändern (403)
        const boardEmailRes = await app.request(
            `/api/board/members/${targetMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    email: 'neu.chorleitung@example.test',
                }),
            },
            testEnv,
        );
        expect(boardEmailRes.status).toBe(403);

        // 3. Admin: leere E-Mail (400) & bereits vergebene E-Mail (409) ablehnen
        const clearEmailRes = await app.request(
            `/api/board/members/${targetMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ email: '' }),
            },
            testEnv,
        );
        expect(clearEmailRes.status).toBe(400);

        const duplicateEmailRes = await app.request(
            `/api/board/members/${targetMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({ email: 'vorstand@example.test' }),
            },
            testEnv,
        );
        expect(duplicateEmailRes.status).toBe(409);

        // 4. Admin ändert Login-E-Mail -> alte Session & alte Reset-Tokens werden widerrufen, Passwort bleibt gültig
        const preChangeResetToken = 'pre-change-reset-token-1234567890';
        const choirAccountId = (
            await db.query.user.findFirst({
                where: (u, { eq }) => eq(u.email, 'chorleitung@example.test'),
            })
        )!.id;
        await db.insert(schema.verification).values({
            id: crypto.randomUUID(),
            identifier: `reset-password:${preChangeResetToken}`,
            value: choirAccountId,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            createdAt: new Date(),
            updatedAt: new Date(),
        });

        const adminEmailRes = await app.request(
            `/api/board/members/${targetMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    email: 'Hochzeit.Chorleitung@Example.Test',
                }),
            },
            testEnv,
        );
        expect(adminEmailRes.status).toBe(200);
        const adminEmailBody = (await adminEmailRes.json()) as {
            ok: boolean;
            loginEmailUpdated: boolean;
            sessionsRevoked: boolean;
        };
        expect(adminEmailBody.loginEmailUpdated).toBe(true);
        expect(adminEmailBody.sessionsRevoked).toBe(true);

        // Alter Passwort-Reset-Link aus dem alten Postfach ist ungültig
        const preChangeResetRes = await app.request(
            '/api/auth/reset-password',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: 'http://localhost:5173',
                },
                body: JSON.stringify({
                    token: preChangeResetToken,
                    newPassword: 'GeaendertesPasswort2026!',
                }),
            },
            testEnv,
        );
        expect(preChangeResetRes.status).not.toBe(200);

        // PATCH /api/board/trials/:id blockiert reguläre Mitglieder (kein Umgehen des E-Mail-Schutzes)
        const trialBypassRes = await app.request(
            `/api/board/trials/${targetMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({ email: 'bypass@example.test' }),
            },
            testEnv,
        );
        expect(trialBypassRes.status).toBe(400);

        // Alte Session ist sofort ungültig
        const oldSessionRes = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${choirToken}` } },
            testEnv,
        );
        expect(oldSessionRes.status).toBe(401);

        // Login mit alter E-Mail scheitert
        const oldEmailLogin = await app.request(
            '/api/auth/sign-in/email',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: 'http://localhost:5173',
                },
                body: JSON.stringify({
                    email: 'chorleitung@example.test',
                    password: DEV_SEED_PASSWORD,
                }),
            },
            testEnv,
        );
        expect(oldEmailLogin.status).not.toBe(200);

        // Login mit neuer E-Mail + bisherigem Passwort klappt sofort!
        const newChoirToken = await signIn(app, 'hochzeit.chorleitung@example.test');
        const meAfterEmail = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${newChoirToken}` } },
            testEnv,
        );
        expect(meAfterEmail.status).toBe(200);
        const meAfterEmailBody = (await meAfterEmail.json()) as {
            user: { email: string; name: string };
            member: { email: string };
        };
        expect(meAfterEmailBody.user.email).toBe('hochzeit.chorleitung@example.test');
        expect(meAfterEmailBody.member.email).toBe('hochzeit.chorleitung@example.test');

        // 5. Admin ändert eigene E-Mail -> aktuelle Session bleibt aktiv, andere Sitzungen werden widerrufen
        const initialAdminMe = (await (
            await app.request(
                '/api/me',
                { headers: { Authorization: `Bearer ${adminToken}` } },
                testEnv,
            )
        ).json()) as { member: { id: string } };
        const secondAdminToken = await signIn(app, 'admin@example.test');
        const selfEmailRes = await app.request(
            `/api/board/members/${initialAdminMe.member.id}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    email: 'admin.neu@example.test',
                }),
            },
            testEnv,
        );
        expect(selfEmailRes.status).toBe(200);
        const currentAdminMe = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${adminToken}` } },
            testEnv,
        );
        expect(currentAdminMe.status).toBe(200);
        const otherAdminMe = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${secondAdminToken}` } },
            testEnv,
        );
        expect(otherAdminMe.status).toBe(401);

        // 6. E-Mail-Korrektur vor Account-Erstellung widerruft offene Einladungen sauber
        const createMemberRes = await app.request(
            '/api/board/members',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    firstName: 'Hanna',
                    lastName: 'Einladung',
                    status: 'active',
                    voiceGroup: 'Alt 1',
                    email: 'typo.hanna@example.test',
                }),
            },
            testEnv,
        );
        expect(createMemberRes.status).toBe(201);
        const { id: newMemberId } = (await createMemberRes.json()) as { id: string };

        const invRes = await app.request(
            '/api/board/invitations',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    memberId: newMemberId,
                    role: 'member',
                }),
            },
            testEnv,
        );
        expect(invRes.status).toBe(201);
        const invBody = (await invRes.json()) as {
            invitation: { inviteUrl: string };
        };
        const oldToken = new URL(invBody.invitation.inviteUrl).searchParams.get('token')!;
        expect(oldToken).toBeTruthy();

        // Unveränderte E-Mail erhält die bestehende Einladung
        const sameEmailRes = await app.request(
            `/api/board/members/${newMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    email: 'typo.hanna@example.test',
                    notes: 'Notiz ergänzt',
                }),
            },
            testEnv,
        );
        expect(sameEmailRes.status).toBe(200);
        const sameEmailBody = (await sameEmailRes.json()) as {
            invitationsRevoked: boolean;
        };
        expect(sameEmailBody.invitationsRevoked).toBe(false);

        const verifyStillValid = await app.request(
            `/api/invitations/verify?token=${oldToken}`,
            {},
            testEnv,
        );
        expect(verifyStillValid.status).toBe(200);

        // E-Mail korrigieren -> alte Einladung wird widerrufen (404 bei verify & accept)
        const fixEmailRes = await app.request(
            `/api/board/members/${newMemberId}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    email: 'korrekt.hanna@example.test',
                }),
            },
            testEnv,
        );
        expect(fixEmailRes.status).toBe(200);
        const fixEmailBody = (await fixEmailRes.json()) as {
            invitationsRevoked: boolean;
        };
        expect(fixEmailBody.invitationsRevoked).toBe(true);

        const verifyRevoked = await app.request(
            `/api/invitations/verify?token=${oldToken}`,
            {},
            testEnv,
        );
        expect(verifyRevoked.status).toBe(404);

        const acceptRevoked = await app.request(
            '/api/invitations/accept',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    token: oldToken,
                    password: 'SicheresTestPasswort2026!',
                }),
            },
            testEnv,
        );
        expect(acceptRevoked.status).toBe(404);

        // Neue Einladung nutzt die korrigierte E-Mail-Adresse
        const newInvRes = await app.request(
            '/api/board/invitations',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    memberId: newMemberId,
                    role: 'member',
                }),
            },
            testEnv,
        );
        expect(newInvRes.status).toBe(201);
        const newInvBody = (await newInvRes.json()) as {
            invitation: { inviteUrl: string };
        };
        const newToken = new URL(newInvBody.invitation.inviteUrl).searchParams.get('token')!;
        const verifyNew = await app.request(
            `/api/invitations/verify?token=${newToken}`,
            {},
            testEnv,
        );
        expect(verifyNew.status).toBe(200);
        const verifyNewBody = (await verifyNew.json()) as { email: string };
        expect(verifyNewBody.email).toBe('korrekt.hanna@example.test');
    });

    it('sperrt Account und widerruft Sessions sofort bei Austritt (status = left)', async () => {
        // Admin-Check: Vorstand darf keine Admin-Rolle vergeben
        const forbiddenRoleRes = await app.request(
            '/api/board/members/00000000-0000-4000-8000-000000000003/role',
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({ role: 'admin' }),
            },
            testEnv,
        );
        expect(forbiddenRoleRes.status).toBe(403);

        // Mitglied (M-003) austragen -> aktive Session wird sofort ungültig!
        const leaveRes = await app.request(
            '/api/board/members/00000000-0000-4000-8000-000000000003/status',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${adminToken}`,
                },
                body: JSON.stringify({
                    toStatus: 'left',
                    effectiveDate: '2026-12-31',
                    reason: 'Umzug',
                }),
            },
            testEnv,
        );
        expect(leaveRes.status).toBe(200);

        const meAfterLeave = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(meAfterLeave.status).toBe(401);

        // Re-Login muss ebenfalls scheitern (banned / left)
        const reloginRes = await app.request(
            '/api/auth/sign-in/email',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: 'http://localhost:5173',
                },
                body: JSON.stringify({
                    email: 'mitglied@example.test',
                    password: DEV_SEED_PASSWORD,
                }),
            },
            testEnv,
        );
        expect(reloginRes.status).not.toBe(200);
    });
});

describe('Beitrags-Stichtage (getPaymentDueDateInfo)', () => {
    it('berechnet jährlichen Stichtag (31.01.) korrekt inkl. Jahreswechsel', () => {
        expect(
            getPaymentDueDateInfo('yearly', new Date(2026, 0, 15)).nextDueDateDe,
        ).toBe('31.01.2026');
        expect(
            getPaymentDueDateInfo('yearly', new Date(2026, 0, 31)).nextDueDateDe,
        ).toBe('31.01.2026');
        expect(
            getPaymentDueDateInfo('yearly', new Date(2026, 1, 1)).nextDueDateDe,
        ).toBe('31.01.2027');
    });

    it('berechnet halbjährliche Stichtage (31.01., 31.07.) korrekt', () => {
        expect(
            getPaymentDueDateInfo('half_yearly', new Date(2026, 0, 20)).nextDueDateDe,
        ).toBe('31.01.2026');
        expect(
            getPaymentDueDateInfo('half_yearly', new Date(2026, 2, 10)).nextDueDateDe,
        ).toBe('31.07.2026');
        expect(
            getPaymentDueDateInfo('half_yearly', new Date(2026, 7, 1)).nextDueDateDe,
        ).toBe('31.01.2027');
    });

    it('berechnet quartalsweise Stichtage (31.01., 30.04., 31.07., 31.10.) korrekt', () => {
        expect(
            getPaymentDueDateInfo('quarterly', new Date(2026, 0, 10)).nextDueDateDe,
        ).toBe('31.01.2026');
        expect(
            getPaymentDueDateInfo('quarterly', new Date(2026, 1, 1)).nextDueDateDe,
        ).toBe('30.04.2026');
        expect(
            getPaymentDueDateInfo('quarterly', new Date(2026, 4, 1)).nextDueDateDe,
        ).toBe('31.07.2026');
        expect(
            getPaymentDueDateInfo('quarterly', new Date(2026, 7, 1)).nextDueDateDe,
        ).toBe('31.10.2026');
        expect(
            getPaymentDueDateInfo('quarterly', new Date(2026, 11, 23)).nextDueDateDe,
        ).toBe('31.01.2027');
    });
});
