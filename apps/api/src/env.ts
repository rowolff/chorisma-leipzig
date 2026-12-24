import type { UserRole } from '@chorisma/shared';

export interface Env {
    DB: D1Database;
    ATTACHMENTS?: R2Bucket;
    APP_ENV: 'local' | 'staging' | 'production' | string;
    APP_URL: string;
    EMAIL_MODE: 'mock' | 'live' | string;
    EMAIL_FROM: string;
    EMAIL_REPLY_TO: string;
    EMAIL_API_KEY?: string;
    ALLOW_SEED: string;
    BETTER_AUTH_SECRET?: string;
    BETTER_AUTH_URL?: string;
    EXTRA_TRUSTED_ORIGINS?: string;
}

export interface AuthContextUser {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    memberId: string | null;
    banned: boolean;
    privacyAcceptedAt: number | null;
    privacyPolicyVersion: string | null;
}

export interface AppVariables {
    user: AuthContextUser | null;
    sessionId: string | null;
}

export interface AppBindings {
    Bindings: Env;
    Variables: AppVariables;
}
