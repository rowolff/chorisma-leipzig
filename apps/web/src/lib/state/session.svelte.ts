import type { MyProfileResponse } from '@chorisma/shared';
import { ApiError } from '$lib/api/client';
import { fetchMyProfile, signOut } from '$lib/api/auth';

class SessionStore {
	profile = $state<MyProfileResponse | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);

	get user() {
		return this.profile?.user ?? null;
	}

	get isAuthenticated() {
		return this.profile !== null;
	}

	async refresh(): Promise<MyProfileResponse | null> {
		this.loading = true;
		this.error = null;
		try {
			const data = await fetchMyProfile();
			this.profile = data;
			return data;
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) {
				this.profile = null;
				return null;
			}
			this.error =
				err instanceof Error
					? err.message
					: 'Verbindung zur API fehlgeschlagen.';
			this.profile = null;
			return null;
		} finally {
			this.loading = false;
		}
	}

	async logout(): Promise<void> {
		try {
			await signOut();
		} finally {
			this.profile = null;
		}
	}
}

export const sessionStore = new SessionStore();
