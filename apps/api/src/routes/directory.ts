import { Hono } from 'hono';
import { asc, inArray } from 'drizzle-orm';
import { VoiceGroupSchema, type DirectoryMember } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { members } from '../db/schema.js';
import type { AppBindings } from '../env.js';
import {
    buildMemberAvatarUrl,
    getMemberAvatarObject,
} from '../services/avatar-service.js';
import { DomainError } from '../services/member-service.js';
import type { AttachmentStorage } from '../services/news-service.js';

export function createDirectoryRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
    getStorage: (c: {
        env: AppBindings['Bindings'];
    }) => AttachmentStorage | null,
) {
    const router = new Hono<AppBindings>();

    /**
     * GET /api/directory
     * HARTE DATENSCHUTZ-REGEL (AGENTS.md §4.3):
     * Gibt AUSSCHLIESSLICH id, firstName, lastName, nameTag, voiceGroup & avatarUrl zurück –
     * niemals Adresse, Telefon, E-Mail, Geburtsdatum, Beitragsdaten oder interne R2-Keys.
     */
    router.get('/', async (c) => {
        const db = getDb(c);
        const voiceGroupParam = c.req.query('voiceGroup');
        const searchParam = c.req.query('q')?.trim().toLowerCase();

        const rows = await db
            .select({
                id: members.id,
                firstName: members.firstName,
                lastName: members.lastName,
                nameTag: members.nameTag,
                voiceGroup: members.voiceGroup,
                avatarR2Key: members.avatarR2Key,
                avatarUpdatedAt: members.avatarUpdatedAt,
            })
            .from(members)
            .where(inArray(members.status, ['active', 'passive']))
            .orderBy(asc(members.lastName), asc(members.firstName));

        let filtered: DirectoryMember[] = rows.map((row) => ({
            id: row.id,
            firstName: row.firstName,
            lastName: row.lastName,
            nameTag: row.nameTag,
            voiceGroup: row.voiceGroup,
            avatarUrl: buildMemberAvatarUrl(
                row.id,
                row.avatarR2Key,
                row.avatarUpdatedAt,
            ),
        }));

        if (voiceGroupParam) {
            const parsedVoice = VoiceGroupSchema.safeParse(voiceGroupParam);
            if (parsedVoice.success) {
                filtered = filtered.filter(
                    (m) => m.voiceGroup === parsedVoice.data,
                );
            }
        }

        if (searchParam) {
            filtered = filtered.filter((m) => {
                const fullName = `${m.firstName} ${m.lastName}`.toLowerCase();
                const tag = (m.nameTag ?? '').toLowerCase();
                return fullName.includes(searchParam) || tag.includes(searchParam);
            });
        }

        return c.json({ members: filtered });
    });

    /**
     * GET /api/directory/:memberId/avatar
     * Auth-geschützte Auslieferung von Profilbildern aus Cloudflare R2.
     */
    router.get('/:memberId/avatar', async (c) => {
        const db = getDb(c);
        const currentUser = c.get('user');
        if (!currentUser) {
            return c.json({ error: 'Nicht angemeldet.' }, 401);
        }

        try {
            const avatar = await getMemberAvatarObject(
                db,
                getStorage(c),
                c.req.param('memberId'),
                currentUser,
            );
            return new Response(avatar.bytes, {
                status: 200,
                headers: {
                    'Content-Type': avatar.contentType,
                    'X-Content-Type-Options': 'nosniff',
                    'Cache-Control': 'private, max-age=300',
                },
            });
        } catch (err) {
            if (err instanceof DomainError) {
                return c.json({ error: err.message }, err.status);
            }
            throw err;
        }
    });

    return router;
}
