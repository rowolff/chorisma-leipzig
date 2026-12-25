import { eq } from 'drizzle-orm';
import { isBoardOrAdmin } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { members } from '../db/schema.js';
import type { AuthContextUser } from '../env.js';
import { DomainError } from './member-service.js';
import type { AttachmentStorage } from './news-service.js';

export const MAX_AVATAR_SIZE_BYTES = 512 * 1024; // 512 KB
export const MAX_AVATAR_DIMENSION_PX = 1024;
export const MAX_AVATAR_PIXELS = 1024 * 1024; // 1 Megapixel (~4 MiB RGBA)

export interface DetectedAvatarType {
    contentType: 'image/webp' | 'image/jpeg' | 'image/png';
    ext: 'webp' | 'jpg' | 'png';
    width: number;
    height: number;
}

interface ImageDimensions {
    width: number;
    height: number;
}

function parsePngDimensions(bytes: Uint8Array): ImageDimensions | null {
    if (bytes.byteLength < 24) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // IHDR-Chunk muss 13 Bytes lang sein und Signatur "IHDR" tragen
    if (
        view.getUint32(8, false) !== 13 ||
        view.getUint32(12, false) !== 0x49484452
    ) {
        return null;
    }
    return {
        width: view.getUint32(16, false),
        height: view.getUint32(20, false),
    };
}

function parseWebpDimensions(bytes: Uint8Array): ImageDimensions | null {
    if (bytes.byteLength < 25) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunkTag = view.getUint32(12, false);

    // "VP8 " (Lossy)
    if (chunkTag === 0x56503820) {
        if (bytes.byteLength < 30) return null;
        // Keyframe-Bit (Bit 0) muss 0 sein, gefolgt vom Startcode 9D 01 2A
        if (
            (bytes[20]! & 0x01) !== 0 ||
            bytes[23] !== 0x9d ||
            bytes[24] !== 0x01 ||
            bytes[25] !== 0x2a
        ) {
            return null;
        }
        return {
            width: view.getUint16(26, true) & 0x3fff,
            height: view.getUint16(28, true) & 0x3fff,
        };
    }

    // "VP8L" (Lossless)
    if (chunkTag === 0x5650384c) {
        if (bytes[20] !== 0x2f) return null;
        const bits = view.getUint32(21, true);
        return {
            width: (bits & 0x3fff) + 1,
            height: ((bits >>> 14) & 0x3fff) + 1,
        };
    }

    // "VP8X" (Extended)
    if (chunkTag === 0x56503858) {
        if (bytes.byteLength < 30) return null;
        const widthMinusOne =
            bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16);
        const heightMinusOne =
            bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16);
        return {
            width: widthMinusOne + 1,
            height: heightMinusOne + 1,
        };
    }

    return null;
}

function parseJpegDimensions(bytes: Uint8Array): ImageDimensions | null {
    if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
        return null;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;

    while (offset < bytes.byteLength) {
        if (bytes[offset] !== 0xff) return null;
        while (offset < bytes.byteLength && bytes[offset] === 0xff) {
            offset++;
        }
        if (offset >= bytes.byteLength) break;

        const marker = bytes[offset]!;
        offset++;

        // Marker ohne Längensegment (SOI, TEM, RST0..RST7)
        if (
            marker === 0xd8 ||
            marker === 0x01 ||
            (marker >= 0xd0 && marker <= 0xd7)
        ) {
            continue;
        }
        // EOI oder SOS (Start of Scan): SOF muss davor liegen
        if (marker === 0xd9 || marker === 0xda) {
            break;
        }

        if (offset + 2 > bytes.byteLength) return null;
        const segmentLength = view.getUint16(offset, false);
        if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) {
            return null;
        }

        // Start-Of-Frame-Marker (ohne DHT=0xC4, JPG=0xC8, DAC=0xCC)
        const isSof =
            (marker >= 0xc0 && marker <= 0xc3) ||
            (marker >= 0xc5 && marker <= 0xc7) ||
            (marker >= 0xc9 && marker <= 0xcb) ||
            (marker >= 0xcd && marker <= 0xcf);

        if (isSof) {
            if (segmentLength < 7) return null;
            return {
                height: view.getUint16(offset + 3, false),
                width: view.getUint16(offset + 5, false),
            };
        }

        offset += segmentLength;
    }

    return null;
}

function assertValidAvatarDimensions(dims: ImageDimensions | null): ImageDimensions {
    if (!dims || dims.width < 1 || dims.height < 1) {
        throw new DomainError(
            'Die Bildabmessungen konnten nicht gelesen werden. Bitte ein gültiges WebP-, JPEG- oder PNG-Bild hochladen.',
            400,
        );
    }
    if (
        dims.width > MAX_AVATAR_DIMENSION_PX ||
        dims.height > MAX_AVATAR_DIMENSION_PX ||
        dims.width * dims.height > MAX_AVATAR_PIXELS
    ) {
        throw new DomainError(
            `Profilbilder dürfen maximal ${MAX_AVATAR_DIMENSION_PX}×${MAX_AVATAR_DIMENSION_PX} Pixel groß sein.`,
            400,
        );
    }
    return dims;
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
 * Erkennt den echten Bildtyp anhand der binären Magic-Bytes und prüft
 * serverseitig Bildabmessungen & Pixelzahl (Schutz gegen Pixel-Bomben).
 * Lehnt SVG, HTML, PDF, leere, zu große oder ungültige Dateien strikt ab.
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
        const dims = assertValidAvatarDimensions(parseWebpDimensions(bytes));
        return { contentType: 'image/webp', ext: 'webp', ...dims };
    }

    // JPEG: FF D8 FF
    if (
        bytes.byteLength >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
    ) {
        const dims = assertValidAvatarDimensions(parseJpegDimensions(bytes));
        return { contentType: 'image/jpeg', ext: 'jpg', ...dims };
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
        const dims = assertValidAvatarDimensions(parsePngDimensions(bytes));
        return { contentType: 'image/png', ext: 'png', ...dims };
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
