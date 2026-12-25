import {
    integer,
    sqliteTable,
    text,
    uniqueIndex,
    index,
} from 'drizzle-orm/sqlite-core';

// ============================================================================
// 1. Mitglieder & Vereinsverwaltung (Phase 1)
// ============================================================================

export const members = sqliteTable(
    'members',
    {
        id: text('id').primaryKey(), // UUID
        memberNumber: text('member_number').unique(), // z. B. "M-001", null bei Schnupperern
        status: text('status', {
            enum: [
                'trial',
                'trial_form_open',
                'trial_declined',
                'active',
                'passive',
                'paused',
                'left',
            ],
        })
            .notNull()
            .default('trial'),
        firstName: text('first_name').notNull(),
        lastName: text('last_name').notNull(),
        nameTag: text('name_tag'),
        voiceGroup: text('voice_group', {
            enum: [
                'Sopran 1',
                'Sopran 2',
                'Alt 1',
                'Alt 2',
                'Tenor 1',
                'Tenor 2',
                'Bass 1',
                'Bass 2',
                'Chorleitung',
                'Passiv / Keine',
            ],
        }),
        email: text('email').unique(),
        phone: text('phone'),
        address: text('address'),
        birthday: text('birthday'), // YYYY-MM-DD
        chocolateWish: text('chocolate_wish'),
        photoConsent: integer('photo_consent', { mode: 'boolean' })
            .notNull()
            .default(false),
        tariff: text('tariff', { enum: ['full', 'reduced', 'exempt'] })
            .notNull()
            .default('full'),
        paymentInterval: text('payment_interval', {
            enum: ['yearly', 'half_yearly', 'quarterly', 'monthly', 'none'],
        })
            .notNull()
            .default('yearly'),
        joinedAt: text('joined_at'), // YYYY-MM-DD
        leftAt: text('left_at'), // YYYY-MM-DD
        scarfIssued: integer('scarf_issued', { mode: 'boolean' })
            .notNull()
            .default(false),
        scarfReturnedAt: text('scarf_returned_at'), // YYYY-MM-DD
        folderIssued: integer('folder_issued', { mode: 'boolean' })
            .notNull()
            .default(false),
        folderReturnedAt: text('folder_returned_at'), // YYYY-MM-DD
        lastOutreachAt: integer('last_outreach_at', { mode: 'timestamp_ms' }),
        lastOutreachNote: text('last_outreach_note'),
        avatarR2Key: text('avatar_r2_key'),
        avatarContentType: text('avatar_content_type'),
        avatarUpdatedAt: integer('avatar_updated_at', { mode: 'timestamp_ms' }),
        notes: text('notes'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        index('members_status_idx').on(table.status),
        index('members_voice_group_idx').on(table.voiceGroup),
    ],
);

// ============================================================================
// 2. Better Auth Tabellen (Drizzle SQLite Adapter + Rollen/Member-Kopplung)
// ============================================================================

export const user = sqliteTable('user', {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('email_verified', { mode: 'boolean' })
        .notNull()
        .default(false),
    image: text('image'),
    role: text('role', { enum: ['member', 'board', 'admin'] })
        .notNull()
        .default('member'),
    memberId: text('member_id')
        .unique()
        .references(() => members.id, { onDelete: 'set null' }),
    banned: integer('banned', { mode: 'boolean' }).notNull().default(false),
    banReason: text('ban_reason'),
    privacyAcceptedAt: integer('privacy_accepted_at', { mode: 'timestamp_ms' }),
    privacyPolicyVersion: text('privacy_policy_version'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const session = sqliteTable(
    'session',
    {
        id: text('id').primaryKey(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
        token: text('token').notNull().unique(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
        ipAddress: text('ip_address'),
        userAgent: text('user_agent'),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
    },
    (table) => [index('session_user_id_idx').on(table.userId)],
);

export const account = sqliteTable(
    'account',
    {
        id: text('id').primaryKey(),
        accountId: text('account_id').notNull(),
        providerId: text('provider_id').notNull(),
        userId: text('user_id')
            .notNull()
            .references(() => user.id, { onDelete: 'cascade' }),
        accessToken: text('access_token'),
        refreshToken: text('refresh_token'),
        idToken: text('id_token'),
        accessTokenExpiresAt: integer('access_token_expires_at', {
            mode: 'timestamp_ms',
        }),
        refreshTokenExpiresAt: integer('refresh_token_expires_at', {
            mode: 'timestamp_ms',
        }),
        scope: text('scope'),
        password: text('password'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [index('account_user_id_idx').on(table.userId)],
);

export const verification = sqliteTable(
    'verification',
    {
        id: text('id').primaryKey(),
        identifier: text('identifier').notNull(),
        value: text('value').notNull(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
    },
    (table) => [index('verification_identifier_idx').on(table.identifier)],
);

// ============================================================================
// 3. Invite-Only Einladungen (Einmal-Token gebunden an member_id + role)
// ============================================================================

export const invitations = sqliteTable(
    'invitations',
    {
        id: text('id').primaryKey(),
        tokenHash: text('token_hash').notNull().unique(),
        email: text('email').notNull(),
        memberId: text('member_id')
            .notNull()
            .references(() => members.id, { onDelete: 'cascade' }),
        role: text('role', { enum: ['member', 'board', 'admin'] })
            .notNull()
            .default('member'),
        invitedByUserId: text('invited_by_user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
        acceptedAt: integer('accepted_at', { mode: 'timestamp_ms' }),
        revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        index('invitations_member_id_idx').on(table.memberId),
        index('invitations_email_idx').on(table.email),
    ],
);

// ============================================================================
// 4. Status-Historie
// ============================================================================

export const memberStatusHistory = sqliteTable(
    'member_status_history',
    {
        id: text('id').primaryKey(),
        memberId: text('member_id')
            .notNull()
            .references(() => members.id, { onDelete: 'cascade' }),
        fromStatus: text('from_status'),
        toStatus: text('to_status').notNull(),
        effectiveDate: text('effective_date').notNull(), // YYYY-MM-DD
        reason: text('reason'),
        changedByUserId: text('changed_by_user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [index('member_status_history_member_idx').on(table.memberId)],
);

// ============================================================================
// 5. Proben-Tracking & QR-Check-in (Donnerstagsproben)
// ============================================================================

export const rehearsals = sqliteTable(
    'rehearsals',
    {
        id: text('id').primaryKey(),
        rehearsalDate: text('rehearsal_date').notNull().unique(), // YYYY-MM-DD
        startTime: text('start_time').notNull().default('19:00'),
        endTime: text('end_time').notNull().default('21:00'),
        title: text('title').notNull().default('Donnerstagsprobe'),
        location: text('location'),
        status: text('status', { enum: ['scheduled', 'cancelled', 'completed'] })
            .notNull()
            .default('scheduled'),
        qrToken: text('qr_token').notNull().unique(),
        checkinOpensAt: integer('checkin_opens_at', {
            mode: 'timestamp_ms',
        }).notNull(),
        checkinClosesAt: integer('checkin_closes_at', {
            mode: 'timestamp_ms',
        }).notNull(),
        notes: text('notes'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [index('rehearsals_date_idx').on(table.rehearsalDate)],
);

export const rehearsalAttendance = sqliteTable(
    'rehearsal_attendance',
    {
        id: text('id').primaryKey(),
        rehearsalId: text('rehearsal_id')
            .notNull()
            .references(() => rehearsals.id, { onDelete: 'cascade' }),
        memberId: text('member_id')
            .notNull()
            .references(() => members.id, { onDelete: 'cascade' }),
        rsvpStatus: text('rsvp_status', {
            enum: ['none', 'attending', 'excused'],
        })
            .notNull()
            .default('none'),
        rsvpNote: text('rsvp_note'),
        rsvpUpdatedAt: integer('rsvp_updated_at', { mode: 'timestamp_ms' }),
        checkedInAt: integer('checked_in_at', { mode: 'timestamp_ms' }),
        checkinMethod: text('checkin_method', { enum: ['qr', 'manual'] }),
        checkedInByUserId: text('checked_in_by_user_id').references(
            () => user.id,
            { onDelete: 'set null' },
        ),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        uniqueIndex('rehearsal_attendance_unique_idx').on(
            table.rehearsalId,
            table.memberId,
        ),
        index('rehearsal_attendance_member_idx').on(table.memberId),
    ],
);

// ============================================================================
// 6. Beiträge (immer in Cent!) & Geburtstagsliste
// ============================================================================

export const duesSettings = sqliteTable('dues_settings', {
    year: integer('year').primaryKey(),
    fullAmountCents: integer('full_amount_cents').notNull(), // z. B. 20000 = 200,00 €
    reducedAmountCents: integer('reduced_amount_cents').notNull(), // z. B. 13000 = 130,00 €
    passiveAmountCents: integer('passive_amount_cents').notNull(), // z. B. 6000 = 60,00 €
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const duesAssessments = sqliteTable(
    'dues_assessments',
    {
        id: text('id').primaryKey(),
        memberId: text('member_id')
            .notNull()
            .references(() => members.id, { onDelete: 'cascade' }),
        year: integer('year')
            .notNull()
            .references(() => duesSettings.year, { onDelete: 'restrict' }),
        tariff: text('tariff', { enum: ['full', 'reduced', 'exempt'] }).notNull(),
        amountDueCents: integer('amount_due_cents').notNull(),
        notes: text('notes'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        uniqueIndex('dues_assessments_member_year_idx').on(
            table.memberId,
            table.year,
        ),
    ],
);

export const duesPayments = sqliteTable(
    'dues_payments',
    {
        id: text('id').primaryKey(),
        assessmentId: text('assessment_id')
            .notNull()
            .references(() => duesAssessments.id, { onDelete: 'cascade' }),
        memberId: text('member_id')
            .notNull()
            .references(() => members.id, { onDelete: 'cascade' }),
        year: integer('year').notNull(),
        amountCents: integer('amount_cents').notNull(),
        paidAt: text('paid_at').notNull(), // YYYY-MM-DD
        method: text('method', { enum: ['bank_transfer', 'cash', 'other'] })
            .notNull()
            .default('bank_transfer'),
        reference: text('reference'),
        recordedByUserId: text('recorded_by_user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        index('dues_payments_assessment_idx').on(table.assessmentId),
        index('dues_payments_member_year_idx').on(table.memberId, table.year),
    ],
);

export const birthdayGifts = sqliteTable(
    'birthday_gifts',
    {
        id: text('id').primaryKey(),
        memberId: text('member_id')
            .notNull()
            .references(() => members.id, { onDelete: 'cascade' }),
        year: integer('year').notNull(),
        bought: integer('bought', { mode: 'boolean' }).notNull().default(false),
        boughtAt: text('bought_at'), // YYYY-MM-DD
        handedOver: integer('handed_over', { mode: 'boolean' })
            .notNull()
            .default(false),
        handedOverAt: text('handed_over_at'), // YYYY-MM-DD
        note: text('note'),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        uniqueIndex('birthday_gifts_member_year_idx').on(
            table.memberId,
            table.year,
        ),
    ],
);

// ============================================================================
// 7. Anonymisierte App-Fehlertelemetrie (ohne PII, max. 30 Tage Aufbewahrung)
// ============================================================================

export const appErrorLogs = sqliteTable(
    'app_error_logs',
    {
        id: text('id').primaryKey(),
        source: text('source', {
            enum: [
                'window_error',
                'unhandled_rejection',
                'svelte_error',
                'api_error',
                'server_error',
            ],
        }).notNull(),
        severity: text('severity', { enum: ['error', 'warn'] })
            .notNull()
            .default('error'),
        message: text('message').notNull(),
        stack: text('stack'),
        route: text('route').notNull(),
        statusCode: integer('status_code'),
        browserFamily: text('browser_family'),
        osFamily: text('os_family'),
        appVersion: text('app_version'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [index('app_error_logs_created_at_idx').on(table.createdAt)],
);

// ============================================================================
// 8. DSGVO-konformes Rate-Limiting (ausschließlich gehashte Keys, keine Klartext-IPs)
// ============================================================================

export const rateLimitBuckets = sqliteTable(
    'rate_limit_buckets',
    {
        key: text('key').primaryKey(), // SHA-256(bucket:ip:secret)
        count: integer('count').notNull().default(1),
        windowResetAt: integer('window_reset_at', {
            mode: 'timestamp_ms',
        }).notNull(),
    },
    (table) => [
        index('rate_limit_buckets_reset_idx').on(table.windowResetAt),
    ],
);

// ============================================================================
// 9. Newsfeed & PDF-Anhänge (Phase 2 – R2 EU-Storage, Auth-geschützt)
// ============================================================================

export const newsPosts = sqliteTable(
    'news_posts',
    {
        id: text('id').primaryKey(),
        title: text('title').notNull(),
        contentMarkdown: text('content_markdown').notNull(),
        category: text('category', {
            enum: ['general', 'rehearsal', 'concert', 'event'],
        })
            .notNull()
            .default('general'),
        pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
        authorUserId: text('author_user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        authorName: text('author_name').notNull(),
        emailTargetAudience: text('email_target_audience', {
            enum: ['active', 'active_and_passive', 'all_with_trials'],
        }),
        emailSentAt: integer('email_sent_at', { mode: 'timestamp_ms' }),
        emailRecipientCount: integer('email_recipient_count'),
        publishedAt: integer('published_at', { mode: 'timestamp_ms' }).notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        index('news_posts_published_at_idx').on(
            table.pinned,
            table.publishedAt,
        ),
    ],
);

export const newsAttachments = sqliteTable(
    'news_attachments',
    {
        id: text('id').primaryKey(),
        postId: text('post_id').references(() => newsPosts.id, {
            onDelete: 'cascade',
        }),
        r2Key: text('r2_key').notNull().unique(),
        fileName: text('file_name').notNull(),
        contentType: text('content_type')
            .notNull()
            .default('application/pdf'),
        sizeBytes: integer('size_bytes').notNull(),
        uploadedByUserId: text('uploaded_by_user_id').references(
            () => user.id,
            { onDelete: 'set null' },
        ),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [index('news_attachments_post_idx').on(table.postId)],
);

export const newsComments = sqliteTable(
    'news_comments',
    {
        id: text('id').primaryKey(),
        postId: text('post_id')
            .notNull()
            .references(() => newsPosts.id, { onDelete: 'cascade' }),
        authorUserId: text('author_user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        authorName: text('author_name').notNull(),
        body: text('body').notNull(),
        editedAt: integer('edited_at', { mode: 'timestamp_ms' }),
        hiddenAt: integer('hidden_at', { mode: 'timestamp_ms' }),
        hiddenByUserId: text('hidden_by_user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        hiddenReason: text('hidden_reason'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        index('news_comments_post_created_idx').on(
            table.postId,
            table.createdAt,
        ),
    ],
);

// ============================================================================
// 10. Append-Only Security Audit Log (Phase 2 / SOC 2 P1)
// ============================================================================

export const auditLogs = sqliteTable(
    'audit_logs',
    {
        id: text('id').primaryKey(),
        actorUserId: text('actor_user_id').references(() => user.id, {
            onDelete: 'set null',
        }),
        actorEmail: text('actor_email'),
        actorRole: text('actor_role'),
        action: text('action').notNull(),
        targetType: text('target_type').notNull(),
        targetId: text('target_id'),
        summary: text('summary').notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [
        index('audit_logs_created_at_idx').on(table.createdAt),
        index('audit_logs_action_idx').on(table.action),
    ],
);

export const schema = {
    members,
    user,
    session,
    account,
    verification,
    invitations,
    memberStatusHistory,
    rehearsals,
    rehearsalAttendance,
    duesSettings,
    duesAssessments,
    duesPayments,
    birthdayGifts,
    appErrorLogs,
    rateLimitBuckets,
    newsPosts,
    newsAttachments,
    newsComments,
    auditLogs,
};

export type Schema = typeof schema;
