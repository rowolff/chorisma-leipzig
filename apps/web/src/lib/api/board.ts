import type {
	ChangeMemberStatus,
	CreateInvitation,
	CreateMember,
	CreateTrial,
	DuesRollover,
	GenerateRehearsals,
	MemberStatus,
	PaymentInterval,
	PromoteTrial,
	RecordDuesPayment,
	RehearsalStatus,
	Tariff,
	UpdateBirthdayGift,
	UpdateMemberBoard,
	UpdateRehearsalBoard,
	UpdateTrial,
	UpsertDuesSettings,
	UserRole,
	VoiceGroup,
} from '@chorisma/shared';
import { apiFetch } from './client';

export interface BoardSummary {
	members: {
		total: number;
		active: number;
		passive: number;
		trials: number;
	};
	scheduledRehearsals: number;
}

export interface BoardRehearsalListItem {
	id: string;
	rehearsalDate: string;
	startTime: string;
	endTime: string;
	title: string;
	location: string | null;
	status: RehearsalStatus;
	qrToken: string;
	checkinUrl: string;
	checkinOpensAt: number;
	checkinClosesAt: number;
	notes: string | null;
	stats: {
		present: number;
		excused: number;
		attendingRsvp: number;
	};
}

export interface BoardRehearsalDetail {
	rehearsal: Omit<BoardRehearsalListItem, 'stats'>;
	present: Array<{
		memberId: string;
		memberNumber: string | null;
		firstName: string;
		lastName: string;
		nameTag: string | null;
		voiceGroup: string | null;
		checkedInAt: number;
		checkinMethod: string | null;
		rsvpStatus: string;
	}>;
	excused: Array<{
		memberId: string;
		memberNumber: string | null;
		firstName: string;
		lastName: string;
		nameTag: string | null;
		voiceGroup: string | null;
		rsvpNote: string | null;
		rsvpUpdatedAt: number | null;
	}>;
	unexcused: Array<{
		memberId: string;
		memberNumber: string | null;
		firstName: string;
		lastName: string;
		nameTag: string | null;
		voiceGroup: string | null;
		rsvpStatus: string;
	}>;
	trials: Array<{
		memberId: string;
		status: string;
		firstName: string;
		lastName: string;
		voiceGroup: string | null;
		checkedInAt: number | null;
		checkinMethod: string | null;
		totalAttendedCount: number;
	}>;
}

export interface AbsenceRadarResponse {
	evaluatedRehearsalsCount: number;
	latestRehearsalDate: string | null;
	entries: Array<{
		memberId: string;
		memberNumber: string | null;
		firstName: string;
		lastName: string;
		voiceGroup: string | null;
		email: string | null;
		phone: string | null;
		consecutiveMissed: number;
		consecutiveUnexcused: number;
		lastAttendedDate: string | null;
		lastOutreachAt: number | null;
		lastOutreachNote: string | null;
	}>;
}

export interface BoardTrialItem {
	id: string;
	status: 'trial' | 'trial_form_open' | 'trial_declined';
	firstName: string;
	lastName: string;
	nameTag: string | null;
	voiceGroup: VoiceGroup | null;
	email: string | null;
	phone: string | null;
	notes: string | null;
	attendedCount: number;
	attendedDates: string[];
	createdAt: number;
}

export interface BoardMemberItem {
	id: string;
	memberNumber: string | null;
	status: MemberStatus;
	firstName: string;
	lastName: string;
	nameTag: string | null;
	voiceGroup: VoiceGroup | null;
	email: string | null;
	phone: string | null;
	address: string | null;
	birthday: string | null;
	chocolateWish: string | null;
	photoConsent: boolean;
	tariff: Tariff;
	paymentInterval: PaymentInterval;
	joinedAt: string | null;
	leftAt: string | null;
	scarfIssued: boolean;
	scarfReturnedAt: string | null;
	folderIssued: boolean;
	folderReturnedAt: string | null;
	lastOutreachAt: number | null;
	lastOutreachNote: string | null;
	notes: string | null;
	hasAccount: boolean;
	accountRole: UserRole | null;
	accountBanned: boolean;
}

export interface BoardMemberDetail {
	member: Omit<BoardMemberItem, 'hasAccount' | 'accountRole' | 'accountBanned'>;
	account: {
		id: string;
		email: string;
		role: UserRole;
		banned: boolean;
		banReason: string | null;
	} | null;
	statusHistory: Array<{
		id: string;
		fromStatus: string | null;
		toStatus: string;
		effectiveDate: string;
		reason: string | null;
		createdAt: number;
	}>;
	invitations: Array<{
		id: string;
		email: string;
		role: UserRole;
		expiresAt: number;
		acceptedAt: number | null;
		revokedAt: number | null;
		createdAt: number;
	}>;
}

