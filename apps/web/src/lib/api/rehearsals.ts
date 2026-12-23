import type { SubmitRsvp, UpcomingRehearsal } from '@chorisma/shared';
import { apiFetch } from './client';

export async function fetchUpcomingRehearsals(): Promise<UpcomingRehearsal[]> {
	const res = await apiFetch<{ rehearsals: UpcomingRehearsal[] }>(
		'/api/rehearsals/upcoming',
	);
	return res.rehearsals;
}

export async function submitRehearsalRsvp(
	rehearsalId: string,
	payload: SubmitRsvp,
): Promise<{ ok: boolean; rsvpStatus: 'attending' | 'excused'; rsvpNote: string | null }> {
	return apiFetch(`/api/rehearsals/${rehearsalId}/rsvp`, {
		method: 'PUT',
		body: JSON.stringify(payload),
	});
}
