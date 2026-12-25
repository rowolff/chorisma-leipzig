import { z } from 'zod';

// --- Rollen & Berechtigungen ---
export const UserRoleSchema = z.enum(['member', 'board', 'admin']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const MemberStatusSchema = z.enum([
    'trial',           // Schnupperphase (1.–4. Probe)
    'trial_form_open', // Aufnahmeformular ausgehändigt
    'trial_declined',  // Kein Beitritt
    'active',          // Aktives Mitglied
    'passive',         // Passiv (beitragspflichtig)
    'paused',          // Inaktiv / Pausiert
    'left',            // Ausgetreten (Archiv)
]);
export type MemberStatus = z.infer<typeof MemberStatusSchema>;

export const VoiceGroupSchema = z.enum([
    'Sopran 1', 'Sopran 2',
    'Alt 1', 'Alt 2',
    'Tenor 1', 'Tenor 2',
    'Bass 1', 'Bass 2',
    'Chorleitung',
    'Passiv / Keine',
]);
export type VoiceGroup = z.infer<typeof VoiceGroupSchema>;

export const VOICE_GROUPS = VoiceGroupSchema.options;
export const SINGING_VOICE_GROUPS = [
    'Sopran 1',
    'Sopran 2',
    'Alt 1',
    'Alt 2',
    'Tenor 1',
    'Tenor 2',
    'Bass 1',
    'Bass 2',
] as const;

export const TariffSchema = z.enum(['full', 'reduced', 'exempt']);
export type Tariff = z.infer<typeof TariffSchema>;

export const PaymentIntervalSchema = z.enum([
    'yearly', 'half_yearly', 'quarterly', 'monthly', 'none',
]);
export type PaymentInterval = z.infer<typeof PaymentIntervalSchema>;

// --- Datenschutz-Projektion: Chorliste für normale Mitglieder ---
// Bewusst OHNE Adresse, Telefonnummer, E-Mail, Geburtstag oder Beitrag!
export const DirectoryMemberSchema = z.object({
    id: z.string().uuid(),
    firstName: z.string(),
    lastName: z.string(),
    nameTag: z.string().nullable(),
    voiceGroup: VoiceGroupSchema.nullable(),
    avatarUrl: z.string().nullable(),
});
export type DirectoryMember = z.infer<typeof DirectoryMemberSchema>;

// --- Self-Service: Was Mitglieder selbst an ihrem Profil ändern dürfen ---
export const UpdateMyProfileSchema = z.object({
    address: z.string().max(250).optional(),
    phone: z.string().max(50).optional(),
    chocolateWish: z.string().max(150).optional(),
    nameTag: z.string().max(80).optional(),
    photoConsent: z.boolean().optional(),
});
export type UpdateMyProfile = z.infer<typeof UpdateMyProfileSchema>;

// --- Proben, Abmeldung & QR-Check-in ---
export const RehearsalStatusSchema = z.enum(['scheduled', 'cancelled', 'completed']);
export type RehearsalStatus = z.infer<typeof RehearsalStatusSchema>;

export const RsvpStatusSchema = z.enum(['none', 'attending', 'excused']);
export type RsvpStatus = z.infer<typeof RsvpStatusSchema>;

export const SubmitRsvpSchema = z.object({
    status: z.enum(['attending', 'excused']),
    note: z.string().max(300).optional(),
});
export type SubmitRsvp = z.infer<typeof SubmitRsvpSchema>;

export const QrCheckinSchema = z.object({
    token: z.string().min(16).max(128),
});
export type QrCheckin = z.infer<typeof QrCheckinSchema>;

export const GenerateRehearsalsSchema = z.object({
    fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).default('19:00'),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).default('21:00'),
    location: z.string().max(200).optional(),
});
export type GenerateRehearsals = z.infer<typeof GenerateRehearsalsSchema>;

// --- Invite-Only Auth ---
export const AcceptInvitationSchema = z.object({
    token: z.string().min(16).max(128),
    password: z.string().min(10).max(128),
    privacyPolicyVersion: z.string().min(1).max(32).optional(),
});
export type AcceptInvitation = z.infer<typeof AcceptInvitationSchema>;

// --- Phase 2: Newsfeed & PDF-Anhänge ---
export const NewsCategorySchema = z.enum([
    'general',
    'rehearsal',
    'concert',
    'event',
]);
export type NewsCategory = z.infer<typeof NewsCategorySchema>;

