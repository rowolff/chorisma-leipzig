import { and, asc, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type {
    CreateNewsComment,
    CreateNewsPost,
    ModerateNewsComment,
    NewsCategory,
    NewsTargetAudience,
    UpdateNewsComment,
    UpdateNewsPost,
} from '@chorisma/shared';
import {
    CHOIR_RESOURCES,
    hasPermission,
    NEWS_CATEGORY_LABELS,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { runAtomicBatch } from '../db/atomic.js';
import {
    members,
    newsAttachments,
    newsComments,
    newsPosts,
    user,
} from '../db/schema.js';
import type { AuthContextUser, Env } from '../env.js';
import { sendEmail, type EmailSenderOptions } from '../lib/email.js';
import { renderChorismaEmailHtml } from '../lib/email-template.js';
import { buildAuditLogInsert, recordAuditEvent } from './audit-service.js';
import { buildMemberAvatarUrl } from './avatar-service.js';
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

function escapeLikePattern(raw: string): string {
    return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * SQLites eingebautes `lower()` wandelt nur ASCII um; deutsche Umlaute (Ä/Ö/Ü)
 * werden daher explizit zusätzlich normalisiert.
 */
function sqlLowerGerman(column: typeof newsPosts.title | typeof newsPosts.contentMarkdown) {
    return sql`replace(replace(replace(lower(${column}), 'Ä', 'ä'), 'Ö', 'ö'), 'Ü', 'ü')`;
}

/**
 * Ermittelt den Anzeigenamen serverseitig aus der verknüpften `members`-Tabelle,
 * damit Änderungen am veränderlichen Better-Auth-Feld `user.name` keinen
 * fremden Autorennamen vortäuschen können.
 */
async function resolveAuthorDisplayName(
    db: AppDb,
    actor: AuthContextUser,
): Promise<string> {
    if (actor.memberId) {
        const [member] = await db
            .select({
                firstName: members.firstName,
                lastName: members.lastName,
            })
            .from(members)
            .where(eq(members.id, actor.memberId))
            .limit(1);

        if (!member) {
            throw new DomainError(
                'Verknüpftes Mitgliederprofil nicht gefunden.',
                403,
            );
        }
        return `${member.firstName} ${member.lastName}`.trim();
    }
    return actor.name;
}

export async function listNewsPostsPage(
    db: AppDb,
    options?: {
        category?: NewsCategory;
        q?: string;
        page?: number;
        limit?: number;
        sort?: 'pinned' | 'latest';
    },
) {
    const safeLimit = Math.min(Math.max(options?.limit ?? 10, 1), 100);
    const safePage = Math.max(options?.page ?? 1, 1);
    const offset = (safePage - 1) * safeLimit;
    const sortMode = options?.sort ?? 'pinned';

    const conditions = [];
    if (options?.category) {
        conditions.push(eq(newsPosts.category, options.category));
    }
    const queryTrimmed = options?.q?.trim();
    if (queryTrimmed) {
        const pattern = `%${escapeLikePattern(queryTrimmed.toLocaleLowerCase('de-DE'))}%`;
        conditions.push(
            or(
                sql`${sqlLowerGerman(newsPosts.title)} LIKE ${pattern} ESCAPE '\\'`,
                sql`${sqlLowerGerman(newsPosts.contentMarkdown)} LIKE ${pattern} ESCAPE '\\'`,
            ),
        );
    }

    const whereClause =
        conditions.length === 0
            ? undefined
            : conditions.length === 1
              ? conditions[0]
              : and(...conditions);

    const [countRow] = whereClause
        ? await db
              .select({ total: sql<number>`count(*)` })
              .from(newsPosts)
              .where(whereClause)
        : await db.select({ total: sql<number>`count(*)` }).from(newsPosts);

    const total = Number(countRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    const orderByClauses =
        sortMode === 'latest'
            ? [desc(newsPosts.publishedAt)]
            : [desc(newsPosts.pinned), desc(newsPosts.publishedAt)];

    const posts = whereClause
        ? await db
              .select()
              .from(newsPosts)
              .where(whereClause)
              .orderBy(...orderByClauses)
              .limit(safeLimit)
              .offset(offset)
        : await db
              .select()
              .from(newsPosts)
              .orderBy(...orderByClauses)
              .limit(safeLimit)
              .offset(offset);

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
    const commentCountByPost = new Map<string, number>();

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

        const commentCounts = await db
            .select({
                postId: newsComments.postId,
                count: sql<number>`count(*)`,
            })
            .from(newsComments)
            .where(
                and(
                    inArray(newsComments.postId, postIds),
                    isNull(newsComments.hiddenAt),
                ),
            )
            .groupBy(newsComments.postId);

        for (const row of commentCounts) {
            commentCountByPost.set(row.postId, Number(row.count ?? 0));
        }
    }

    return {
        posts: posts.map((post) => ({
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
            commentCount: commentCountByPost.get(post.id) ?? 0,
        })),
        total,
        page: safePage,
        limit: safeLimit,
        totalPages,
    };
}

export async function listNewsPosts(
    db: AppDb,
    options?: { category?: NewsCategory; limit?: number },
) {
    const result = await listNewsPostsPage(db, {
        category: options?.category,
        page: 1,
        limit: options?.limit ?? 50,
    });
    return result.posts;
}

export async function getNewsPostDetail(
    db: AppDb,
    postId: string,
    viewer: AuthContextUser,
) {
    const [post] = await db
        .select()
        .from(newsPosts)
        .where(eq(newsPosts.id, postId))
        .limit(1);

    if (!post) {
        throw new DomainError('Beitrag nicht gefunden.', 404);
    }

    const attachmentRows = await db
        .select()
        .from(newsAttachments)
        .where(eq(newsAttachments.postId, postId));

    const commentRows = await db
        .select({
            comment: newsComments,
            memberId: members.id,
            memberStatus: members.status,
            avatarR2Key: members.avatarR2Key,
            avatarUpdatedAt: members.avatarUpdatedAt,
        })
        .from(newsComments)
        .leftJoin(user, eq(newsComments.authorUserId, user.id))
        .leftJoin(members, eq(user.memberId, members.id))
        .where(eq(newsComments.postId, postId))
        .orderBy(asc(newsComments.createdAt));

    const isModerator = hasPermission(viewer.role, 'news:manage');
    const visibleCommentCount = commentRows.filter(
        (r) => !r.comment.hiddenAt,
    ).length;

    return {
        post: {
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
            attachments: attachmentRows.map((att) => ({
                id: att.id,
                fileName: att.fileName,
                contentType: att.contentType,
                sizeBytes: att.sizeBytes,
                createdAt: att.createdAt.getTime(),
            })),
            commentCount: visibleCommentCount,
        },
        comments: commentRows.map(({ comment: c, memberId, memberStatus, avatarR2Key, avatarUpdatedAt }) => {
            const isHidden = c.hiddenAt !== null;
            const showAvatar =
                memberId &&
                (!isHidden || isModerator) &&
                (memberStatus === 'active' ||
                    memberStatus === 'passive' ||
                    memberStatus === 'paused' ||
                    isModerator);
            return {
                id: c.id,
                postId: c.postId,
                authorName: c.authorName,
                authorAvatarUrl: showAvatar
                    ? buildMemberAvatarUrl(memberId, avatarR2Key, avatarUpdatedAt)
                    : null,
                body: isHidden && !isModerator ? '' : c.body,
                isOwn: c.authorUserId === viewer.id,
                isHidden,
                hiddenAt: c.hiddenAt?.getTime() ?? null,
                hiddenReason: isHidden ? c.hiddenReason : null,
                editedAt: c.editedAt?.getTime() ?? null,
                createdAt: c.createdAt.getTime(),
                updatedAt: c.updatedAt.getTime(),
            };
        }),
    };
}

export async function createNewsComment(
    db: AppDb,
    actor: AuthContextUser,
    postId: string,
    input: CreateNewsComment,
) {
    const [post] = await db
        .select({ id: newsPosts.id })
        .from(newsPosts)
        .where(eq(newsPosts.id, postId))
        .limit(1);

    if (!post) {
        throw new DomainError('Beitrag nicht gefunden.', 404);
    }

    const now = new Date();
    const id = crypto.randomUUID();
    const trimmed = input.body.trim();
    const authorName = await resolveAuthorDisplayName(db, actor);

    await db.insert(newsComments).values({
        id,
        postId,
        authorUserId: actor.id,
        authorName,
        body: trimmed,
        editedAt: null,
        hiddenAt: null,
        hiddenByUserId: null,
        hiddenReason: null,
        createdAt: now,
        updatedAt: now,
    });

    return {
        id,
        postId,
        authorName,
        body: trimmed,
        isOwn: true,
        isHidden: false,
        hiddenAt: null,
        hiddenReason: null,
        editedAt: null,
        createdAt: now.getTime(),
        updatedAt: now.getTime(),
    };
}

export async function updateOwnNewsComment(
    db: AppDb,
    actor: AuthContextUser,
    commentId: string,
    input: UpdateNewsComment,
) {
    const [existing] = await db
        .select()
        .from(newsComments)
        .where(eq(newsComments.id, commentId))
        .limit(1);

    if (!existing) {
        throw new DomainError('Kommentar nicht gefunden.', 404);
    }
    if (existing.authorUserId !== actor.id) {
        throw new DomainError(
            'Du kannst nur deine eigenen Kommentare bearbeiten.',
            403,
        );
    }
    if (existing.hiddenAt !== null) {
        throw new DomainError(
            'Ausgeblendete Kommentare können nicht mehr bearbeitet werden.',
            403,
        );
    }

    const now = new Date();
    const updatedRows = await db
        .update(newsComments)
        .set({
            body: input.body.trim(),
            editedAt: now,
            updatedAt: now,
        })
        .where(
            and(
                eq(newsComments.id, commentId),
                eq(newsComments.authorUserId, actor.id),
                isNull(newsComments.hiddenAt),
            ),
        )
        .returning({ id: newsComments.id });

    if (updatedRows.length === 0) {
        throw new DomainError(
            'Der Kommentar wurde zwischenzeitlich ausgeblendet oder entfernt und kann nicht mehr bearbeitet werden.',
            409,
        );
    }

    return { id: commentId, editedAt: now.getTime() };
}

export async function deleteNewsComment(
    db: AppDb,
    actor: AuthContextUser,
    commentId: string,
) {
    const [existing] = await db
        .select()
        .from(newsComments)
        .where(eq(newsComments.id, commentId))
        .limit(1);

    if (!existing) {
        throw new DomainError('Kommentar nicht gefunden.', 404);
    }

    const isOwn = existing.authorUserId === actor.id;
    const isModerator = hasPermission(actor.role, 'news:manage');

    if (!isOwn && !isModerator) {
        throw new DomainError(
            'Du kannst nur deine eigenen Kommentare löschen.',
            403,
        );
    }

    if (!isOwn && isModerator) {
        await runAtomicBatch(db, [
            db.delete(newsComments).where(eq(newsComments.id, commentId)),
            buildAuditLogInsert(db, {
                actor,
                action: 'news.comment_deleted',
                targetType: 'news_comment',
                targetId: commentId,
                summary: `Kommentar von "${existing.authorName}" unter Beitrag ${existing.postId.slice(0, 8)} endgültig gelöscht`,
            }),
        ]);
        return;
    }

    await db.delete(newsComments).where(eq(newsComments.id, commentId));
}

export async function setNewsCommentVisibility(
    db: AppDb,
    actor: AuthContextUser,
    commentId: string,
    input: ModerateNewsComment,
) {
    const [existing] = await db
        .select()
        .from(newsComments)
        .where(eq(newsComments.id, commentId))
        .limit(1);

    if (!existing) {
        throw new DomainError('Kommentar nicht gefunden.', 404);
    }

    const now = new Date();
    const reason = input.reason?.trim() || null;

    await runAtomicBatch(db, [
        db
            .update(newsComments)
            .set({
                hiddenAt: input.hidden ? now : null,
                hiddenByUserId: input.hidden ? actor.id : null,
                hiddenReason: input.hidden ? reason : null,
                updatedAt: now,
            })
            .where(eq(newsComments.id, commentId)),
        buildAuditLogInsert(db, {
            actor,
            action: input.hidden
                ? 'news.comment_hidden'
                : 'news.comment_unhidden',
            targetType: 'news_comment',
            targetId: commentId,
            summary: input.hidden
                ? `Kommentar von "${existing.authorName}" ausgeblendet${reason ? ` (Grund: ${reason.slice(0, 120)})` : ''}`
                : `Kommentar von "${existing.authorName}" wieder eingeblendet`,
            createdAt: now,
        }),
    ]);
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

    const authorName = await resolveAuthorDisplayName(db, actor);
    const statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] = [
        db.insert(newsPosts).values({
            id: postId,
            title: input.title.trim(),
            contentMarkdown: input.bodyMarkdown.trim(),
            category: input.category,
            pinned: input.pinned,
            authorUserId: actor.id,
            authorName,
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
        const trimmedTitle = input.title.trim();
        const postUrl = `${baseUrl}/news/${postId}`;
        const plainBody = stripMarkdownForPlainText(input.bodyMarkdown);
        const preheader = plainBody.replace(/\s+/g, ' ').trim().slice(0, 140);
        const attachmentLinks = linkedAttachments.map((att) => ({
            fileName: att.fileName,
            url: `${baseUrl}/api/news/attachments/${att.id}`,
        }));
        const attachmentSection =
            attachmentLinks.length > 0
                ? [
                      '',
                      'PDF-Anhänge (nach Login in der App abrufbar):',
                      ...attachmentLinks.map((att) => `- ${att.fileName}: ${att.url}`),
                  ].join('\n')
                : '';

        const dispatchJob = async () => {
            let sentCount = 0;
            for (const recipient of recipients) {
                const firstName = recipient.name.split(' ')[0] || 'Chormitglied';
                const greeting = `Hallo ${firstName},`;
                try {
                    await sendEmail(
                        env,
                        {
                            to: recipient.email,
                            toName: recipient.name,
                            replyTo: env.EMAIL_REPLY_TO,
                            subject: `[CHORisma] ${trimmedTitle}`,
                            text: [
                                greeting,
                                '',
                                plainBody,
                                attachmentSection,
                                '',
                                `Im Newsfeed lesen & kommentieren: ${postUrl}`,
                                '',
                                'Herzliche Grüße',
                                `${authorName} · CHORisma Leipzig e.V.`,
                                '',
                                '--',
                                `${CHOIR_RESOURCES.sheetMusicAndLearningFiles.label}: ${CHOIR_RESOURCES.sheetMusicAndLearningFiles.url}`,
                            ]
                                .filter((line) => line !== undefined)
                                .join('\n'),
                            html: renderChorismaEmailHtml({
                                preheader,
                                eyebrow: `CHORisma Leipzig e.V. · ${NEWS_CATEGORY_LABELS[input.category]}`,
                                headline: trimmedTitle,
                                greeting,
                                bodyMarkdown: input.bodyMarkdown,
                                attachments: attachmentLinks,
                                cta: {
                                    label: 'Im Newsfeed lesen & kommentieren',
                                    url: postUrl,
                                },
                                closingLines: [
                                    'Herzliche Grüße',
                                    `${authorName} · CHORisma Leipzig e.V.`,
                                ],
                                includeChoirResourcesFooter: true,
                                appUrl: baseUrl,
                            }),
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
