import { z } from 'zod';
import {
    MemberStatusSchema,
    PaymentIntervalSchema,
    RehearsalStatusSchema,
    TariffSchema,
    UserRoleSchema,
    VoiceGroupSchema,
} from './schemas.js';

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format JJJJ-MM-TT erwartet');
const OptionalIsoDateSchema = z.union([IsoDateSchema, z.literal(''), z.null()]).optional();

// --- Einladungen (Vorstand/Admin) ---
export const CreateInvitationSchema = z.object({
    memberId: z.string().min(1),
    role: UserRoleSchema.default('member'),
    expiresInDays: z.number().int().min(1).max(60).default(14),
});
export type CreateInvitation = z.infer<typeof CreateInvitationSchema>;

// --- Schnupperer & 1-Klick-Vollaufnahme ---
export const CreateTrialSchema = z.object({
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    nameTag: z.string().max(80).optional(),
    voiceGroup: VoiceGroupSchema.nullable().optional(),
    email: z.string().email().or(z.literal('')).optional(),
    phone: z.string().max(50).optional(),
    notes: z.string().max(500).optional(),
});
export type CreateTrial = z.infer<typeof CreateTrialSchema>;

export const UpdateTrialSchema = z.object({
    status: z.enum(['trial', 'trial_form_open', 'trial_declined']).optional(),
    voiceGroup: VoiceGroupSchema.nullable().optional(),
    email: z.string().email().or(z.literal('')).nullable().optional(),
    phone: z.string().max(50).nullable().optional(),
    notes: z.string().max(500).nullable().optional(),
});
export type UpdateTrial = z.infer<typeof UpdateTrialSchema>;

export const PromoteTrialSchema = z.object({
    joinedAt: IsoDateSchema.optional(),
    voiceGroup: VoiceGroupSchema.nullable().optional(),
    tariff: TariffSchema.default('full'),
    paymentInterval: PaymentIntervalSchema.default('yearly'),
    createInvite: z.boolean().default(true),
    inviteRole: UserRoleSchema.default('member'),
    year: z.number().int().min(2020).max(2100).optional(),
});
export type PromoteTrial = z.infer<typeof PromoteTrialSchema>;

// --- Mitglieder-Stammdaten & Statuswechsel (Vorstand) ---
export const CreateMemberSchema = z.object({
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    nameTag: z.string().max(80).optional(),
    status: MemberStatusSchema.default('active'),
    voiceGroup: VoiceGroupSchema.nullable().optional(),
    email: z.string().email().or(z.literal('')).optional(),
    phone: z.string().max(50).optional(),
    address: z.string().max(250).optional(),
    birthday: OptionalIsoDateSchema,
    chocolateWish: z.string().max(150).optional(),
    photoConsent: z.boolean().default(false),
    tariff: TariffSchema.default('full'),
    paymentInterval: PaymentIntervalSchema.default('yearly'),
    joinedAt: OptionalIsoDateSchema,
    scarfIssued: z.boolean().default(false),
    folderIssued: z.boolean().default(false),
    notes: z.string().max(1000).optional(),
});
export type CreateMember = z.infer<typeof CreateMemberSchema>;

export const UpdateMemberBoardSchema = z.object({
    firstName: z.string().min(1).max(80).optional(),
    lastName: z.string().min(1).max(80).optional(),
    nameTag: z.string().max(80).nullable().optional(),
    voiceGroup: VoiceGroupSchema.nullable().optional(),
    email: z.string().email().or(z.literal('')).nullable().optional(),
    phone: z.string().max(50).nullable().optional(),
    address: z.string().max(250).nullable().optional(),
    birthday: OptionalIsoDateSchema,
    chocolateWish: z.string().max(150).nullable().optional(),
    photoConsent: z.boolean().optional(),
    tariff: TariffSchema.optional(),
    paymentInterval: PaymentIntervalSchema.optional(),
    joinedAt: OptionalIsoDateSchema,
    leftAt: OptionalIsoDateSchema,
    scarfIssued: z.boolean().optional(),
    scarfReturnedAt: OptionalIsoDateSchema,
    folderIssued: z.boolean().optional(),
    folderReturnedAt: OptionalIsoDateSchema,
    notes: z.string().max(1000).nullable().optional(),
});
export type UpdateMemberBoard = z.infer<typeof UpdateMemberBoardSchema>;

export const ChangeMemberStatusSchema = z.object({
    toStatus: MemberStatusSchema,
    effectiveDate: IsoDateSchema.optional(),
    reason: z.string().max(300).optional(),
    scarfReturnedAt: OptionalIsoDateSchema,
    folderReturnedAt: OptionalIsoDateSchema,
});
export type ChangeMemberStatus = z.infer<typeof ChangeMemberStatusSchema>;

export const UpdateMemberRoleSchema = z.object({
    role: UserRoleSchema,
});
export type UpdateMemberRole = z.infer<typeof UpdateMemberRoleSchema>;

// --- Proben-Verwaltung (Vorstand) ---
export const UpdateRehearsalBoardSchema = z.object({
    title: z.string().min(1).max(160).optional(),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    location: z.string().max(200).nullable().optional(),
    status: RehearsalStatusSchema.optional(),
    checkinOpensAt: z.number().int().positive().optional(),
    checkinClosesAt: z.number().int().positive().optional(),
    notes: z.string().max(500).nullable().optional(),
});
export type UpdateRehearsalBoard = z.infer<typeof UpdateRehearsalBoardSchema>;

export const ManualCheckinSchema = z.object({
    memberId: z.string().min(1),
    checkedIn: z.boolean().default(true),
});
export type ManualCheckin = z.infer<typeof ManualCheckinSchema>;

// --- Fehlzeiten-Radar ---
export const UpdateOutreachSchema = z.object({
    note: z.string().max(500),
    outreachAt: z.number().int().positive().optional(),
});
export type UpdateOutreach = z.infer<typeof UpdateOutreachSchema>;

// --- Beiträge & Jahreswechsel ---
export const UpsertDuesSettingsSchema = z.object({
    fullAmountCents: z.number().int().min(0).max(500000),
    reducedAmountCents: z.number().int().min(0).max(500000),
    passiveAmountCents: z.number().int().min(0).max(500000),
    notes: z.string().max(300).nullable().optional(),
});
export type UpsertDuesSettings = z.infer<typeof UpsertDuesSettingsSchema>;

export const RecordDuesPaymentSchema = z.object({
    assessmentId: z.string().min(1),
    amountCents: z.number().int().positive().max(500000),
    paidAt: IsoDateSchema,
    method: z.enum(['bank_transfer', 'cash', 'other']).default('bank_transfer'),
    reference: z.string().max(200).optional(),
});
export type RecordDuesPayment = z.infer<typeof RecordDuesPaymentSchema>;

export const DuesRolloverSchema = z.object({
    targetYear: z.number().int().min(2020).max(2100),
    fullAmountCents: z.number().int().min(0).max(500000),
    reducedAmountCents: z.number().int().min(0).max(500000),
    passiveAmountCents: z.number().int().min(0).max(500000),
    notes: z.string().max(300).optional(),
});
export type DuesRollover = z.infer<typeof DuesRolloverSchema>;

// --- Geburtstagsliste ---
export const UpdateBirthdayGiftSchema = z.object({
    year: z.number().int().min(2020).max(2100),
    bought: z.boolean(),
    handedOver: z.boolean(),
    note: z.string().max(300).nullable().optional(),
});
export type UpdateBirthdayGift = z.infer<typeof UpdateBirthdayGiftSchema>;
