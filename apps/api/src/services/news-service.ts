import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type {
    CreateNewsPost,
    NewsCategory,
    NewsTargetAudience,
    UpdateNewsPost,
} from '@chorisma/shared';
import { CHOIR_RESOURCES, NEWS_CATEGORY_LABELS } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { runAtomicBatch } from '../db/atomic.js';
import { members, newsAttachments, newsPosts } from '../db/schema.js';
import type { AuthContextUser, Env } from '../env.js';
import { sendEmail, type EmailSenderOptions } from '../lib/email.js';
import { buildAuditLogInsert, recordAuditEvent } from './audit-service.js';
import { DomainError } from './member-service.js';

export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface AttachmentObject {
    arrayBuffer(): Promise<ArrayBuffer>;
    contentType?: string;
}

export interface AttachmentStorage {
    put(
        key: string,
        data: ArrayBuffer | Uint8Array,
        options?: { contentType?: string },
    ): Promise<void>;
    get(key: string): Promise<AttachmentObject | null>;
    delete(key: string): Promise<void>;
}

/**
 * Adapter für Cloudflare R2Bucket auf das testbare `AttachmentStorage`-Interface.
 */
export function wrapR2Bucket(bucket?: R2Bucket): AttachmentStorage | null {
    if (!bucket) return null;
    return {
        async put(key, data, options) {
            await bucket.put(key, data, {
                httpMetadata: options?.contentType
                    ? { contentType: options.contentType }
                    : undefined,
            });
        },
        async get(key) {
            const obj = await bucket.get(key);
            if (!obj) return null;
            return {
                arrayBuffer: () => obj.arrayBuffer(),
                contentType: obj.httpMetadata?.contentType,
            };
        },
        async delete(key) {
            await bucket.delete(key);
        },
    };
}

/**
 * Bereinigt hochgeladene PDF-Dateinamen sicher gegen Path-Traversal & Header-Injection.
 */
