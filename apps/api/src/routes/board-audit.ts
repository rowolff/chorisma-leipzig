import { Hono } from 'hono';
import type { AppDb } from '../db/index.js';
import type { AppBindings } from '../env.js';
import { listAuditLogs } from '../services/audit-service.js';

export function createBoardAuditRoutes(
    getDb: (c: { env: AppBindings['Bindings'] }) => AppDb,
) {
    const router = new Hono<AppBindings>();

    router.get('/', async (c) => {
        const db = getDb(c);
        const limitParam = Number.parseInt(c.req.query('limit') ?? '150', 10);
        const limit = Number.isNaN(limitParam) ? 150 : limitParam;
        const logs = await listAuditLogs(db, limit);
        return c.json({ logs });
    });

    return router;
}
