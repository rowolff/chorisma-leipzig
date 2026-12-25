import { eq } from 'drizzle-orm';
import { isBoardOrAdmin } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { members } from '../db/schema.js';
import type { AuthContextUser } from '../env.js';
import { DomainError } from './member-service.js';
import type { AttachmentStorage } from './news-service.js';

export const MAX_AVATAR_SIZE_BYTES = 512 * 1024; // 512 KB

export interface DetectedAvatarType {
    contentType: 'image/webp' | 'image/jpeg' | 'image/png';
    ext: 'webp' | 'jpg' | 'png';
}

export function buildMemberAvatarUrl(
    memberId: string,
    avatarR2Key: string | null | undefined,
    avatarUpdatedAt: Date | null | undefined,
): string | null {
    if (!avatarR2Key || !avatarUpdatedAt) return null;
    return `/api/directory/${encodeURIComponent(memberId)}/avatar?v=${avatarUpdatedAt.getTime()}`;
}

/**
 * Erkennt den echten Bildtyp anhand der binären Magic-Bytes (Zero-Trust).
 * Lehnt SVG, HTML, PDF, leere oder zu große Dateien strikt ab.
 */
export function detectAvatarImageType(bytes: Uint8Array): DetectedAvatarType {
    if (bytes.byteLength === 0) {
        throw new DomainError('Die hochgeladene Bilddatei ist leer.', 400);
    }
    if (bytes.byteLength > MAX_AVATAR_SIZE_BYTES) {
        throw new DomainError(
            'Profilbilder dürfen maximal 512 KB groß sein.',
            400,
        );
    }

    // WebP: "RIFF" (0..3) + "WEBP" (8..11)
    if (
        bytes.byteLength >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return { contentType: 'image/webp', ext: 'webp' };
    }

    // JPEG: FF D8 FF
    if (
        bytes.byteLength >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
    ) {
        return { contentType: 'image/jpeg', ext: 'jpg' };
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
        bytes.byteLength >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
    ) {
        return { contentType: 'image/png', ext: 'png' };
    }

    throw new DomainError(
        'Ungültiges Bildformat: Es sind ausschließlich WebP-, JPEG- oder PNG-Dateien erlaubt.',
        400,
    );
}

export async function uploadMemberAvatar(
    db: AppDb,
    storage: AttachmentStorage | null,
    memberId: string,
    bytes: Uint8Array,
) {
    if (!storage) {
        throw new DomainError(
            'Dateispeicher (Cloudflare R2) ist in dieser Umgebung nicht konfiguriert.',
            400,
        );
    }

    const detected = detectAvatarImageType(bytes);

    const [member] = await db
        .select({
            id: members.id,
            avatarR2Key: members.avatarR2Key,
        })
        .from(members)
        .where(eq(members.id, memberId))
        .limit(1);

    if (!member) {
        throw new DomainError('Mitgliederprofil nicht gefunden.', 404);
    }

    const now = new Date();
    const newR2Key = `avatars/${memberId}/${crypto.randomUUID()}.${detected.ext}`;

    await storage.put(newR2Key, bytes, { contentType: detected.contentType });

    try {
        await db
            .update(members)
            .set({
                avatarR2Key: newR2Key,
                avatarContentType: detected.contentType,
                avatarUpdatedAt: now,
                updatedAt: now,
            })
            .where(eq(members.id, memberId));
    } catch (err) {
        await storage.delete(newR2Key).catch(() => undefined);
        throw err;
    }

    if (member.avatarR2Key && member.avatarR2Key !== newR2Key) {
        await storage.delete(member.avatarR2Key).catch(() => undefined);
    }

    return {
        avatarUrl: buildMemberAvatarUrl(memberId, newR2Key, now)!,
        avatarUpdatedAt: now.getTime(),
        contentType: detected.contentType,
        sizeBytes: bytes.byteLength,
    };
}

export async function deleteMemberAvatar(
    db: AppDb,
    storage: AttachmentStorage | null,
    memberId: string,
): Promise<void> {
    const [member] = await db
        .select({
            id: members.id,
            avatarR2Key: members.avatarR2Key,
        })
        .from(members)
        .where(eq(members.id, memberId))
        .limit(1);

    if (!member) {
        throw new DomainError('Mitgliederprofil nicht gefunden.', 404);
    }

    const now = new Date();
    await db
        .update(members)
        .set({
            avatarR2Key: null,
            avatarContentType: null,
            avatarUpdatedAt: null,
            updatedAt: now,
        })
        .where(eq(members.id, memberId));

    if (member.avatarR2Key && storage) {
        await storage.delete(member.avatarR2Key).catch(() => undefined);
    }
}

export async function getMemberAvatarObject(
    db: AppDb,
    storage: AttachmentStorage | null,
    memberId: string,
    viewer: AuthContextUser,
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
    const [member] = await db
        .select({
            id: members.id,
            status: members.status,
            avatarR2Key: members.avatarR2Key,
            avatarContentType: members.avatarContentType,
        })
        .from(members)
        .where(eq(members.id, memberId))
        .limit(1);

    if (!member || !member.avatarR2Key) {
        throw new DomainError('Profilbild nicht gefunden.', 404);
    }

    const isVisibleToMember =
        member.status === 'active' ||
        member.status === 'passive' ||
        member.status === 'paused';

    if (
        !isVisibleToMember &&
        viewer.memberId !== member.id &&
        !isBoardOrAdmin(viewer.role)
    ) {
        throw new DomainError('Profilbild nicht gefunden.', 404);
    }

    if (!storage) {
        throw new DomainError('Dateispeicher (R2) nicht verfügbar.', 400);
    }

    const obj = await storage.get(member.avatarR2Key);
    if (!obj) {
        throw new DomainError('Profilbild im Speicher nicht gefunden.', 404);
    }

    return {
        bytes: await obj.arrayBuffer(),
        contentType: member.avatarContentType || obj.contentType || 'image/webp',
    };
}
