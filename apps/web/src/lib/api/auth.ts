import type { MyProfileResponse, UpdateMyProfile, UserRole } from '@chorisma/shared';
import { apiFetch } from './client';

export interface VerifiedInvitation {
	valid: boolean;
	email: string;
	role: UserRole;
	firstName: string;
	lastName: string;
	expiresAt: number;
}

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

export async function requestPasswordReset(
	email: string,
	redirectTo: string,
): Promise<void> {
	await apiFetch('/api/auth/request-password-reset', {
		method: 'POST',
		body: JSON.stringify({ email: email.trim(), redirectTo }),
	});
}

export async function resetPassword(
	token: string,
	newPassword: string,
): Promise<void> {
	await apiFetch('/api/auth/reset-password', {
		method: 'POST',
		body: JSON.stringify({ token, newPassword }),
	});
}

export async function verifyInvitation(
	token: string,
): Promise<VerifiedInvitation> {
	const query = new URLSearchParams({ token });
	return apiFetch<VerifiedInvitation>(`/api/invitations/verify?${query}`);
}

export async function acceptInvitation(
	token: string,
	password: string,
	privacyPolicyVersion?: string,
): Promise<{ ok: boolean; email: string }> {
	return apiFetch<{ ok: boolean; email: string }>('/api/invitations/accept', {
		method: 'POST',
		body: JSON.stringify({ token, password, privacyPolicyVersion }),
	});
}

export async function acceptPrivacyPolicy(version: string): Promise<{
	ok: boolean;
	privacyAcceptedAt: number;
	privacyPolicyVersion: string;
}> {
	return apiFetch('/api/me/privacy-accept', {
		method: 'POST',
		body: JSON.stringify({ version }),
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

export async function changeMyPassword(payload: {
	currentPassword: string;
	newPassword: string;
	revokeOtherSessions?: boolean;
}): Promise<{ ok: boolean }> {
	return apiFetch<{ ok: boolean }>('/api/me/change-password', {
		method: 'POST',
		body: JSON.stringify({
			currentPassword: payload.currentPassword,
			newPassword: payload.newPassword,
			revokeOtherSessions: Boolean(payload.revokeOtherSessions),
		}),
	});
}

export async function uploadMyAvatar(file: File): Promise<{
	ok: boolean;
	avatarUrl: string;
	avatarUpdatedAt: number;
	contentType: string;
	sizeBytes: number;
}> {
	const formData = new FormData();
	formData.append('file', file);
	return apiFetch('/api/me/avatar', {
		method: 'POST',
		body: formData,
	});
}

export async function deleteMyAvatar(): Promise<{ ok: boolean }> {
	return apiFetch<{ ok: boolean }>('/api/me/avatar', {
		method: 'DELETE',
	});
}
