import type { DirectoryMember, VoiceGroup } from '@chorisma/shared';
import { apiFetch } from './client';

export async function fetchDirectory(params?: {
	voiceGroup?: VoiceGroup | '';
	q?: string;
}): Promise<DirectoryMember[]> {
	const query = new URLSearchParams();
	if (params?.voiceGroup) query.set('voiceGroup', params.voiceGroup);
	if (params?.q?.trim()) query.set('q', params.q.trim());

	const suffix = query.toString() ? `?${query.toString()}` : '';
	const res = await apiFetch<{ members: DirectoryMember[] }>(
		`/api/directory${suffix}`,
	);
	return res.members;
}