export function sanitizePdfFileName(raw: string): string {
    const base = raw
        .replace(/\\/g, '/')
        .split('/')
        .pop()
        ?.replace(/[\r\n\0"]/g, '')
        .trim();

    const cleaned = (base || 'dokument.pdf')
        .replace(/[^a-zA-Z0-9äöüÄÖÜß._ -]/g, '_')
        .replace(/\s+/g, ' ')
        .slice(0, 120);

    if (!cleaned.toLowerCase().endsWith('.pdf')) {
        return `${cleaned}.pdf`;
    }
    return cleaned;
}

/**
 * Prüft Dateigröße, MIME-Typ und PDF-Magic-Bytes (`%PDF-`).
 */
export function validatePdfUpload(
    bytes: Uint8Array,
    contentType: string,
): void {
    if (bytes.byteLength === 0) {
        throw new DomainError('Die hochgeladene Datei ist leer.', 400);
    }
    if (bytes.byteLength > MAX_PDF_SIZE_BYTES) {
        throw new DomainError(
            'PDF-Dateien dürfen maximal 10 MB groß sein.',
            400,
        );
    }
    const normalizedType = contentType.toLowerCase().split(';')[0]?.trim();
    if (normalizedType && normalizedType !== 'application/pdf') {
        throw new DomainError(
            'Es sind ausschließlich PDF-Dateien (application/pdf) erlaubt.',
            400,
        );
    }
    // PDF-Magic-Bytes: "%PDF-" (0x25 0x50 0x44 0x46 0x2D)
    const isPdfSignature =
        bytes.byteLength >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d;

    if (!isPdfSignature) {
        throw new DomainError(
            'Ungültiges Dateiformat: Datei enthält keine gültige PDF-Signatur.',
            400,
        );
    }
}

export async function uploadPdfAttachment(
    db: AppDb,
    storage: AttachmentStorage | null,
    actor: AuthContextUser,
    file: { name: string; type: string; bytes: Uint8Array },
) {
    if (!storage) {
        throw new DomainError(
            'Dateispeicher (Cloudflare R2) ist in dieser Umgebung nicht konfiguriert.',
            400,
        );
    }

    validatePdfUpload(file.bytes, file.type);

    const id = crypto.randomUUID();
    const safeName = sanitizePdfFileName(file.name);
    const year = new Date().getFullYear();
    const r2Key = `news/${year}/${id}.pdf`;
    const now = new Date();

    await storage.put(r2Key, file.bytes, { contentType: 'application/pdf' });

    await db.insert(newsAttachments).values({
        id,
        postId: null,
        r2Key,
        fileName: safeName,
        contentType: 'application/pdf',
        sizeBytes: file.bytes.byteLength,
        uploadedByUserId: actor.id,
        createdAt: now,
    });

    return {
        id,
        fileName: safeName,
        contentType: 'application/pdf',
        sizeBytes: file.bytes.byteLength,
        createdAt: now.getTime(),
    };
}

export async function deleteDraftAttachment(
    db: AppDb,
    storage: AttachmentStorage | null,
    attachmentId: string,
): Promise<void> {
    const [row] = await db
        .select()
        .from(newsAttachments)
        .where(eq(newsAttachments.id, attachmentId))
        .limit(1);

    if (!row) {
        throw new DomainError('Anhang nicht gefunden.', 404);
    }

    if (storage) {
        await storage.delete(row.r2Key).catch(() => undefined);
    }
    await db.delete(newsAttachments).where(eq(newsAttachments.id, attachmentId));
}

export async function listNewsPosts(
    db: AppDb,
    options?: { category?: NewsCategory; limit?: number },
) {
    const safeLimit = Math.min(Math.max(options?.limit ?? 50, 1), 100);
    const posts = options?.category
        ? await db
              .select()
              .from(newsPosts)
              .where(eq(newsPosts.category, options.category))
              .orderBy(desc(newsPosts.pinned), desc(newsPosts.publishedAt))
              .limit(safeLimit)
        : await db
              .select()
              .from(newsPosts)
              .orderBy(desc(newsPosts.pinned), desc(newsPosts.publishedAt))
              .limit(safeLimit);

    const postIds = posts.map((p) => p.id);
    const attachmentsByPost = new Map<
        string,
        Array<{
            id: string;
            fileName: string;
            contentType: string;
            sizeBytes: number;
            createdAt: number;
        }>
    >();

    if (postIds.length > 0) {
        const attachmentRows = await db
            .select()
            .from(newsAttachments)
            .where(inArray(newsAttachments.postId, postIds));

        for (const att of attachmentRows) {
            if (!att.postId) continue;
            const list = attachmentsByPost.get(att.postId) ?? [];
            list.push({
                id: att.id,
                fileName: att.fileName,
                contentType: att.contentType,
                sizeBytes: att.sizeBytes,
                createdAt: att.createdAt.getTime(),
            });
            attachmentsByPost.set(att.postId, list);
        }
    }

    return posts.map((post) => ({
        id: post.id,
        title: post.title,
        bodyMarkdown: post.contentMarkdown,
        category: post.category,
        pinned: post.pinned,
        authorName: post.authorName,
        emailTargetAudience: post.emailTargetAudience,
        emailSentAt: post.emailSentAt?.getTime() ?? null,
        emailRecipientCount: post.emailRecipientCount,
        publishedAt: post.publishedAt.getTime(),
        createdAt: post.createdAt.getTime(),
        updatedAt: post.updatedAt.getTime(),
        attachments: attachmentsByPost.get(post.id) ?? [],
    }));
}

function statusesForAudience(audience: NewsTargetAudience) {
    switch (audience) {
        case 'active':
            return ['active'] as const;
        case 'active_and_passive':
            return ['active', 'passive'] as const;
        case 'all_with_trials':
            return ['active', 'passive', 'trial', 'trial_form_open'] as const;
    }
}

function stripMarkdownForPlainText(md: string): string {
    return md
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
        .replace(/[#*_`>]/g, '')
        .trim();
}

export async function publishNewsPost(
    db: AppDb,
    env: Env,
    actor: AuthContextUser,
    input: CreateNewsPost,
    options?: {
        waitUntil?: (promise: Promise<unknown>) => void;
        emailOptions?: EmailSenderOptions;
    },
) {
    const now = new Date();
    const postId = crypto.randomUUID();
    const attachmentIds = [...new Set(input.attachmentIds ?? [])];

    let linkedAttachments: Array<{ id: string; fileName: string }> = [];
    if (attachmentIds.length > 0) {
        const rows = await db
            .select({
                id: newsAttachments.id,
                fileName: newsAttachments.fileName,
                postId: newsAttachments.postId,
            })
            .from(newsAttachments)
            .where(inArray(newsAttachments.id, attachmentIds));

        const unlinked = rows.filter((r) => r.postId === null);
        if (unlinked.length !== attachmentIds.length) {
            throw new DomainError(
                'Mindestens ein angegebener PDF-Anhang existiert nicht oder ist bereits verknüpft.',
                400,
            );
        }
        linkedAttachments = unlinked.map((r) => ({
            id: r.id,
            fileName: r.fileName,
        }));
    }

    const statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
        db.insert(newsPosts).values({
            id: postId,
            title: input.title.trim(),
            contentMarkdown: input.bodyMarkdown.trim(),
            category: input.category,
            pinned: input.pinned,
            authorUserId: actor.id,
            authorName: actor.name,
            emailTargetAudience: input.sendEmail ? input.targetAudience : null,
            emailSentAt: null,
            emailRecipientCount: null,
            publishedAt: now,
            createdAt: now,
            updatedAt: now,
        }),
        buildAuditLogInsert(db, {
            actor,
            action: 'news.published',
            targetType: 'news_post',
            targetId: postId,
            summary: `News-Beitrag "${input.title.trim().slice(0, 80)}" veröffentlicht (${NEWS_CATEGORY_LABELS[input.category]}${linkedAttachments.length > 0 ? `, ${linkedAttachments.length} PDF(s)` : ''}${input.sendEmail ? `, E-Mail: ${input.targetAudience}` : ''})`,
            createdAt: now,
        }),
    ];

    if (attachmentIds.length > 0) {
        statements.push(
            db
                .update(newsAttachments)
                .set({ postId })
                .where(
                    and(
                        inArray(newsAttachments.id, attachmentIds),
                        isNull(newsAttachments.postId),
                    ),
                ),
        );
    }

    await runAtomicBatch(db, statements);

    let emailRecipientCount = 0;

    if (input.sendEmail) {
        const allowedStatuses = [...statusesForAudience(input.targetAudience)];
        const memberRows = await db
            .select({
                firstName: members.firstName,
                lastName: members.lastName,
                email: members.email,
            })
            .from(members)
            .where(inArray(members.status, allowedStatuses));

        // Eindeutige Empfänger – einzelne E-Mails statt BCC!
        const uniqueRecipients = new Map<
            string,
            { email: string; name: string }
        >();
        for (const m of memberRows) {
            const email = m.email?.trim().toLowerCase();
            if (!email) continue;
            if (!uniqueRecipients.has(email)) {
                uniqueRecipients.set(email, {
                    email,
                    name: `${m.firstName} ${m.lastName}`.trim(),
                });
            }
        }

        const recipients = [...uniqueRecipients.values()];
        emailRecipientCount = recipients.length;

        const baseUrl = env.APP_URL.replace(/\/$/, '');
        const plainBody = stripMarkdownForPlainText(input.bodyMarkdown);
        const attachmentSection =
            linkedAttachments.length > 0
                ? [
                      '',
                      'PDF-Anhänge (nach Login in der App abrufbar):',
                      ...linkedAttachments.map(
                          (att) =>
                              `- ${att.fileName}: ${baseUrl}/api/news/attachments/${att.id}`,
                      ),
                  ].join('\n')
                : '';

        const dispatchJob = async () => {
            let sentCount = 0;
            for (const recipient of recipients) {
                try {
                    await sendEmail(
                        env,
                        {
                            to: recipient.email,
                            toName: recipient.name,
                            replyTo: env.EMAIL_REPLY_TO,
                            subject: `[CHORisma] ${input.title.trim()}`,
                            text: [
                                `Hallo ${recipient.name.split(' ')[0] || 'Chormitglied'},`,
                                '',
                                plainBody,
                                attachmentSection,
                                '',
                                `Im Newsfeed lesen: ${baseUrl}/`,
                                '',
                                'Herzliche Grüße',
                                `${actor.name} · CHORisma Leipzig e.V.`,
                                '',
                                '--',
                                `${CHOIR_RESOURCES.sheetMusicAndLearningFiles.label}: ${CHOIR_RESOURCES.sheetMusicAndLearningFiles.url}`,
                            ]
                                .filter((line) => line !== undefined)
                                .join('\n'),
                        },
                        options?.emailOptions,
                    );
                    sentCount += 1;
                } catch (err) {
                    console.error(
                        JSON.stringify({
                            event: 'news_email_recipient_failed',
                            postId,
                            error:
                                err instanceof Error
                                    ? err.message
                                    : 'Unknown error',
                        }),
                    );
                }
            }

            await db
                .update(newsPosts)
                .set({
                    emailSentAt: new Date(),
                    emailRecipientCount: sentCount,
                    updatedAt: new Date(),
                })
                .where(eq(newsPosts.id, postId));
        };

        if (options?.waitUntil) {
            options.waitUntil(dispatchJob());
        } else {
            await dispatchJob();
        }
    }

    return {
        id: postId,
        emailDispatched: input.sendEmail,
        emailRecipientCount,
    };
}

export async function updateNewsPost(
    db: AppDb,
    actor: AuthContextUser,
    postId: string,
    input: UpdateNewsPost,
) {
    const [existing] = await db
        .select()
        .from(newsPosts)
        .where(eq(newsPosts.id, postId))
        .limit(1);

    if (!existing) {
        throw new DomainError('Beitrag nicht gefunden.', 404);
    }

    const now = new Date();
    const updates: Partial<typeof newsPosts.$inferInsert> = {
        updatedAt: now,
    };
    if (input.title !== undefined) updates.title = input.title.trim();
    if (input.bodyMarkdown !== undefined)
        updates.contentMarkdown = input.bodyMarkdown.trim();
    if (input.category !== undefined) updates.category = input.category;
    if (input.pinned !== undefined) updates.pinned = input.pinned;

    await runAtomicBatch(db, [
        db.update(newsPosts).set(updates).where(eq(newsPosts.id, postId)),
        buildAuditLogInsert(db, {
            actor,
            action: 'news.updated',
            targetType: 'news_post',
            targetId: postId,
            summary: `News-Beitrag "${(input.title ?? existing.title).slice(0, 80)}" aktualisiert`,
            createdAt: now,
        }),
    ]);
}

export async function deleteNewsPost(
    db: AppDb,
    storage: AttachmentStorage | null,
    actor: AuthContextUser,
    postId: string,
) {
    const [existing] = await db
        .select()
        .from(newsPosts)
        .where(eq(newsPosts.id, postId))
        .limit(1);

    if (!existing) {
        throw new DomainError('Beitrag nicht gefunden.', 404);
    }

    const attached = await db
        .select({ r2Key: newsAttachments.r2Key })
        .from(newsAttachments)
        .where(eq(newsAttachments.postId, postId));

    if (storage) {
        for (const att of attached) {
            await storage.delete(att.r2Key).catch(() => undefined);
        }
    }

    await db.delete(newsPosts).where(eq(newsPosts.id, postId));

    await recordAuditEvent(db, {
        actor,
        action: 'news.deleted',
        targetType: 'news_post',
        targetId: postId,
        summary: `News-Beitrag "${existing.title.slice(0, 80)}" gelöscht`,
    });
}
