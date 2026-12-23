import type { MyProfileResponse, UpdateMyProfile } from '@chorisma/shared';
import { apiFetch } from './client';

export async function signInWithEmail(
	email: string,
	password: string,
): Promise<void> {
	await apiFetch('/api/auth/sign-in/email', {
		method: 'POST',
		body: JSON.stringify({ email: email.trim(), password }),
	});
}

export async function signOut(): Promise<void> {
	await apiFetch('/api/auth/sign-out', {
		method: 'POST',
		body: JSON.stringify({}),
	});
}

export async function fetchMyProfile(): Promise<MyProfileResponse> {
	return apiFetch<MyProfileResponse>('/api/me');
}

export async function updateMyProfile(
	data: UpdateMyProfile,
): Promise<{ ok: boolean }> {
	return apiFetch<{ ok: boolean }>('/api/me', {
		method: 'PATCH',
		body: JSON.stringify(data),
	});
}
