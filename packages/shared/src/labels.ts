import type {
    MemberStatus,
    NewsCategory,
    NewsTargetAudience,
    PaymentInterval,
    RehearsalStatus,
    RsvpStatus,
    Tariff,
} from './schemas.js';

export const NEWS_CATEGORY_LABELS: Record<NewsCategory, string> = {
    general: 'Allgemein',
    rehearsal: 'Probe',
    concert: 'Konzert',
    event: 'Termin / Event',
};

export const NEWS_AUDIENCE_LABELS: Record<NewsTargetAudience, string> = {
    active: 'Aktive Mitglieder',
    active_and_passive: 'Aktive & Passive',
    all_with_trials: 'Alle inkl. Schnupperer',
};

export const MEMBER_STATUS_LABELS: Record<MemberStatus, string> = {
    trial: 'Schnupperer',
    trial_form_open: 'Formular offen',
    trial_declined: 'Kein Beitritt',
    active: 'Aktiv',
    passive: 'Passiv',
    paused: 'Pausiert',
    left: 'Ausgetreten',
};

export const TARIFF_LABELS: Record<Tariff, string> = {
    full: 'Vollzahler',
    reduced: 'Ermäßigt',
    exempt: 'Befreit',
};

export const PAYMENT_INTERVAL_LABELS: Record<PaymentInterval, string> = {
    yearly: 'Jährlich',
    half_yearly: 'Halbjährlich',
    quarterly: 'Vierteljährlich',
    monthly: 'Monatlich',
    none: 'Keine',
};

export const REHEARSAL_STATUS_LABELS: Record<RehearsalStatus, string> = {
    scheduled: 'Geplant',
    cancelled: 'Abgesagt',
    completed: 'Abgeschlossen',
};

export const RSVP_STATUS_LABELS: Record<RsvpStatus, string> = {
    none: 'Offen',
    attending: 'Zugesagt',
    excused: 'Entschuldigt',
};