export const NewsTargetAudienceSchema = z.enum([
    'active',
    'active_and_passive',
    'all_with_trials',
]);
export type NewsTargetAudience = z.infer<typeof NewsTargetAudienceSchema>;

export const CreateNewsPostSchema = z.object({
    title: z.string().min(3).max(160),
    bodyMarkdown: z.string().min(1).max(20000),
    category: NewsCategorySchema.default('general'),
    pinned: z.boolean().default(false),
    sendEmail: z.boolean().default(true),
    targetAudience: NewsTargetAudienceSchema.default('active'),
    attachmentIds: z.array(z.string().uuid()).max(5).default([]),
});
export type CreateNewsPost = z.infer<typeof CreateNewsPostSchema>;

export const UpdateNewsPostSchema = z.object({
    title: z.string().min(3).max(160).optional(),
    bodyMarkdown: z.string().min(1).max(20000).optional(),
    category: NewsCategorySchema.optional(),
    pinned: z.boolean().optional(),
    attachmentIds: z.array(z.string().uuid()).max(5).optional(),
});
export type UpdateNewsPost = z.infer<typeof UpdateNewsPostSchema>;

export const CreateNewsCommentSchema = z.object({
    body: z.string().trim().min(1, 'Kommentar darf nicht leer sein.').max(2000),
});
export type CreateNewsComment = z.infer<typeof CreateNewsCommentSchema>;

export const UpdateNewsCommentSchema = z.object({
    body: z.string().trim().min(1, 'Kommentar darf nicht leer sein.').max(2000),
});
export type UpdateNewsComment = z.infer<typeof UpdateNewsCommentSchema>;

export const ModerateNewsCommentSchema = z.object({
    hidden: z.boolean(),
    reason: z.string().trim().max(240).optional(),
});
export type ModerateNewsComment = z.infer<typeof ModerateNewsCommentSchema>;

export const ChangeMyPasswordSchema = z.object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(10).max(128),
    revokeOtherSessions: z.boolean().default(false),
});
export type ChangeMyPassword = z.infer<typeof ChangeMyPasswordSchema>;

// --- API Response-Typen (Phase 1 Fundament) ---
export const SessionUserSchema = z.object({
    id: z.string(),
    email: z.string().email(),
    name: z.string(),
    role: UserRoleSchema,
    memberId: z.string().nullable(),
    privacyAcceptedAt: z.number().nullable().optional(),
    privacyPolicyVersion: z.string().nullable().optional(),
});
export type SessionUser = z.infer<typeof SessionUserSchema>;

export const MyProfileResponseSchema = z.object({
    user: SessionUserSchema,
    member: z
        .object({
            id: z.string(),
            memberNumber: z.string().nullable(),
            status: MemberStatusSchema,
            firstName: z.string(),
            lastName: z.string(),
            nameTag: z.string().nullable(),
            voiceGroup: VoiceGroupSchema.nullable(),
            email: z.string().nullable(),
            phone: z.string().nullable(),
            address: z.string().nullable(),
            birthday: z.string().nullable(),
            chocolateWish: z.string().nullable(),
            photoConsent: z.boolean(),
            tariff: TariffSchema,
            paymentInterval: PaymentIntervalSchema,
            joinedAt: z.string().nullable(),
            avatarUrl: z.string().nullable(),
        })
        .nullable(),
    dues: z
        .object({
            year: z.number().int(),
            tariff: TariffSchema,
            amountDueCents: z.number().int(),
            amountPaidCents: z.number().int(),
            balanceCents: z.number().int(),
        })
        .nullable(),
});
export type MyProfileResponse = z.infer<typeof MyProfileResponseSchema>;

export const UpcomingRehearsalSchema = z.object({
    id: z.string(),
    rehearsalDate: z.string(),
    startTime: z.string(),
    endTime: z.string(),
    title: z.string(),
    location: z.string().nullable(),
    status: RehearsalStatusSchema,
    myRsvpStatus: RsvpStatusSchema,
    myRsvpNote: z.string().nullable(),
    checkedInAt: z.number().nullable(),
});
export type UpcomingRehearsal = z.infer<typeof UpcomingRehearsalSchema>;