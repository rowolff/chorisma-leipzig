import type { MyProfileResponse } from '@chorisma/shared';
import { ApiError } from '#lib/api/client.ts';
import { fetchMyProfile, signOut } from '#lib/api/auth.ts';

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

	async refresh(options?: { silent?: boolean }): Promise<MyProfileResponse | null> {
		const silent = options?.silent ?? false;
		if (!silent) {
			this.loading = true;
		}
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
			if (!silent) {
				this.profile = null;
			}
			return null;
		} finally {
			if (!silent) {
				this.loading = false;
			}
		}
	}

	setMemberAvatarUrl(avatarUrl: string | null): void {
		if (!this.profile?.member) return;
		this.profile = {
			...this.profile,
			member: {
				...this.profile.member,
				avatarUrl,
			},
		};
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
