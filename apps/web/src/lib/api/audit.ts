import { apiFetch } from './client';

export interface AuditLogEntry {
	id: string;
	actorUserId: string | null;
	actorEmail: string | null;
	actorRole: string | null;
	action: string;
	targetType: string;
	targetId: string | null;
	summary: string;
	createdAt: number;
}

export async function fetchAuditLogs(limit = 150): Promise<AuditLogEntry[]> {
	const res = await apiFetch<{ logs: AuditLogEntry[] }>(
		`/api/board/audit?limit=${limit}`,
	);
	return res.logs;
}
