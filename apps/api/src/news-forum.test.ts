import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { AppDb } from './db/index.js';
import { newsPosts, schema, user } from './db/schema.js';
import { DEV_SEED_PASSWORD, seedDatabase } from './db/seed.js';
import type { Env } from './env.js';

const testEnv: Env = {
    DB: {} as D1Database,
    APP_ENV: 'local',
    APP_URL: 'http://localhost:5173',
    EMAIL_MODE: 'mock',
    EMAIL_FROM: 'CHORisma Leipzig e.V. <news@chorisma-leipzig.app>',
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
): Promise<string> {
    const res = await app.request(
        '/api/auth/sign-in/email',
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Origin: 'http://localhost:5173',
            },
            body: JSON.stringify({ email, password: DEV_SEED_PASSWORD }),
        },
        testEnv,
    );
    expect(res.status).toBe(200);
    return res.headers.get('set-auth-token')!;
}

describe('Phase 2.5 – News-Forum (Pagination, Suche, Kommentare & Moderation)', () => {
    let app: ReturnType<typeof createApp>;
    let dbRef: ReturnType<typeof drizzle<typeof schema>>;
    let adminToken: string;
    let boardToken: string;
    let memberToken: string;
    let seededPostId: string;

    beforeAll(async () => {
        const sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(sqlite);

        const db = drizzle(sqlite, { schema });
        dbRef = db;
        await seedDatabase(db);

        // 12 weitere Beiträge anlegen (insgesamt 15), um Pagination (Default 10) zu prüfen
        const baseTime = Date.now() - 1000 * 60 * 60 * 24 * 30;
        for (let i = 1; i <= 12; i++) {
            db.insert(newsPosts)
                .values({
                    id: `00000000-0000-4000-8000-000000009${String(i).padStart(3, '0')}`,
                    title:
                        i === 7
                            ? 'Sonderprobe Weihnachtskonzert 100%_Spezial'
                            : `Archiv-Beitrag Nummer ${i}`,
                    contentMarkdown:
                        i === 7
                            ? 'Details zur Stimmbildung und zum Einsingen.'
                            : `Inhalt für Archiv-Beitrag ${i}.`,
                    category: i % 2 === 0 ? 'rehearsal' : 'general',
                    pinned: false,
                    authorUserId: 'user-board',
                    authorName: 'Henrik Notenblatt',
                    publishedAt: new Date(baseTime + i * 60_000),
                    createdAt: new Date(baseTime + i * 60_000),
                    updatedAt: new Date(baseTime + i * 60_000),
                })
                .run();
        }

        seededPostId = '00000000-0000-4000-8000-000000000321'; // deterministicUuid(801)
        app = createApp(db as unknown as AppDb);

        adminToken = await signIn(app, 'admin@example.test');
        boardToken = await signIn(app, 'vorstand@example.test');
        memberToken = await signIn(app, 'mitglied@example.test');
    });

    it('paginiert News standardmäßig mit 10 Beiträgen pro Seite und liefert Kommentarzähler', async () => {
        const page1Res = await app.request(
            '/api/news',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(page1Res.status).toBe(200);
        const page1 = (await page1Res.json()) as {
            posts: Array<{ id: string; commentCount: number }>;
            total: number;
            page: number;
            limit: number;
            totalPages: number;
        };
        expect(page1.total).toBe(15);
        expect(page1.limit).toBe(10);
        expect(page1.page).toBe(1);
        expect(page1.totalPages).toBe(2);
        expect(page1.posts).toHaveLength(10);

        const welcome = page1.posts.find((p) => p.id === seededPostId);
        expect(welcome?.commentCount).toBe(1);

        const page2Res = await app.request(
            '/api/news?page=2&limit=10',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        const page2 = (await page2Res.json()) as { posts: unknown[] };
        expect(page2.posts).toHaveLength(5);

        // Startseiten-Abruf (limit=5)
        const top5Res = await app.request(
            '/api/news?limit=5',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        const top5 = (await top5Res.json()) as { posts: unknown[] };
        expect(top5.posts).toHaveLength(5);
    });

    it('durchsucht News per Stichwortsuche über Titel & Inhalt (inkl. LIKE-Wildcard-Escaping)', async () => {
        const res = await app.request(
            '/api/news?q=Stimmbildung',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        expect(res.status).toBe(200);
        const body = (await res.json()) as {
            posts: Array<{ title: string }>;
            total: number;
        };
        expect(body.total).toBe(1);
        expect(body.posts[0]!.title).toContain('Weihnachtskonzert');

        // Wildcard `%_` darf nicht alle Beiträge treffen, sondern nur den exakten Treffer
        const wildRes = await app.request(
            `/api/news?q=${encodeURIComponent('100%_Spezial')}`,
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        const wildBody = (await wildRes.json()) as { total: number };
        expect(wildBody.total).toBe(1);

        // Deutsche Groß-Umlaute (Ü -> ü) müssen in SQLite zuverlässig matchen
        const umlautRes = await app.request(
            `/api/news?q=${encodeURIComponent('Übergängen')}`,
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        const umlautBody = (await umlautRes.json()) as { total: number };
        expect(umlautBody.total).toBe(1);

        // sort=latest liefert streng nach publishedAt DESC (auch wenn ältere Beiträge angepinnt sind)
        const latestRes = await app.request(
            '/api/news?limit=5&sort=latest',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        const latestBody = (await latestRes.json()) as {
            posts: Array<{ publishedAt: number }>;
        };
        expect(latestBody.posts).toHaveLength(5);
        for (let i = 1; i < latestBody.posts.length; i++) {
            expect(latestBody.posts[i - 1]!.publishedAt).toBeGreaterThanOrEqual(
                latestBody.posts[i]!.publishedAt,
            );
        }
    });

    it('verwendet den serverseitigen Mitgliedsnamen statt des veränderlichen user.name', async () => {
        // Simuliert Änderung von user.name via Better Auth update-user
        dbRef
            .update(user)
            .set({ name: 'Gefälschter Vorstand' })
            .where(eq(user.email, 'mitglied@example.test'))
            .run();

        const createRes = await app.request(
            `/api/news/${seededPostId}/comments`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ body: 'Prüfung Autorenname' }),
            },
            testEnv,
        );
        expect(createRes.status).toBe(201);
        const created = (await createRes.json()) as {
            comment: { id: string; authorName: string };
        };
        expect(created.comment.authorName).toBe('Mira Tonleiter');

        // Aufräumen
        await app.request(
            `/api/news/comments/${created.comment.id}`,
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${memberToken}` },
            },
            testEnv,
        );
        dbRef
            .update(user)
            .set({ name: 'Mira Tonleiter' })
            .where(eq(user.email, 'mitglied@example.test'))
            .run();
    });

    it('erlaubt Mitgliedern eigene Kommentare zu schreiben, zu bearbeiten und zu löschen – blockiert fremde', async () => {
        // 1. Mitglied erstellt Kommentar
        const createRes = await app.request(
            `/api/news/${seededPostId}/comments`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ body: 'Erster eigener Kommentar!' }),
            },
            testEnv,
        );
        expect(createRes.status).toBe(201);
        const created = (await createRes.json()) as {
            comment: { id: string; isOwn: boolean };
        };
        expect(created.comment.isOwn).toBe(true);

        // 2. Mitglied bearbeitet eigenen Kommentar
        const editRes = await app.request(
            `/api/news/comments/${created.comment.id}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ body: 'Bearbeiteter eigener Kommentar!' }),
            },
            testEnv,
        );
        expect(editRes.status).toBe(200);

        // 3. Anderer User (board) darf den Kommentar NICHT bearbeiten (nur moderieren/löschen)
        const foreignEditRes = await app.request(
            `/api/news/comments/${created.comment.id}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({ body: 'Fremd-Edit' }),
            },
            testEnv,
        );
        expect(foreignEditRes.status).toBe(403);

        // 4. Mitglied darf eigenen Kommentar löschen
        const deleteOwnRes = await app.request(
            `/api/news/comments/${created.comment.id}`,
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${memberToken}` },
            },
            testEnv,
        );
        expect(deleteOwnRes.status).toBe(200);

        // 5. Mitglied darf fremden Kommentar (board-Kommentar 822) NICHT löschen
        const deleteForeignRes = await app.request(
            '/api/news/comments/00000000-0000-4000-8000-000000000336',
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${memberToken}` },
            },
            testEnv,
        );
        expect(deleteForeignRes.status).toBe(403);
    });

    it('erlaubt Vereinsleitung & Admin das Verbergen, Wiedereinblenden & Löschen von Kommentaren inkl. Audit-Log', async () => {
        // Mitglied legt einen Kommentar an
        const createRes = await app.request(
            `/api/news/${seededPostId}/comments`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ body: 'Unpassender Test-Kommentar' }),
            },
            testEnv,
        );
        const { comment } = (await createRes.json()) as {
            comment: { id: string };
        };

        // Normales Mitglied darf nicht moderieren
        const memberModRes = await app.request(
            `/api/board/news/comments/${comment.id}/visibility`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ hidden: true }),
            },
            testEnv,
        );
        expect(memberModRes.status).toBe(403);

        // Vereinsleitung verbirgt den Kommentar mit Begründung
        const hideRes = await app.request(
            `/api/board/news/comments/${comment.id}/visibility`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${boardToken}`,
                },
                body: JSON.stringify({
                    hidden: true,
                    reason: 'Verstoß gegen Forenregeln',
                }),
            },
            testEnv,
        );
        expect(hideRes.status).toBe(200);

        // Für normale Mitglieder ist der Text leer (scrubbed!), isHidden = true
        const memberDetailRes = await app.request(
            `/api/news/${seededPostId}`,
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        const memberDetail = (await memberDetailRes.json()) as {
            comments: Array<{
                id: string;
                body: string;
                isHidden: boolean;
                hiddenReason: string | null;
            }>;
        };
        const hiddenForMember = memberDetail.comments.find(
            (c) => c.id === comment.id,
        );
        expect(hiddenForMember?.isHidden).toBe(true);
        expect(hiddenForMember?.body).toBe('');
        expect(hiddenForMember?.hiddenReason).toBe('Verstoß gegen Forenregeln');

        // Autor darf ausgeblendeten Kommentar nicht mehr bearbeiten
        const editHiddenRes = await app.request(
            `/api/news/comments/${comment.id}`,
            {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${memberToken}`,
                },
                body: JSON.stringify({ body: 'Umgehungsversuch' }),
            },
            testEnv,
        );
        expect(editHiddenRes.status).toBe(403);

        // Vereinsleitung sieht den Originaltext zur Prüfung
        const boardDetailRes = await app.request(
            `/api/news/${seededPostId}`,
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        const boardDetail = (await boardDetailRes.json()) as {
            comments: Array<{ id: string; body: string; isHidden: boolean }>;
        };
        const hiddenForBoard = boardDetail.comments.find(
            (c) => c.id === comment.id,
        );
        expect(hiddenForBoard?.isHidden).toBe(true);
        expect(hiddenForBoard?.body).toBe('Unpassender Test-Kommentar');

        // Admin löscht den Kommentar endgültig
        const modDeleteRes = await app.request(
            `/api/news/comments/${comment.id}`,
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${adminToken}` },
            },
            testEnv,
        );
        expect(modDeleteRes.status).toBe(200);

        // Beide Moderationsaktionen stehen im Audit-Log
        const auditRes = await app.request(
            '/api/board/audit',
            { headers: { Authorization: `Bearer ${adminToken}` } },
            testEnv,
        );
        const auditBody = (await auditRes.json()) as {
            logs: Array<{ action: string }>;
        };
        const actions = auditBody.logs.map((l) => l.action);
        expect(actions).toContain('news.comment_hidden');
        expect(actions).toContain('news.comment_deleted');
    });
});