export interface BoardDuesResponse {
	year: number;
	availableYears: number[];
	settings: {
		year: number;
		fullAmountCents: number;
		reducedAmountCents: number;
		passiveAmountCents: number;
		notes: string | null;
	} | null;
	totals: {
		totalDueCents: number;
		totalPaidCents: number;
		totalOpenCents: number;
	};
	items: Array<{
		assessmentId: string;
		memberId: string;
		memberNumber: string | null;
		firstName: string;
		lastName: string;
		memberStatus: MemberStatus;
		voiceGroup: VoiceGroup | null;
		paymentInterval: PaymentInterval;
		year: number;
		tariff: Tariff;
		amountDueCents: number;
		amountPaidCents: number;
		balanceCents: number;
		payments: Array<{
			id: string;
			amountCents: number;
			paidAt: string;
			method: string;
			reference: string | null;
		}>;
	}>;
}

export interface BoardBirthdaysResponse {
	year: number;
	entries: Array<{
		memberId: string;
		memberNumber: string | null;
		firstName: string;
		lastName: string;
		voiceGroup: VoiceGroup | null;
		status: MemberStatus;
		birthday: string;
		monthDay: string;
		daysUntilNext: number;
		chocolateWish: string | null;
		bought: boolean;
		boughtAt: string | null;
		handedOver: boolean;
		handedOverAt: string | null;
		note: string | null;
	}>;
}

// --- Summary ---
export async function fetchBoardSummary(): Promise<BoardSummary> {
	return apiFetch<BoardSummary>('/api/board/summary');
}

// --- Proben & Check-in ---
export async function fetchBoardRehearsals(): Promise<BoardRehearsalListItem[]> {
	const res = await apiFetch<{ rehearsals: BoardRehearsalListItem[] }>(
		'/api/board/rehearsals',
	);
	return res.rehearsals;
}

