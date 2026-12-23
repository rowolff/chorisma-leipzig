import type { ReportClientError } from '@chorisma/shared';
import { apiFetch } from './client';

export interface AdminErrorLogItem {
	id: string;
	source:
		| 'window_error'
		| 'unhandled_rejection'
		| 'svelte_error'
		| 'api_error'
		| 'server_error';
	severity: 'error' | 'warn';
	message: string;
	stack: string | null;
	route: string;
	statusCode: number | null;
	browserFamily: string | null;
	osFamily: string | null;
	appVersion: string | null;
	createdAt: number;
}

export interface AdminErrorLogsResponse {
	retentionDays: number;
	summary: {
		total: number;
		last24h: number;
		last7d: number;
	};
	errors: AdminErrorLogItem[];
}

const API_BASE = import.meta.env.PUBLIC_API_BASE_URL ?? '';

/**
 * Sendet einen anonymisierten Fehlerbericht (ohne Cookies, ohne PII).
 */
export async function sendClientError(payload: ReportClientError): Promise<void> {
	try {
		await fetch(`${API_BASE}/api/telemetry/error`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			credentials: 'omit',
			keepalive: true,
			body: JSON.stringify(payload),
		});
	} catch {
		// Telemetrie darf niemals Folgefehler auslösen
	}
}

export async function fetchAdminErrorLogs(): Promise<AdminErrorLogsResponse> {
	return apiFetch<AdminErrorLogsResponse>('/api/board/telemetry/errors');
}

export async function deleteAdminErrorLog(id: string): Promise<{ ok: boolean }> {
	return apiFetch<{ ok: boolean }>(`/api/board/telemetry/errors/${id}`, {
		method: 'DELETE',
	});
}

export async function clearAdminErrorLogs(): Promise<{ ok: boolean }> {
	return apiFetch<{ ok: boolean }>('/api/board/telemetry/errors', {
		method: 'DELETE',
	});
}
