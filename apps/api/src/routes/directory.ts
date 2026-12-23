import { Hono } from 'hono';
import { asc, inArray } from 'drizzle-orm';
import { VoiceGroupSchema, type DirectoryMember } from '@chorisma/shared';
import type { AppDb } from '../db/index.js';
import { members } from '../db/schema.js';
import type { AppBindings } from '../env.js';

export function createDirectoryRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    /**
     * GET /api/directory
     * HARTE DATENSCHUTZ-REGEL (AGENTS.md §4.3):
     * Selektiert AUSSCHLIESSLICH id, firstName, lastName, nameTag, voiceGroup –
     * niemals Adresse, Telefon, E-Mail, Geburtsdatum oder Beitragsdaten.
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

    return router;
}