export async function generateRehearsals(payload: GenerateRehearsals): Promise<{
	ok: boolean;
	createdCount: number;
	skippedCount: number;
	createdDates: string[];
}> {
	return apiFetch('/api/board/rehearsals/generate', {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

export async function fetchBoardRehearsalDetail(
	id: string,
): Promise<BoardRehearsalDetail> {
	return apiFetch<BoardRehearsalDetail>(`/api/board/rehearsals/${id}`);
}

export async function updateBoardRehearsal(
	id: string,
	payload: UpdateRehearsalBoard,
): Promise<{ ok: boolean }> {
	return apiFetch(`/api/board/rehearsals/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload),
	});
}

export async function setManualCheckin(
	rehearsalId: string,
	memberId: string,
	checkedIn: boolean,
): Promise<{ ok: boolean; checkedIn: boolean }> {
	return apiFetch(`/api/board/rehearsals/${rehearsalId}/manual-checkin`, {
		method: 'POST',
		body: JSON.stringify({ memberId, checkedIn }),
	});
}

// --- Fehlzeiten-Radar ---
export async function fetchAbsenceRadar(
	minStreak = 1,
): Promise<AbsenceRadarResponse> {
	return apiFetch<AbsenceRadarResponse>(
		`/api/board/absences?minStreak=${minStreak}`,
	);
}

export async function saveOutreachNote(
	memberId: string,
	note: string,
): Promise<{ ok: boolean; lastOutreachAt: number; lastOutreachNote: string | null }> {
	return apiFetch(`/api/board/absences/${memberId}/outreach`, {
		method: 'PATCH',
		body: JSON.stringify({ note }),
	});
}

// --- Schnupperer ---
export async function fetchBoardTrials(): Promise<BoardTrialItem[]> {
	const res = await apiFetch<{ trials: BoardTrialItem[] }>('/api/board/trials');
	return res.trials;
}

export async function createBoardTrial(
	payload: CreateTrial,
): Promise<{ ok: boolean; id: string }> {
	return apiFetch('/api/board/trials', {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

export async function updateBoardTrial(
	id: string,
	payload: UpdateTrial,
): Promise<{ ok: boolean }> {
	return apiFetch(`/api/board/trials/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload),
	});
}

export async function promoteBoardTrial(
	id: string,
	payload: PromoteTrial,
): Promise<{
	ok: boolean;
	memberId: string;
	memberNumber: string;
	year: number;
	amountDueCents: number;
	invitation: { id: string; inviteUrl: string; expiresAt: number } | null;
}> {
	return apiFetch(`/api/board/trials/${id}/promote`, {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

// --- Mitglieder & Status ---
export async function fetchBoardMembers(params?: {
	status?: string;
	voiceGroup?: string;
	q?: string;
}): Promise<BoardMemberItem[]> {
	const query = new URLSearchParams();
	if (params?.status) query.set('status', params.status);
	if (params?.voiceGroup) query.set('voiceGroup', params.voiceGroup);
	if (params?.q?.trim()) query.set('q', params.q.trim());
	const suffix = query.toString() ? `?${query}` : '';
	const res = await apiFetch<{ members: BoardMemberItem[] }>(
		`/api/board/members${suffix}`,
	);
	return res.members;
}

export async function createBoardMember(
	payload: CreateMember,
): Promise<{ ok: boolean; id: string; memberNumber: string | null }> {
	return apiFetch('/api/board/members', {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

export async function fetchBoardMemberDetail(
	id: string,
): Promise<BoardMemberDetail> {
	return apiFetch<BoardMemberDetail>(`/api/board/members/${id}`);
}

export async function updateBoardMember(
	id: string,
	payload: UpdateMemberBoard,
): Promise<{ ok: boolean }> {
	return apiFetch(`/api/board/members/${id}`, {
		method: 'PATCH',
		body: JSON.stringify(payload),
	});
}

export async function changeBoardMemberStatus(
	id: string,
	payload: ChangeMemberStatus,
): Promise<{ ok: boolean; status: MemberStatus; effectiveDate: string }> {
	return apiFetch(`/api/board/members/${id}/status`, {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

export async function updateBoardMemberRole(
	memberId: string,
	role: UserRole,
): Promise<{ ok: boolean; role: UserRole }> {
	return apiFetch(`/api/board/members/${memberId}/role`, {
		method: 'PATCH',
		body: JSON.stringify({ role }),
	});
}

// --- Einladungen ---
export async function createBoardInvitation(
	payload: CreateInvitation,
): Promise<{
	ok: boolean;
	invitation: {
		id: string;
		email: string;
		role: UserRole;
		inviteUrl: string;
		expiresAt: number;
	};
}> {
	return apiFetch('/api/board/invitations', {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

export async function revokeBoardInvitation(id: string): Promise<{ ok: boolean }> {
	return apiFetch(`/api/board/invitations/${id}`, { method: 'DELETE' });
}

// --- Beiträge & Jahreswechsel ---
export async function fetchBoardDues(year: number): Promise<BoardDuesResponse> {
	return apiFetch<BoardDuesResponse>(`/api/board/dues?year=${year}`);
}

export async function upsertDuesSettings(
	year: number,
	payload: UpsertDuesSettings,
): Promise<{ ok: boolean; year: number }> {
	return apiFetch(`/api/board/dues/settings/${year}`, {
		method: 'PUT',
		body: JSON.stringify(payload),
	});
}

export async function recordDuesPayment(
	payload: RecordDuesPayment,
): Promise<{ ok: boolean; id: string }> {
	return apiFetch('/api/board/dues/payments', {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

export async function deleteDuesPayment(id: string): Promise<{ ok: boolean }> {
	return apiFetch(`/api/board/dues/payments/${id}`, { method: 'DELETE' });
}

export async function runDuesRollover(payload: DuesRollover): Promise<{
	ok: boolean;
	targetYear: number;
	createdCount: number;
	skippedCount: number;
}> {
	return apiFetch('/api/board/dues/rollover', {
		method: 'POST',
		body: JSON.stringify(payload),
	});
}

// --- Geburtstagsliste ---
export async function fetchBoardBirthdays(
	year: number,
): Promise<BoardBirthdaysResponse> {
	return apiFetch<BoardBirthdaysResponse>(`/api/board/birthdays?year=${year}`);
}

export async function updateBirthdayGift(
	memberId: string,
	payload: UpdateBirthdayGift,
): Promise<{
	ok: boolean;
	bought: boolean;
	boughtAt: string | null;
	handedOver: boolean;
	handedOverAt: string | null;
}> {
	return apiFetch(`/api/board/birthdays/${memberId}`, {
		method: 'PUT',
		body: JSON.stringify(payload),
	});
}
