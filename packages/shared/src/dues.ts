import { formatIsoDateDe } from './format.js';
import { PAYMENT_INTERVAL_LABELS } from './labels.js';
import type { PaymentInterval } from './schemas.js';

export interface PaymentDueDateInfo {
    interval: PaymentInterval;
    intervalLabel: string;
    nextDueDateIso: string | null;
    nextDueDateDe: string | null;
    scheduleSummary: string | null;
}

const DUE_DATES_BY_INTERVAL: Partial<Record<PaymentInterval, readonly string[]>> = {
    yearly: ['01-31'],
    half_yearly: ['01-31', '07-31'],
    quarterly: ['01-31', '04-30', '07-31', '10-31'],
};

const SCHEDULE_SUMMARY_BY_INTERVAL: Partial<Record<PaymentInterval, string>> = {
    yearly: 'bis 31.01. des Jahres',
    half_yearly: 'bis 31.01. und 31.07. des Jahres',
    quarterly: 'bis 31.01., 30.04., 31.07. und 31.10. des Jahres',
};

function toLocalIsoDate(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Berechnet abhängig von der Zahlungsweise den nächsten Überweisungs-Stichtag.
 * - jährlich: 31.01.
 * - halbjährlich: 31.01., 31.07.
 * - quartalsweise: 31.01., 30.04., 31.07., 31.10.
 */
export function getPaymentDueDateInfo(
    interval: PaymentInterval,
    referenceDate: Date = new Date(),
): PaymentDueDateInfo {
    const intervalLabel = PAYMENT_INTERVAL_LABELS[interval];
    const monthDays = DUE_DATES_BY_INTERVAL[interval];

    if (!monthDays || monthDays.length === 0) {
        return {
            interval,
            intervalLabel,
            nextDueDateIso: null,
            nextDueDateDe: null,
            scheduleSummary: null,
        };
    }

    const year = referenceDate.getFullYear();
    const todayIso = toLocalIsoDate(referenceDate);

    let nextDueDateIso: string | null = null;
    for (const md of monthDays) {
        const candidate = `${year}-${md}`;
        if (candidate >= todayIso) {
            nextDueDateIso = candidate;
            break;
        }
    }

    if (!nextDueDateIso) {
        nextDueDateIso = `${year + 1}-${monthDays[0]!}`;
    }

    return {
        interval,
        intervalLabel,
        nextDueDateIso,
        nextDueDateDe: formatIsoDateDe(nextDueDateIso),
        scheduleSummary: SCHEDULE_SUMMARY_BY_INTERVAL[interval] ?? null,
    };
}
