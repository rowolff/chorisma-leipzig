import { Hono } from 'hono';
import { eq, sql } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import { members, newsPosts, rehearsals } from '../db/schema.js';
import type { AppBindings } from '../env.js';

export function createBoardRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/summary', async (c) => {
        const db = getDb(c);

        const [memberCounts] = await db
            .select({
                total: sql<number>`count(*)`,
                active: sql<number>`sum(case when ${members.status} = 'active' then 1 else 0 end)`,
                passive: sql<number>`sum(case when ${members.status} = 'passive' then 1 else 0 end)`,
                trials: sql<number>`sum(case when ${members.status} in ('trial', 'trial_form_open') then 1 else 0 end)`,
            })
            .from(members);

        const [scheduledRehearsals] = await db
            .select({
                count: sql<number>`count(*)`,
            })
            .from(rehearsals)
            .where(eq(rehearsals.status, 'scheduled'));

        const [newsCount] = await db
            .select({
                count: sql<number>`count(*)`,
            })
            .from(newsPosts);

        return c.json({
            members: {
                total: Number(memberCounts?.total ?? 0),
                active: Number(memberCounts?.active ?? 0),
                passive: Number(memberCounts?.passive ?? 0),
                trials: Number(memberCounts?.trials ?? 0),
            },
            scheduledRehearsals: Number(scheduledRehearsals?.count ?? 0),
            newsPosts: Number(newsCount?.count ?? 0),
        });
    });

    return router;
}
