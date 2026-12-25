import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { AppDb } from './db/index.js';
import { members, schema } from './db/schema.js';
import {
    DEV_INVITE_TOKEN,
    DEV_SEED_PASSWORD,
    seedDatabase,
} from './db/seed.js';
import type { Env } from './env.js';
import {
    detectAvatarImageType,
    MAX_AVATAR_SIZE_BYTES,
    uploadMemberAvatar,
} from './services/avatar-service.js';
import type { AttachmentStorage } from './services/news-service.js';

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

function makeTestPng(width: number, height: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(new ArrayBuffer(24));
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const view = new DataView(bytes.buffer);
    view.setUint32(8, 13, false); // IHDR length
    view.setUint32(12, 0x49484452, false); // "IHDR"
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
    return bytes;
}

function makeTestJpeg(width: number, height: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(new ArrayBuffer(17));
    const view = new DataView(bytes.buffer);
    bytes[0] = 0xff;
    bytes[1] = 0xd8; // SOI
    bytes[2] = 0xff;
    bytes[3] = 0xc0; // SOF0
    view.setUint16(4, 11, false); // segment length
    bytes[6] = 8; // precision
    view.setUint16(7, height, false);
    view.setUint16(9, width, false);
    bytes.set([1, 1, 0x11, 0], 11);
    bytes[15] = 0xff;
    bytes[16] = 0xd9; // EOI
    return bytes;
}

function makeTestWebpLossy(width: number, height: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(new ArrayBuffer(30));
    const view = new DataView(bytes.buffer);
    bytes.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
    view.setUint32(4, 22, true);
    bytes.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
    bytes.set([0x56, 0x50, 0x38, 0x20], 12); // "VP8 "
    view.setUint32(16, 10, true);
    bytes.set([0x00, 0x00, 0x00], 20); // keyframe tag (bit 0 = 0)
    bytes.set([0x9d, 0x01, 0x2a], 23); // VP8 start code
    view.setUint16(26, width & 0x3fff, true);
    view.setUint16(28, height & 0x3fff, true);
    return bytes;
}

function makeTestWebpLossless(width: number, height: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(new ArrayBuffer(25));
    const view = new DataView(bytes.buffer);
    bytes.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
    view.setUint32(4, 17, true);
    bytes.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
    bytes.set([0x56, 0x50, 0x38, 0x4c], 12); // "VP8L"
    view.setUint32(16, 5, true);
    bytes[20] = 0x2f;
    const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
    view.setUint32(21, bits >>> 0, true);
    return bytes;
}

function makeTestWebpExtended(width: number, height: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(new ArrayBuffer(30));
    const view = new DataView(bytes.buffer);
    bytes.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
    view.setUint32(4, 22, true);
    bytes.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
    bytes.set([0x56, 0x50, 0x38, 0x58], 12); // "VP8X"
    view.setUint32(16, 10, true);
    const w = width - 1;
    const h = height - 1;
    bytes[24] = w & 0xff;
    bytes[25] = (w >> 8) & 0xff;
    bytes[26] = (w >> 16) & 0xff;
    bytes[27] = h & 0xff;
    bytes[28] = (h >> 8) & 0xff;
    bytes[29] = (h >> 16) & 0xff;
    return bytes;
}

const FAKE_WEBP = makeTestWebpLossy(256, 256);
const FAKE_JPEG = makeTestJpeg(256, 256);
const FAKE_PNG = makeTestPng(256, 256);

function createMemoryStorage(): {
    storage: AttachmentStorage;
    store: Map<string, { bytes: Uint8Array; contentType?: string }>;
} {
    const store = new Map<string, { bytes: Uint8Array; contentType?: string }>();
    const storage: AttachmentStorage = {
        async put(key, data, options) {
            const bytes =
                data instanceof Uint8Array
                    ? new Uint8Array(data)
                    : new Uint8Array(data);
            store.set(key, { bytes, contentType: options?.contentType });
        },
        async get(key) {
            const entry = store.get(key);
            if (!entry) return null;
            return {
                contentType: entry.contentType,
                async arrayBuffer() {
                    return entry.bytes.slice().buffer;
                },
            };
        },
        async delete(key) {
            store.delete(key);
        },
    };
    return { storage, store };
}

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

