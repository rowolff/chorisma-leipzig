import { Hono } from 'hono';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
    AcceptPrivacyPolicySchema,
    ChangeMyPasswordSchema,
    UpdateMyProfileSchema,
} from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { duesAssessments, duesPayments, members, user } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import { createAuth } from '../lib/auth.js';
import { recordAuditEvent } from '../services/audit-service.js';
import {
    buildMemberAvatarUrl,
    deleteMemberAvatar,
    MAX_AVATAR_SIZE_BYTES,
    uploadMemberAvatar,
} from '../services/avatar-service.js';
import { DomainError } from '../services/member-service.js';
import type { AttachmentStorage } from '../services/news-service.js';

const MAX_AVATAR_MULTIPART_BYTES = MAX_AVATAR_SIZE_BYTES + 64 * 1024;

async function readBoundedBody(
    request: Request,
    maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader !== null) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > maxBytes) {
            return null;
        }
    }

    if (!request.body) {
        return new Uint8Array(new ArrayBuffer(0));
    }

    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                await reader.cancel().catch(() => undefined);
                return null;
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }

    const merged = new Uint8Array(new ArrayBuffer(total));
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}

export function createMeRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
    getStorage: (c: {
        env: AppBindings['Bindings'];
    }) => AttachmentStorage | null,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        let memberData = null;
        let duesData = null;

        if (currentUser.memberId) {
            const [memberRow] = await db
                .select({
                    id: members.id,
                    memberNumber: members.memberNumber,
                    status: members.status,
                    firstName: members.firstName,
                    lastName: members.lastName,
                    nameTag: members.nameTag,
                    voiceGroup: members.voiceGroup,
                    email: members.email,
                    phone: members.phone,
                    address: members.address,
                    birthday: members.birthday,
                    chocolateWish: members.chocolateWish,
                    photoConsent: members.photoConsent,
                    tariff: members.tariff,
                    paymentInterval: members.paymentInterval,
                    joinedAt: members.joinedAt,
                    avatarR2Key: members.avatarR2Key,
                    avatarUpdatedAt: members.avatarUpdatedAt,
                })
                .from(members)
                .where(eq(members.id, currentUser.memberId))
                .limit(1);

            if (memberRow) {
                memberData = {
                    id: memberRow.id,
                    memberNumber: memberRow.memberNumber,
                    status: memberRow.status,
                    firstName: memberRow.firstName,
                    lastName: memberRow.lastName,
                    nameTag: memberRow.nameTag,
                    voiceGroup: memberRow.voiceGroup,
                    email: memberRow.email,
                    phone: memberRow.phone,
                    address: memberRow.address,
                    birthday: memberRow.birthday,
                    chocolateWish: memberRow.chocolateWish,
                    photoConsent: memberRow.photoConsent,
                    tariff: memberRow.tariff,
                    paymentInterval: memberRow.paymentInterval,
                    joinedAt: memberRow.joinedAt,
                    avatarUrl: buildMemberAvatarUrl(
                        memberRow.id,
                        memberRow.avatarR2Key,
                        memberRow.avatarUpdatedAt,
                    ),
                };

                const [latestAssessment] = await db
                    .select()
                    .from(duesAssessments)
                    .where(eq(duesAssessments.memberId, memberRow.id))
                    .orderBy(desc(duesAssessments.year))
                    .limit(1);

                if (latestAssessment) {
                    const [paymentSum] = await db
                        .select({
                            totalPaid: sql<number>`coalesce(sum(${duesPayments.amountCents}), 0)`,
                        })
                        .from(duesPayments)
                        .where(
                            and(
                                eq(duesPayments.assessmentId, latestAssessment.id),
                                eq(duesPayments.memberId, memberRow.id),
                            ),
                        );

                    const amountPaidCents = Number(paymentSum?.totalPaid ?? 0);
                    duesData = {
                        year: latestAssessment.year,
                        tariff: latestAssessment.tariff,
                        amountDueCents: latestAssessment.amountDueCents,
                        amountPaidCents,
                        balanceCents:
                            latestAssessment.amountDueCents - amountPaidCents,
                    };
                }
            }
        }

        return c.json({
            user: {
                id: currentUser.id,
                email: currentUser.email,
                name: currentUser.name,
                role: currentUser.role,
                memberId: currentUser.memberId,
                privacyAcceptedAt: currentUser.privacyAcceptedAt,
                privacyPolicyVersion: currentUser.privacyPolicyVersion,
            },
            member: memberData,
            dues: duesData,
        });
    });

    router.post('/privacy-accept', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const body = await c.req.json().catch(() => null);
        const parsed = AcceptPrivacyPolicySchema.safeParse(body);
        if (!parsed.success) {
            return c.json({ error: 'Ungültige Versionsangabe.' }, 400);
        }

        const now = new Date();
        await db
            .update(user)
            .set({
                privacyAcceptedAt: now,
                privacyPolicyVersion: parsed.data.version,
                updatedAt: now,
            })
            .where(eq(user.id, currentUser.id));

        return c.json({
            ok: true,
            privacyAcceptedAt: now.getTime(),
            privacyPolicyVersion: parsed.data.version,
        });
    });

    router.patch('/', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser?.memberId) {
            return c.json(
                { error: 'Kein verknüpftes Mitgliederprofil vorhanden.' },
                404,
            );
        }

        const body = await c.req.json().catch(() => null);
        const parsed = UpdateMyProfileSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Ungültige Eingabedaten.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        const updates: Partial<typeof members.$inferInsert> = {
            updatedAt: new Date(),
        };
        if (parsed.data.address !== undefined) updates.address = parsed.data.address;
        if (parsed.data.phone !== undefined) updates.phone = parsed.data.phone;
        if (parsed.data.chocolateWish !== undefined)
            updates.chocolateWish = parsed.data.chocolateWish;
        if (parsed.data.nameTag !== undefined) updates.nameTag = parsed.data.nameTag;
        if (parsed.data.photoConsent !== undefined)
            updates.photoConsent = parsed.data.photoConsent;

        await db
            .update(members)
            .set(updates)
            .where(eq(members.id, currentUser.memberId));

        return c.json({ ok: true });
    });

    router.post('/avatar', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser?.memberId) {
            return c.json(
                { error: 'Kein verknüpftes Mitgliederprofil vorhanden.' },
                404,
            );
        }

        const boundedBody = await readBoundedBody(
            c.req.raw,
            MAX_AVATAR_MULTIPART_BYTES,
        );
        if (boundedBody === null) {
            return c.json(
                { error: 'Profilbilder dürfen maximal 512 KB groß sein.' },
                413,
            );
        }

        const contentType = c.req.raw.headers.get('content-type');
        const boundedReq = new Request(c.req.raw.url, {
            method: 'POST',
            headers: contentType ? { 'content-type': contentType } : undefined,
            body: boundedBody,
        });

        const formData = await boundedReq.formData().catch(() => null);
        const fileEntry = formData?.get('file');
        if (
            !fileEntry ||
            typeof fileEntry === 'string' ||
            typeof fileEntry.arrayBuffer !== 'function'
        ) {
            return c.json(
                { error: 'Bitte ein Bild im Feld "file" hochladen.' },
                400,
            );
        }

        if (fileEntry.size > MAX_AVATAR_SIZE_BYTES) {
            return c.json(
                { error: 'Profilbilder dürfen maximal 512 KB groß sein.' },
                413,
            );
        }

        const bytes = new Uint8Array(await fileEntry.arrayBuffer());
        try {
            const result = await uploadMemberAvatar(
                db,
                getStorage(c),
                currentUser.memberId,
                bytes,
            );
            return c.json({ ok: true, ...result }, 201);
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    router.delete('/avatar', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser?.memberId) {
            return c.json(
                { error: 'Kein verknüpftes Mitgliederprofil vorhanden.' },
                404,
            );
        }

        try {
            await deleteMemberAvatar(db, getStorage(c), currentUser.memberId);
            return c.json({ ok: true });
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    router.post('/change-password', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        const body = await c.req.json().catch(() => null);
        const parsed = ChangeMyPasswordSchema.safeParse(body);
        if (!parsed.success) {
            return c.json(
                {
                    error: 'Bitte aktuelles Passwort und ein neues Passwort (mind. 10 Zeichen) angeben.',
                    details: parsed.error.flatten(),
                },
                400,
            );
        }

        if (parsed.data.currentPassword === parsed.data.newPassword) {
            return c.json(
                { error: 'Das neue Passwort muss sich vom aktuellen Passwort unterscheiden.' },
                400,
            );
        }

        const auth = createAuth(c.env, db);
        try {
            await auth.api.changePassword({
                headers: c.req.raw.headers,
                body: {
                    currentPassword: parsed.data.currentPassword,
                    newPassword: parsed.data.newPassword,
                    revokeOtherSessions: parsed.data.revokeOtherSessions,
                },
            });
        } catch {
            return c.json(
                { error: 'Das aktuelle Passwort stimmt nicht.' },
                400,
            );
        }

        await recordAuditEvent(db, {
            actor: currentUser,
            action: 'auth.password_changed',
            targetType: 'user',
            targetId: currentUser.id,
            summary: parsed.data.revokeOtherSessions
                ? 'Eigenes Passwort geändert (andere Sitzungen abgemeldet)'
                : 'Eigenes Passwort geändert',
        });

        return c.json({ ok: true });
    });

    return router;
}
