import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import {
    CreateNewsPostSchema,
    hasPermission,
    NewsCategorySchema,
    UpdateNewsPostSchema,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { newsAttachments } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import type { EmailSenderOptions } from '../lib/email.js';
import { DomainError } from '../services/member-service.js';
import {
    deleteDraftAttachment,
    deleteNewsPost,
    listNewsPosts,
    publishNewsPost,
    updateNewsPost,
    uploadPdfAttachment,
    type AttachmentStorage,
} from '../services/news-service.js';

export function createMemberNewsRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
    getStorage: (c: {
        env: AppBindings['Bindings'];
    }) => AttachmentStorage | null,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const categoryRaw = c.req.query('category');
        let category = undefined;
        if (categoryRaw) {
            const parsed = NewsCategorySchema.safeParse(categoryRaw);
            if (!parsed.success) {
                return c.json({ error: 'Ungültige Kategorie.' }, 400);
            }
            category = parsed.data;
        }

        const posts = await listNewsPosts(db, { category });
        return c.json({ posts });
    });

    /**
     * GET /api/news/attachments/:id
     * Liefert PDF-Anhänge aus Cloudflare R2 ausschließlich für eingeloggte Nutzer aus.
     */
    router.get('/attachments/:id', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const id = c.req.param('id');
        const [meta] = await db
            .select()
            .from(newsAttachments)
            .where(eq(newsAttachments.id, id))
            .limit(1);

        if (!meta) {
            return c.json({ error: 'Anhang nicht gefunden.' }, 404);
        }

        // Unverknüpfte Entwurfs-Anhänge dürfen nur von News-Redakteuren abgerufen werden
        if (!meta.postId && !hasPermission(currentUser.role, 'news:manage')) {
            return c.json({ error: 'Anhang nicht gefunden.' }, 404);
        }

        const storage = getStorage(c);
        if (!storage) {
            return c.json(
                { error: 'Dateispeicher (R2) nicht verfügbar.' },
                503,
            );
        }

        const object = await storage.get(meta.r2Key);
        if (!object) {
            return c.json({ error: 'Datei im Speicher nicht gefunden.' }, 404);
        }

        const bytes = await object.arrayBuffer();
        const asciiFallback = meta.fileName.replace(/[^\x20-\x7E]/g, '_');
        const encodedName = encodeURIComponent(meta.fileName);

        return new Response(bytes, {
            status: 200,
            headers: {
                'Content-Type': 'application/pdf',
                'Content-Disposition': `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`,
                'X-Content-Type-Options': 'nosniff',
                'Cache-Control': 'private, max-age=300',
            },
        });
    });

    return router;
}

export function createBoardNewsRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
    getStorage: (c: {
        env: AppBindings['Bindings'];
    }) => AttachmentStorage | null,
    emailOptions?: EmailSenderOptions,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const posts = await listNewsPosts(db, { limit: 100 });
        return c.json({ posts });
    });

    router.post('/attachments', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const formData = await c.req.formData().catch(() => null);
        const fileEntry = formData?.get('file');
        if (
            !fileEntry ||
            typeof fileEntry === 'string' ||
            typeof fileEntry.arrayBuffer !== 'function'
        ) {
            return c.json(
                { error: 'Bitte eine PDF-Datei im Feld "file" hochladen.' },
                400,
            );
        }

        const bytes = new Uint8Array(await fileEntry.arrayBuffer());
        try {
            const attachment = await uploadPdfAttachment(
                db,
                getStorage(c),
                currentUser,
                {
                    name: fileEntry.name || 'dokument.pdf',
                    type: fileEntry.type || 'application/pdf',
                    bytes,
                },
            );
            return c.json({ ok: true, attachment }, 201);
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    router.delete('/attachments/:id', async (c) => {
        const db = getDb(c);
        const id = c.req.param('id');
        try {
            await deleteDraftAttachment(db, getStorage(c), id);
            return c.json({ ok: true });
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    router.post('/', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const body = await c.req.json().catch(() => null);
        const parsed = CreateNewsPostSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Beitragsdaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        // In Cloudflare Workers nutzen wir executionCtx.waitUntil für den asynchronen
        // E-Mail-Versand; in lokalen/Node-Tests fehlt executionCtx und es wird direkt abgewartet.
        let waitUntil: ((p: Promise<unknown>) => void) | undefined;
        try {
            const ctx = c.executionCtx;
            if (ctx && typeof ctx.waitUntil === 'function') {
                waitUntil = (p) => ctx.waitUntil(p);
            }
        } catch {
            waitUntil = undefined;
        }

        try {
            const result = await publishNewsPost(
                db,
                c.env,
                currentUser,
                parsed.data,
                { waitUntil, emailOptions },
            );
            return c.json({ ok: true, ...result }, 201);
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    router.patch('/:id', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const id = c.req.param('id');
        const body = await c.req.json().catch(() => null);
        const parsed = UpdateNewsPostSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Änderungsdaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        try {
            await updateNewsPost(db, currentUser, id, parsed.data);
            return c.json({ ok: true });
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    router.delete('/:id', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const id = c.req.param('id');
        try {
            await deleteNewsPost(db, getStorage(c), currentUser, id);
            return c.json({ ok: true });
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    return router;
}