describe('Phase 2.5 – Profilbilder (Magic-Bytes, R2-Storage & Auth-Schutz)', () => {
    let app: ReturnType<typeof createApp>;
    let db: AppDb;
    let memoryStorage: ReturnType<typeof createMemoryStorage>;
    let memberToken: string;
    let secondMemberToken: string;
    let boardToken: string;

    beforeAll(async () => {
        const sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(sqlite);

        const localDb = drizzle(sqlite, { schema });
        await seedDatabase(localDb);
        db = localDb as unknown as AppDb;

        memoryStorage = createMemoryStorage();
        app = createApp(db, {
            storageOverride: memoryStorage.storage,
        });

        memberToken = await signIn(app, 'mitglied@example.test');
        boardToken = await signIn(app, 'vorstand@example.test');

        // Zweites reguläres Mitglied per Einladung anlegen, um echte member-RBAC zu testen
        const invitePreviewRes = await app.request(
            `/api/invitations/verify?token=${encodeURIComponent(DEV_INVITE_TOKEN)}`,
            {},
            testEnv,
        );
        expect(invitePreviewRes.status).toBe(200);
        const invitePreview = (await invitePreviewRes.json()) as {
            email: string;
        };
        const acceptRes = await app.request(
            '/api/invitations/accept',
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Origin: 'http://localhost:5173',
                },
                body: JSON.stringify({
                    token: DEV_INVITE_TOKEN,
                    password: DEV_SEED_PASSWORD,
                }),
            },
            testEnv,
        );
        expect(acceptRes.status).toBe(201);
        secondMemberToken = await signIn(app, invitePreview.email);
    });

    it('erkennt gültige Bildformate anhand von Magic-Bytes & Header-Dimensionen und lehnt SVG/HTML/Pixel-Bomben ab', () => {
        expect(detectAvatarImageType(FAKE_WEBP)).toEqual({
            contentType: 'image/webp',
            ext: 'webp',
            width: 256,
            height: 256,
        });
        expect(detectAvatarImageType(makeTestWebpLossless(128, 128))).toEqual({
            contentType: 'image/webp',
            ext: 'webp',
            width: 128,
            height: 128,
        });
        expect(detectAvatarImageType(makeTestWebpExtended(512, 512))).toEqual({
            contentType: 'image/webp',
            ext: 'webp',
            width: 512,
            height: 512,
        });
        expect(detectAvatarImageType(FAKE_JPEG)).toEqual({
            contentType: 'image/jpeg',
            ext: 'jpg',
            width: 256,
            height: 256,
        });
        expect(detectAvatarImageType(FAKE_PNG)).toEqual({
            contentType: 'image/png',
            ext: 'png',
            width: 256,
            height: 256,
        });

        expect(() => detectAvatarImageType(new Uint8Array())).toThrow(/leer/i);
        expect(() =>
            detectAvatarImageType(new TextEncoder().encode('<svg></svg>')),
        ).toThrow(/Bildformat/i);
        expect(() =>
            detectAvatarImageType(new Uint8Array(MAX_AVATAR_SIZE_BYTES + 1)),
        ).toThrow(/512 KB/i);
        expect(() => detectAvatarImageType(makeTestPng(8192, 8192))).toThrow(
            /1024×1024 Pixel/i,
        );
        expect(() => detectAvatarImageType(makeTestJpeg(2048, 2048))).toThrow(
            /1024×1024 Pixel/i,
        );
        expect(() =>
            detectAvatarImageType(makeTestWebpExtended(4096, 4096)),
        ).toThrow(/1024×1024 Pixel/i);
    });

    it('lehnt direkte Pixel-Bomben (z. B. 8192×8192 PNG unter 512 KB) serverseitig ab', async () => {
        const bombForm = new FormData();
        bombForm.append(
            'file',
            new File([makeTestPng(8192, 8192)], 'pixel-bomb.png', {
                type: 'image/png',
            }),
        );
        const res = await app.request(
            '/api/me/avatar',
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${memberToken}` },
                body: bombForm,
            },
            testEnv,
        );
        expect(res.status).toBe(400);
        const body = (await res.json()) as { error: string };
        expect(body.error).toMatch(/1024×1024 Pixel/i);
        expect(memoryStorage.store.size).toBe(0);
    });

    it('lehnt übergroße HTTP-Uploads vor dem vollständigen Buffern mit 413 ab', async () => {
        const hugeForm = new FormData();
        hugeForm.append(
            'file',
            new File([new Uint8Array(MAX_AVATAR_SIZE_BYTES + 1024)], 'big.webp', {
                type: 'image/webp',
            }),
        );
        const res = await app.request(
            '/api/me/avatar',
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${memberToken}` },
                body: hugeForm,
            },
            testEnv,
        );
        expect(res.status).toBe(413);
        expect(memoryStorage.store.size).toBe(0);
    });

    it('lädt Profilbild hoch, schützt Abruf per Auth & Status-RBAC, zeigt es in Directory/Kommentaren und bereinigt alte R2-Objekte', async () => {
        // 1. Gefälschtes SVG ablehnen
        const svgForm = new FormData();
        svgForm.append(
            'file',
            new File(
                [new TextEncoder().encode('<svg onload="alert(1)"></svg>')],
                'avatar.webp',
                { type: 'image/webp' },
            ),
        );
        const badRes = await app.request(
            '/api/me/avatar',
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${memberToken}` },
                body: svgForm,
            },
            testEnv,
        );
        expect(badRes.status).toBe(400);

        // 2. Gültiges WebP hochladen
        const webpForm = new FormData();
        webpForm.append(
            'file',
            new File([FAKE_WEBP], 'avatar.webp', { type: 'image/webp' }),
        );
        const uploadRes = await app.request(
            '/api/me/avatar',
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${memberToken}` },
                body: webpForm,
            },
            testEnv,
        );
        expect(uploadRes.status).toBe(201);
        const uploaded = (await uploadRes.json()) as {
            avatarUrl: string;
            contentType: string;
        };
        expect(uploaded.contentType).toBe('image/webp');
        expect(uploaded.avatarUrl).toMatch(/^\/api\/directory\/.+\/avatar\?v=\d+$/);
        expect(memoryStorage.store.size).toBe(1);

        // 3. Unauthentifizierter Abruf liefert 401
        const unauthRes = await app.request(uploaded.avatarUrl, {}, testEnv);
        expect(unauthRes.status).toBe(401);

        // 4. Reguläres anderes Mitglied darf Profilbild eines aktiven Mitglieds abrufen (mit no-store)
        const authAvatarRes = await app.request(
            uploaded.avatarUrl,
            { headers: { Authorization: `Bearer ${secondMemberToken}` } },
            testEnv,
        );
        expect(authAvatarRes.status).toBe(200);
        expect(authAvatarRes.headers.get('content-type')).toBe('image/webp');
        expect(authAvatarRes.headers.get('x-content-type-options')).toBe('nosniff');
        expect(authAvatarRes.headers.get('cache-control')).toBe('private, no-store');

        // 5. Sichtbar in /api/me, /api/directory (ohne PII/R2-Key) und /api/news/:id
        const meRes = await app.request(
            '/api/me',
            { headers: { Authorization: `Bearer ${memberToken}` } },
            testEnv,
        );
        const meBody = (await meRes.json()) as {
            member: { id: string; avatarUrl: string | null };
        };
        expect(meBody.member.avatarUrl).toBe(uploaded.avatarUrl);

        const dirRes = await app.request(
            '/api/directory',
            { headers: { Authorization: `Bearer ${secondMemberToken}` } },
            testEnv,
        );
        expect(dirRes.status).toBe(200);
        const dirBody = (await dirRes.json()) as {
            members: Array<Record<string, unknown>>;
        };
        const miraInDir = dirBody.members.find((m) => m.id === meBody.member.id);
        expect(miraInDir).toBeDefined();
        expect(miraInDir?.avatarUrl).toBe(uploaded.avatarUrl);
        expect(Object.keys(miraInDir!).sort()).toEqual([
            'avatarUrl',
            'firstName',
            'id',
            'lastName',
            'nameTag',
            'voiceGroup',
        ]);

        const newsRes = await app.request(
            '/api/news/00000000-0000-4000-8000-000000000321',
            { headers: { Authorization: `Bearer ${secondMemberToken}` } },
            testEnv,
        );
        const newsBody = (await newsRes.json()) as {
            comments: Array<{
                id: string;
                authorName: string;
                authorAvatarUrl: string | null;
            }>;
        };
        const miraComment = newsBody.comments.find(
            (c) => c.authorName === 'Mira Tonleiter',
        );
        expect(miraComment?.authorAvatarUrl).toBe(uploaded.avatarUrl);

        // 5b. Verborgener Kommentar unterdrückt authorAvatarUrl für reguläre Mitglieder, nicht für Board
        const hideRes = await app.request(
            `/api/board/news/comments/${miraComment!.id}/visibility`,
            {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${boardToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    hidden: true,
                    reason: 'Moderationstest',
                }),
            },
            testEnv,
        );
        expect(hideRes.status).toBe(200);

        const hiddenForMemberRes = await app.request(
            '/api/news/00000000-0000-4000-8000-000000000321',
            { headers: { Authorization: `Bearer ${secondMemberToken}` } },
            testEnv,
        );
        const hiddenForMemberBody = (await hiddenForMemberRes.json()) as {
            comments: Array<{
                id: string;
                body: string;
                authorAvatarUrl: string | null;
            }>;
        };
        const hiddenCommentMember = hiddenForMemberBody.comments.find(
            (c) => c.id === miraComment!.id,
        );
        expect(hiddenCommentMember?.body).toBe('');
        expect(hiddenCommentMember?.authorAvatarUrl).toBeNull();

        const hiddenForBoardRes = await app.request(
            '/api/news/00000000-0000-4000-8000-000000000321',
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        const hiddenForBoardBody = (await hiddenForBoardRes.json()) as {
            comments: Array<{ id: string; authorAvatarUrl: string | null }>;
        };
        const hiddenCommentBoard = hiddenForBoardBody.comments.find(
            (c) => c.id === miraComment!.id,
        );
        expect(hiddenCommentBoard?.authorAvatarUrl).toBe(uploaded.avatarUrl);

        // 5c. Status-RBAC: reguläres Mitglied darf weder trial- noch left-Avatare abrufen; Owner & Board schon
        const [trialMember] = await db
            .select({ id: members.id })
            .from(members)
            .where(eq(members.status, 'trial'))
            .limit(1);
        expect(trialMember).toBeDefined();
        const trialAvatar = await uploadMemberAvatar(
            db,
            memoryStorage.storage,
            trialMember!.id,
            FAKE_PNG,
        );

        const [leftMember] = await db
            .select({ id: members.id })
            .from(members)
            .where(eq(members.status, 'left'))
            .limit(1);
        expect(leftMember).toBeDefined();
        const leftAvatar = await uploadMemberAvatar(
            db,
            memoryStorage.storage,
            leftMember!.id,
            FAKE_PNG,
        );

        const memberReadTrialRes = await app.request(
            trialAvatar.avatarUrl,
            { headers: { Authorization: `Bearer ${secondMemberToken}` } },
            testEnv,
        );
        expect(memberReadTrialRes.status).toBe(404);

        const memberReadLeftRes = await app.request(
            leftAvatar.avatarUrl,
            { headers: { Authorization: `Bearer ${secondMemberToken}` } },
            testEnv,
        );
        expect(memberReadLeftRes.status).toBe(404);

        const boardReadTrialRes = await app.request(
            trialAvatar.avatarUrl,
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(boardReadTrialRes.status).toBe(200);

        const boardReadLeftRes = await app.request(
            leftAvatar.avatarUrl,
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(boardReadLeftRes.status).toBe(200);

        // Owner darf eigenen Avatar auch abrufen, wenn Status auf trial steht
        await db
            .update(members)
            .set({ status: 'trial' })
            .where(eq(members.id, meBody.member.id));
        try {
            const ownerReadOwnRes = await app.request(
                uploaded.avatarUrl,
                { headers: { Authorization: `Bearer ${memberToken}` } },
                testEnv,
            );
            expect(ownerReadOwnRes.status).toBe(200);

            const otherMemberReadTrialOwnRes = await app.request(
                uploaded.avatarUrl,
                { headers: { Authorization: `Bearer ${secondMemberToken}` } },
                testEnv,
            );
            expect(otherMemberReadTrialOwnRes.status).toBe(404);
        } finally {
            await db
                .update(members)
                .set({ status: 'active' })
                .where(eq(members.id, meBody.member.id));
        }

        // Test-Avatare für trial/left wieder aufräumen, damit die R2-Zählung unten exakt bleibt
        await app.request(
            `/api/board/news/comments/${miraComment!.id}/visibility`,
            {
                method: 'PATCH',
                headers: {
                    Authorization: `Bearer ${boardToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ hidden: false }),
            },
            testEnv,
        );
        const objectsBeforeReplace = memoryStorage.store.size;

        // 6. Zweiter Upload (JPEG) ersetzt das alte R2-Objekt ohne Altlasten
        const jpegForm = new FormData();
        jpegForm.append(
            'file',
            new File([FAKE_JPEG], 'avatar.jpg', { type: 'image/jpeg' }),
        );
        const replaceRes = await app.request(
            '/api/me/avatar',
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${memberToken}` },
                body: jpegForm,
            },
            testEnv,
        );
        expect(replaceRes.status).toBe(201);
        expect(memoryStorage.store.size).toBe(objectsBeforeReplace);

        // 7. Löschen entfernt R2-Objekt und setzt avatarUrl auf null
        const delRes = await app.request(
            '/api/me/avatar',
            {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${memberToken}` },
            },
            testEnv,
        );
        expect(delRes.status).toBe(200);
        expect(memoryStorage.store.size).toBe(objectsBeforeReplace - 1);

        const afterDelRes = await app.request(
            uploaded.avatarUrl,
            { headers: { Authorization: `Bearer ${boardToken}` } },
            testEnv,
        );
        expect(afterDelRes.status).toBe(404);
    });
});
