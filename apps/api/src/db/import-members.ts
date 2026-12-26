import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
    VOICE_GROUPS,
    type MemberStatus,
    type PaymentInterval,
    type Tariff,
    type VoiceGroup,
} from '@chorisma/shared';

export interface ImportMembersOptions {
    membersCsvText?: string;
    archivedCsvText?: string;
    skipEmails?: string[];
    startMemberNumber?: number;
    now?: Date;
}

export interface ParsedImportMember {
    id: string;
    memberNumber: string | null;
    status: MemberStatus;
    firstName: string;
    lastName: string;
    nameTag: string;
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
    notes: string | null;
}

export interface ImportMembersSummary {
    totalToImport: number;
    activeCount: number;
    passiveCount: number;
    pausedCount: number;
    archivedCount: number;
    skippedExistingCount: number;
    archivedDuplicateEmailsCleared: number;
    firstAssignedNumber: string | null;
    lastAssignedNumber: string | null;
    byVoiceGroup: Record<string, number>;
    byTariff: Record<Tariff, number>;
}

export interface ImportMembersResult {
    members: ParsedImportMember[];
    sql: string;
    warnings: string[];
    errors: string[];
    summary: ImportMembersSummary;
}

function sqlLiteral(value: unknown): string {
    if (value === null || value === undefined) return 'NULL';
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return 'NULL';
        return String(value);
    }
    if (typeof value === 'boolean') return value ? '1' : '0';
    return `'${String(value).replace(/'/g, "''")}'`;
}

function todayIsoDate(now: Date): string {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function normalizeHeader(raw: string): string {
    return raw
        .replace(/^\uFEFF/, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
}

/**
 * Erkennt das CSV-Trennzeichen (;, \t oder ,) anhand der ersten nicht-leeren Zeile
 * unter Berücksichtigung von Anführungszeichen (z. B. "Nachname, Vorname").
 */
export function detectCsvDelimiter(csvText: string): ';' | '\t' | ',' {
    const firstLine =
        csvText
            .replace(/^\uFEFF/, '')
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .find((line) => line.trim().length > 0) ?? '';

    const counts: Record<';' | '\t' | ',', number> = { ';': 0, '\t': 0, ',': 0 };
    let inQuotes = false;
    for (let i = 0; i < firstLine.length; i += 1) {
        const ch = firstLine[i]!;
        if (ch === '"') {
            if (inQuotes && firstLine[i + 1] === '"') {
                i += 1;
            } else {
                inQuotes = !inQuotes;
            }
            continue;
        }
        if (!inQuotes && (ch === ';' || ch === '\t' || ch === ',')) {
            counts[ch] += 1;
        }
    }

    if (counts[';'] >= counts['\t'] && counts[';'] >= counts[','] && counts[';'] > 0) {
        return ';';
    }
    if (counts['\t'] >= counts[','] && counts['\t'] > 0) {
        return '\t';
    }
    return ',';
}

interface ParsedCsvRow {
    lineNo: number;
    fields: Record<string, string>;
}

/**
 * RFC-4180-kompatibler CSV-Parser mit Auto-Delimiter-Erkennung, BOM-Bereinigung,
 * strenger Quote- und Spaltenzahl-Prüfung (verhindert Spaltenverschiebung bei
 * ungequoteten Trennzeichen oder offenen Anführungszeichen).
 */
function parseCsvRowsStrict(
    csvText: string,
    label: string,
): { rows: ParsedCsvRow[]; errors: string[] } {
    const cleaned = csvText.replace(/^\uFEFF/, '');
    if (!cleaned.trim()) return { rows: [], errors: [] };

    const delimiter = detectCsvDelimiter(cleaned);
    const rawRows: Array<{ lineNo: number; cells: string[] }> = [];
    let currentRow: string[] = [];
    let currentField = '';
    let inQuotes = false;
    let currentLine = 1;
    let rowStartLine = 1;

    for (let i = 0; i < cleaned.length; i += 1) {
        const ch = cleaned[i]!;
        const next = cleaned[i + 1];

        if (inQuotes) {
            if (ch === '"') {
                if (next === '"') {
                    currentField += '"';
                    i += 1;
                } else {
                    if (
                        next !== undefined &&
                        next !== delimiter &&
                        next !== '\r' &&
                        next !== '\n'
                    ) {
                        return {
                            rows: [],
                            errors: [
                                `${label} Zeile ${rowStartLine}: Ungültiges Zeichen nach schließendem Anführungszeichen – bitte Anführungszeichen prüfen.`,
                            ],
                        };
                    }
                    inQuotes = false;
                }
            } else {
                if (ch === '\r' || ch === '\n') {
                    if (ch === '\r' && next === '\n') i += 1;
                    currentLine += 1;
                }
                currentField += ch;
            }
            continue;
        }

        // Quote-Modus nur am Feldanfang starten (Anführungszeichen mitten im Text bleiben wörtlich)
        if (ch === '"' && currentField.length === 0) {
            inQuotes = true;
            continue;
        }

        if (ch === delimiter) {
            currentRow.push(currentField);
            currentField = '';
            continue;
        }

        if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && next === '\n') {
                i += 1;
            }
            currentRow.push(currentField);
            currentField = '';
            if (currentRow.some((cell) => cell.trim().length > 0)) {
                rawRows.push({ lineNo: rowStartLine, cells: currentRow });
            }
            currentRow = [];
            currentLine += 1;
            rowStartLine = currentLine;
            continue;
        }

        currentField += ch;
    }

    if (inQuotes) {
        return {
            rows: [],
            errors: [
                `${label} Zeile ${rowStartLine}: Nicht geschlossenes Anführungszeichen (") am Dateiende erkannt – Import abgebrochen.`,
            ],
        };
    }

    if (currentField.length > 0 || currentRow.length > 0) {
        currentRow.push(currentField);
        if (currentRow.some((cell) => cell.trim().length > 0)) {
            rawRows.push({ lineNo: rowStartLine, cells: currentRow });
        }
    }

    if (rawRows.length < 2) return { rows: [], errors: [] };

    const headers = rawRows[0]!.cells.map(normalizeHeader);
    const records: ParsedCsvRow[] = [];
    const errors: string[] = [];

    for (let r = 1; r < rawRows.length; r += 1) {
        const entry = rawRows[r]!;
        if (entry.cells.length !== headers.length) {
            errors.push(
                `${label} Zeile ${entry.lineNo}: Spaltenzahl (${entry.cells.length}) weicht von Kopfzeile (${headers.length}) ab – bitte ungequotete Trennzeichen prüfen.`,
            );
            continue;
        }
        const fields: Record<string, string> = {};
        for (let c = 0; c < headers.length; c += 1) {
            const key = headers[c];
            if (!key) continue;
            fields[key] = (entry.cells[c] ?? '').trim();
        }
        records.push({ lineNo: entry.lineNo, fields });
    }

    return { rows: records, errors };
}

export function parseCsvText(csvText: string): Array<Record<string, string>> {
    const { rows, errors } = parseCsvRowsStrict(csvText, 'CSV');
    if (errors.length > 0) {
        throw new Error(errors.join('\n'));
    }
    return rows.map((r) => r.fields);
}

function getColumn(row: Record<string, string>, candidates: string[]): string {
    for (const candidate of candidates) {
        const val = row[candidate.toLowerCase()];
        if (val !== undefined && val.length > 0) {
            return val.trim();
        }
    }
    return '';
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
        return false;
    }
    const check = new Date(Date.UTC(year, month - 1, day));
    return (
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day
    );
}

/**
 * Konvertiert `TT.MM.JJJJ` oder `JJJJ-MM-TT` nach `YYYY-MM-DD`.
 * Gibt `null` zurück bei leerem Feld, oder `undefined` bei ungültigem Datum.
 */
export function parseGermanOrIsoDate(raw: string): string | null | undefined {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const deMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
    if (deMatch) {
        const day = Number.parseInt(deMatch[1]!, 10);
        const month = Number.parseInt(deMatch[2]!, 10);
        const year = Number.parseInt(deMatch[3]!, 10);
        if (!isValidCalendarDate(year, month, day)) return undefined;
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }

    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (isoMatch) {
        const year = Number.parseInt(isoMatch[1]!, 10);
        const month = Number.parseInt(isoMatch[2]!, 10);
        const day = Number.parseInt(isoMatch[3]!, 10);
        if (!isValidCalendarDate(year, month, day)) return undefined;
        return trimmed;
    }

    return undefined;
}

export function splitFullName(
    combined: string,
    explicitFirstName?: string,
    explicitLastName?: string,
): { firstName: string; lastName: string; usedSpaceFallback: boolean } | null {
    if (explicitFirstName?.trim() && explicitLastName?.trim()) {
        return {
            firstName: explicitFirstName.trim(),
            lastName: explicitLastName.trim(),
            usedSpaceFallback: false,
        };
    }

    const trimmed = combined.trim();
    if (!trimmed) return null;

    const commaIdx = trimmed.indexOf(',');
    if (commaIdx !== -1) {
        const lastName = trimmed.slice(0, commaIdx).trim();
        const firstName = trimmed.slice(commaIdx + 1).trim();
        if (firstName && lastName) {
            return { firstName, lastName, usedSpaceFallback: false };
        }
        return null;
    }

    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
        const lastName = parts[parts.length - 1]!;
        const firstName = parts.slice(0, -1).join(' ');
        return { firstName, lastName, usedSpaceFallback: true };
    }

    return null;
}

const VOICE_GROUP_BY_LOWER = new Map<string, VoiceGroup>(
    VOICE_GROUPS.map((vg) => [vg.toLowerCase(), vg]),
);

function mapStatus(raw: string): MemberStatus | null {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'aktiv' || normalized === 'active') return 'active';
    if (normalized === 'passiv' || normalized === 'passive') return 'passive';
    if (
        normalized === 'inaktiv / pausiert' ||
        normalized === 'inaktiv' ||
        normalized === 'pausiert' ||
        normalized === 'paused'
    ) {
        return 'paused';
    }
    if (normalized === 'ausgetreten' || normalized === 'left') return 'left';
    if (normalized === 'schnupperer' || normalized === 'trial') return 'trial';
    return null;
}

function mapTariff(raw: string): Tariff | null {
    const normalized = raw.trim().toLowerCase();
    if (!normalized) return null;
    if (normalized === 'vollzahler' || normalized === 'full') return 'full';
    if (
        normalized === 'ermäßigt' ||
        normalized === 'ermaessigt' ||
        normalized === 'reduced'
    ) {
        return 'reduced';
    }
    if (
        normalized === 'beitragsfrei' ||
        normalized === 'befreit' ||
        normalized === 'exempt'
    ) {
        return 'exempt';
    }
    return null;
}

function mapPaymentInterval(raw: string): PaymentInterval | null {
    const normalized = raw.trim().toLowerCase();
    if (!normalized) return null;
    if (normalized === 'keine' || normalized === 'none') {
        return 'none';
    }
    if (normalized === 'jährlich' || normalized === 'jaehrlich' || normalized === 'yearly') {
        return 'yearly';
    }
    if (
        normalized === 'halbjährlich' ||
        normalized === 'halbjaehrlich' ||
        normalized === 'half_yearly'
    ) {
        return 'half_yearly';
    }
    if (
        normalized === 'quartalsweise' ||
        normalized === 'vierteljährlich' ||
        normalized === 'vierteljaehrlich' ||
        normalized === 'quarterly'
    ) {
        return 'quarterly';
    }
    if (normalized === 'monatlich' || normalized === 'monthly') {
        return 'monthly';
    }
    return null;
}

function mapPhotoConsent(raw: string): {
    consent: boolean;
    noteSuffix?: string;
} {
    const trimmed = raw.trim();
    const lower = trimmed.toLowerCase();
    if (!lower || lower === 'nein' || lower === 'no' || lower === 'false' || lower === '0') {
        return { consent: false };
    }
    if (lower === 'ja' || lower === 'yes' || lower === 'true' || lower === '1' || lower === 'x') {
        return { consent: true };
    }
    // Eingeschränkte Zustimmung (z. B. "ja nach Absprache", "ja, aber keine Bilder mit Alkohol")
    // DSGVO-konservativ als false speichern und exakten Wortlaut in den Notizen erhalten.
    return {
        consent: false,
        noteSuffix: `Fotoerlaubnis: ${trimmed}`,
    };
}

const EmailSchema = z.string().email();

function isValidEmailSyntax(email: string): boolean {
    return EmailSchema.safeParse(email).success;
}

function appendNote(base: string | null, addition: string): string {
    return base ? `${base} | ${addition}` : addition;
}

function formatMemberNumber(num: number): string {
    return `M-${String(num).padStart(3, '0')}`;
}

/**
 * Parst Mitglieder-CSV und optionale Ausgetretenen-CSV, validiert alle Zeilen,
 * überspringt bestehende Accounts (via `skipEmails`), vergibt laufende M-XXX-Nummern
 * für aktive/passive/pausierte Mitglieder (`NULL` für Ausgetretene) und erzeugt
 * D1-kompatibles SQL (ohne manuelles BEGIN/COMMIT).
 */
export function buildMemberImportSql(
    options: ImportMembersOptions,
): ImportMembersResult {
    const now = options.now ?? new Date();
    const nowMs = now.getTime();
    const today = todayIsoDate(now);
    const skipEmailSet = new Set(
        (options.skipEmails ?? [])
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean),
    );
    let nextNumber = options.startMemberNumber ?? 2;

    const warnings: string[] = [];
    const errors: string[] = [];
    const parsedMembers: ParsedImportMember[] = [];
    const seenEmailsInMembersCsv = new Set<string>();
    const seenEmails = new Set<string>(skipEmailSet);

    let skippedExistingCount = 0;
    let archivedDuplicateEmailsCleared = 0;

    // --- 1. Aktive / Passive / Pausierte Mitglieder ---
    const memberCsvParsed = options.membersCsvText
        ? parseCsvRowsStrict(options.membersCsvText, 'Mitglieder-CSV')
        : { rows: [], errors: [] };
    errors.push(...memberCsvParsed.errors);

    for (const entry of memberCsvParsed.rows) {
        const row = entry.fields;
        const lineNo = entry.lineNo;

        const rawEmail = getColumn(row, ['e-mail', 'email']).toLowerCase();
        if (rawEmail) {
            if (seenEmailsInMembersCsv.has(rawEmail)) {
                errors.push(
                    `Mitglieder-CSV Zeile ${lineNo}: Doppelte E-Mail-Adresse innerhalb der Mitgliederliste.`,
                );
                continue;
            }
            seenEmailsInMembersCsv.add(rawEmail);
        }
        if (rawEmail && skipEmailSet.has(rawEmail)) {
            skippedExistingCount += 1;
            continue;
        }

        const nameParts = splitFullName(
            getColumn(row, ['nachname, vorname', 'name']),
            getColumn(row, ['vorname']),
            getColumn(row, ['nachname']),
        );
        if (!nameParts) {
            errors.push(
                `Mitglieder-CSV Zeile ${lineNo}: Name fehlt oder ist ungültig (erwartet "Nachname, Vorname").`,
            );
            continue;
        }
        if (nameParts.usedSpaceFallback) {
            warnings.push(
                `Mitglieder-CSV Zeile ${lineNo}: Name enthielt kein Komma – per Leerzeichen aufgetrennt (bitte kurz prüfen).`,
            );
        }

        const rawStatus = getColumn(row, ['status']);
        if (!rawStatus) {
            errors.push(
                `Mitglieder-CSV Zeile ${lineNo}: Status fehlt (erwartet z. B. "Aktiv", "Passiv" oder "Inaktiv / Pausiert"). Wurde eventuell die Ausgetretenen-CSV an --members übergeben?`,
            );
            continue;
        }
        const status = mapStatus(rawStatus);
        if (!status) {
            errors.push(
                `Mitglieder-CSV Zeile ${lineNo}: Unbekannter Status "${rawStatus}".`,
            );
            continue;
        }
        if (status === 'left') {
            errors.push(
                `Mitglieder-CSV Zeile ${lineNo}: Ausgetretene Mitglieder bitte über --archived importieren, damit Austrittsdaten vollständig übernommen werden.`,
            );
            continue;
        }

        const rawTariff = getColumn(row, ['tarif 2027', 'tarif']);
        let tariff: Tariff;
        if (!rawTariff) {
            tariff = 'full';
            warnings.push(
                `Mitglieder-CSV Zeile ${lineNo}: Tarif fehlt -> auf "Vollzahler" (Standard) gesetzt.`,
            );
        } else {
            const mappedTariff = mapTariff(rawTariff);
            if (!mappedTariff) {
                errors.push(
                    `Mitglieder-CSV Zeile ${lineNo}: Unbekannter Tarif "${rawTariff}".`,
                );
                continue;
            }
            tariff = mappedTariff;
        }

        const rawInterval = getColumn(row, ['zahlungsintervall', 'zahlungsweise']);
        let paymentInterval: PaymentInterval;
        if (!rawInterval) {
            paymentInterval = tariff === 'exempt' ? 'none' : 'yearly';
            warnings.push(
                `Mitglieder-CSV Zeile ${lineNo}: Zahlungsintervall fehlt -> auf "${paymentInterval === 'yearly' ? 'Jährlich' : 'Keine'}" gesetzt.`,
            );
        } else {
            const mappedInterval = mapPaymentInterval(rawInterval);
            if (!mappedInterval) {
                errors.push(
                    `Mitglieder-CSV Zeile ${lineNo}: Unbekanntes Zahlungsintervall "${rawInterval}".`,
                );
                continue;
            }
            paymentInterval = mappedInterval;
        }

        let email: string | null = rawEmail || null;
        if (email) {
            if (!isValidEmailSyntax(email)) {
                errors.push(
                    `Mitglieder-CSV Zeile ${lineNo}: Ungültiges E-Mail-Format.`,
                );
                continue;
            }
            seenEmails.add(email);
        }

        const rawBirthday = getColumn(row, ['geburtstag']);
        const birthday = parseGermanOrIsoDate(rawBirthday);
        if (birthday === undefined) {
            errors.push(
                `Mitglieder-CSV Zeile ${lineNo}: Ungültiges Geburtsdatum "${rawBirthday}".`,
            );
            continue;
        }

        const rawJoinedAt = getColumn(row, ['eintritt', 'eintrittsdatum']);
        const joinedAt = parseGermanOrIsoDate(rawJoinedAt);
        if (joinedAt === undefined) {
            errors.push(
                `Mitglieder-CSV Zeile ${lineNo}: Ungültiges Eintrittsdatum "${rawJoinedAt}".`,
            );
            continue;
        }

        let notes: string | null = getColumn(row, ['bemerkung', 'notizen']) || null;

        const rawVoiceGroup = getColumn(row, ['stimmgruppe']);
        let voiceGroup: VoiceGroup | null = null;
        if (rawVoiceGroup) {
            const matchedVoice = VOICE_GROUP_BY_LOWER.get(rawVoiceGroup.toLowerCase());
            if (matchedVoice) {
                voiceGroup = matchedVoice;
            } else {
                notes = appendNote(notes, `Stimmgruppe lt. Import: ${rawVoiceGroup}`);
                warnings.push(
                    `Mitglieder-CSV Zeile ${lineNo}: Unspezifische Stimmgruppe "${rawVoiceGroup}" -> leer gesetzt und in Notizen vermerkt.`,
                );
            }
        }

        const photo = mapPhotoConsent(getColumn(row, ['fotoerlaubnis']));
        if (photo.noteSuffix) {
            notes = appendNote(notes, photo.noteSuffix);
            warnings.push(
                `Mitglieder-CSV Zeile ${lineNo}: Eingeschränkte Fotoerlaubnis -> konservativ auf "nein" gesetzt und Wortlaut in Notizen gespeichert.`,
            );
        }

        const nameTag = getColumn(row, ['namensschild']) || nameParts.firstName;
        const memberNumber =
            status === 'trial'
                ? null
                : formatMemberNumber(nextNumber++);

        parsedMembers.push({
            id: crypto.randomUUID(),
            memberNumber,
            status,
            firstName: nameParts.firstName,
            lastName: nameParts.lastName,
            nameTag,
            voiceGroup,
            email,
            phone: getColumn(row, ['handy', 'telefon']) || null,
            address: getColumn(row, ['adresse']) || null,
            birthday,
            chocolateWish:
                getColumn(row, ['schokolade (aktuell)', 'schokolade']) || null,
            photoConsent: photo.consent,
            tariff,
            paymentInterval,
            joinedAt,
            leftAt: null,
            notes,
        });
    }

    // --- 2. Optional: Ausgetretene Mitglieder (Archiv, memberNumber = NULL) ---
    if (options.archivedCsvText && options.archivedCsvText.trim().length > 0) {
        const archivedCsvParsed = parseCsvRowsStrict(
            options.archivedCsvText,
            'Ausgetretene-CSV',
        );
        errors.push(...archivedCsvParsed.errors);
        for (const entry of archivedCsvParsed.rows) {
            const row = entry.fields;
            const lineNo = entry.lineNo;

            const rawArchivedStatus = getColumn(row, ['status']);
            if (rawArchivedStatus && mapStatus(rawArchivedStatus) !== 'left') {
                errors.push(
                    `Ausgetretene-CSV Zeile ${lineNo}: Status "${rawArchivedStatus}" ist kein Austritt – wurde eventuell die aktive Mitglieder-CSV an --archived übergeben?`,
                );
                continue;
            }

            const nameParts = splitFullName(
                getColumn(row, ['nachname, vorname', 'name']),
                getColumn(row, ['vorname']),
                getColumn(row, ['nachname']),
            );
            if (!nameParts) {
                errors.push(
                    `Ausgetretene-CSV Zeile ${lineNo}: Name fehlt oder ist ungültig (erwartet "Nachname, Vorname").`,
                );
                continue;
            }
            if (nameParts.usedSpaceFallback) {
                warnings.push(
                    `Ausgetretene-CSV Zeile ${lineNo}: Name enthielt kein Komma – per Leerzeichen aufgetrennt.`,
                );
            }

            let notes: string | null = getColumn(row, ['bemerkung', 'notizen']) || null;

            const rawEmail = getColumn(row, ['e-mail', 'email']).toLowerCase();
            let email: string | null = rawEmail || null;
            if (email) {
                if (!isValidEmailSyntax(email)) {
                    warnings.push(
                        `Ausgetretene-CSV Zeile ${lineNo}: Ungültige E-Mail im Archiv-Datensatz -> auf leer gesetzt.`,
                    );
                    email = null;
                } else if (seenEmails.has(email)) {
                    // Z. B. Wiedereintritt oder doppelter Archiv-Eintrag
                    email = null;
                    archivedDuplicateEmailsCleared += 1;
                    notes = appendNote(
                        notes,
                        'Archiv-Import: E-Mail bereits bei aktivem/weiterem Eintrag vorhanden (auf leer gesetzt)',
                    );
                    warnings.push(
                        `Ausgetretene-CSV Zeile ${lineNo}: E-Mail bereits vergeben (z. B. Wiedereintritt) -> im Archiv-Eintrag auf leer gesetzt.`,
                    );
                } else {
                    seenEmails.add(email);
                }
            }

            const rawBirthday = getColumn(row, ['geburtstag']);
            const birthday = parseGermanOrIsoDate(rawBirthday);
            if (birthday === undefined) {
                errors.push(
                    `Ausgetretene-CSV Zeile ${lineNo}: Ungültiges Geburtsdatum "${rawBirthday}".`,
                );
                continue;
            }

            const rawJoinedAt = getColumn(row, ['eintritt', 'eintrittsdatum']);
            const joinedAt = parseGermanOrIsoDate(rawJoinedAt);
            if (joinedAt === undefined) {
                errors.push(
                    `Ausgetretene-CSV Zeile ${lineNo}: Ungültiges Eintrittsdatum "${rawJoinedAt}".`,
                );
                continue;
            }

            const rawLeftAt = getColumn(row, ['austritt', 'austrittsdatum']);
            let leftAt = parseGermanOrIsoDate(rawLeftAt);
            if (leftAt === undefined) {
                errors.push(
                    `Ausgetretene-CSV Zeile ${lineNo}: Ungültiges Austrittsdatum "${rawLeftAt}".`,
                );
                continue;
            }

            const rawLeftYear = getColumn(row, ['austrittsjahr']);
            if (!leftAt && /^\d{4}$/.test(rawLeftYear)) {
                leftAt = `${rawLeftYear}-12-31`;
                notes = appendNote(
                    notes,
                    `Austrittsdatum aus Austrittsjahr ${rawLeftYear} abgeleitet`,
                );
            }

            parsedMembers.push({
                id: crypto.randomUUID(),
                memberNumber: null,
                status: 'left',
                firstName: nameParts.firstName,
                lastName: nameParts.lastName,
                nameTag: nameParts.firstName,
                voiceGroup: null,
                email,
                phone: getColumn(row, ['handy', 'telefon']) || null,
                address: getColumn(row, ['adresse']) || null,
                birthday,
                chocolateWish: null,
                photoConsent: false,
                tariff: 'exempt',
                paymentInterval: 'none',
                joinedAt,
                leftAt,
                notes,
            });
        }
    }

    // --- 3. Zusammenfassung & SQL-Statements erzeugen ---
    const byVoiceGroup: Record<string, number> = {};
    const byTariff: Record<Tariff, number> = { full: 0, reduced: 0, exempt: 0 };
    let activeCount = 0;
    let passiveCount = 0;
    let pausedCount = 0;
    let archivedCount = 0;
    let firstAssignedNumber: string | null = null;
    let lastAssignedNumber: string | null = null;

    const sqlLines: string[] = [
        '-- CHORisma Leipzig e.V. – Einmaliger Production-Mitgliederimport',
        '-- ACHTUNG: Enthält echte personenbezogene Vereinsdaten – niemals committen und direkt nach Ausführung löschen!',
    ];

    for (const m of parsedMembers) {
        if (m.status === 'active') activeCount += 1;
        else if (m.status === 'passive') passiveCount += 1;
        else if (m.status === 'paused') pausedCount += 1;
        else if (m.status === 'left') archivedCount += 1;

        if (m.memberNumber) {
            if (!firstAssignedNumber) firstAssignedNumber = m.memberNumber;
            lastAssignedNumber = m.memberNumber;
        }

        if (m.status !== 'left') {
            const vgKey = m.voiceGroup ?? '(ohne Stimmgruppe)';
            byVoiceGroup[vgKey] = (byVoiceGroup[vgKey] ?? 0) + 1;
            byTariff[m.tariff] += 1;
        }

        // Bei aktiven/passiven/pausierten Mitgliedern ggf. kollidierende Alt-Archiv-E-Mails (Wiedereintritt
        // bei vorherigem --archived-Lauf) bereinigen, damit beide Import-Reihenfolgen funktionieren.
        if (m.status !== 'left' && m.email) {
            sqlLines.push(
                `UPDATE "members" SET "email" = NULL WHERE "status" = 'left' AND "email" = ${sqlLiteral(m.email)};`,
            );
        }

        // Bei Archiv-Einträgen schützt CASE WHEN EXISTS(...) zusätzlich vor UNIQUE-Kollisionen
        // mit bereits zuvor importierten aktiven Mitgliedern (z. B. bei getrenntem --archived-Lauf).
        const emailSqlExpr =
            m.status === 'left' && m.email
                ? `CASE WHEN EXISTS (SELECT 1 FROM "members" WHERE "email" = ${sqlLiteral(m.email)}) THEN NULL ELSE ${sqlLiteral(m.email)} END`
                : sqlLiteral(m.email);

        sqlLines.push(
            `INSERT INTO "members" ("id", "member_number", "status", "first_name", "last_name", "name_tag", "voice_group", "email", "phone", "address", "birthday", "chocolate_wish", "photo_consent", "tariff", "payment_interval", "joined_at", "left_at", "scarf_issued", "folder_issued", "notes", "created_at", "updated_at") VALUES (${[
                sqlLiteral(m.id),
                sqlLiteral(m.memberNumber),
                sqlLiteral(m.status),
                sqlLiteral(m.firstName),
                sqlLiteral(m.lastName),
                sqlLiteral(m.nameTag),
                sqlLiteral(m.voiceGroup),
                emailSqlExpr,
                sqlLiteral(m.phone),
                sqlLiteral(m.address),
                sqlLiteral(m.birthday),
                sqlLiteral(m.chocolateWish),
                sqlLiteral(m.photoConsent),
                sqlLiteral(m.tariff),
                sqlLiteral(m.paymentInterval),
                sqlLiteral(m.joinedAt),
                sqlLiteral(m.leftAt),
                sqlLiteral(false),
                sqlLiteral(false),
                sqlLiteral(m.notes),
                sqlLiteral(nowMs),
                sqlLiteral(nowMs),
            ].join(', ')});`,
        );

        if (m.status === 'left') {
            if (m.joinedAt) {
                sqlLines.push(
                    `INSERT INTO "member_status_history" ("id", "member_id", "from_status", "to_status", "effective_date", "reason", "changed_by_user_id", "created_at") VALUES (${[
                        crypto.randomUUID(),
                        m.id,
                        null,
                        'active',
                        m.joinedAt,
                        'CSV-Erstimport (Eintritt)',
                        null,
                        nowMs,
                    ]
                        .map(sqlLiteral)
                        .join(', ')});`,
                );
            }
            sqlLines.push(
                `INSERT INTO "member_status_history" ("id", "member_id", "from_status", "to_status", "effective_date", "reason", "changed_by_user_id", "created_at") VALUES (${[
                    crypto.randomUUID(),
                    m.id,
                    m.joinedAt ? 'active' : null,
                    'left',
                    m.leftAt ?? today,
                    m.leftAt
                        ? 'CSV-Erstimport (Archiv)'
                        : 'CSV-Erstimport (Archiv, Austrittsdatum unbekannt)',
                    null,
                    nowMs,
                ]
                    .map(sqlLiteral)
                    .join(', ')});`,
            );
        } else {
            // Bei passiven/pausierten Mitgliedern liegt kein Statuswechsel-Datum vor ->
            // joinedAt bleibt in members.joined_at erhalten; die Historie dokumentiert den Ist-Status zum Importtag.
            const effectiveDate = m.status === 'active' ? (m.joinedAt ?? today) : today;
            sqlLines.push(
                `INSERT INTO "member_status_history" ("id", "member_id", "from_status", "to_status", "effective_date", "reason", "changed_by_user_id", "created_at") VALUES (${[
                    crypto.randomUUID(),
                    m.id,
                    null,
                    m.status,
                    effectiveDate,
                    'CSV-Erstimport',
                    null,
                    nowMs,
                ]
                    .map(sqlLiteral)
                    .join(', ')});`,
            );
        }
    }

    sqlLines.push(
        `INSERT INTO "audit_logs" ("id", "actor_user_id", "actor_email", "actor_role", "action", "target_type", "target_id", "summary", "created_at") VALUES (${[
            crypto.randomUUID(),
            null,
            'import-cli',
            'admin',
            'system.members_imported',
            'system',
            'csv-import',
            `CSV-Erstimport abgeschlossen: ${parsedMembers.length} Datensätze (Aktiv: ${activeCount}, Passiv: ${passiveCount}, Pausiert: ${pausedCount}, Archiv: ${archivedCount})`,
            nowMs,
        ]
            .map(sqlLiteral)
            .join(', ')});`,
    );

    return {
        members: parsedMembers,
        sql: errors.length === 0 ? `${sqlLines.join('\n')}\n` : '',
        warnings,
        errors,
        summary: {
            totalToImport: parsedMembers.length,
            activeCount,
            passiveCount,
            pausedCount,
            archivedCount,
            skippedExistingCount,
            archivedDuplicateEmailsCleared,
            firstAssignedNumber,
            lastAssignedNumber,
            byVoiceGroup,
            byTariff,
        },
    };
}

interface CliArgs {
    membersPath?: string;
    archivedPath?: string;
    skipEmails: string[];
    startNumber: number;
    d1Id?: string;
    write: boolean;
}

function parseCliArgs(argv: string[]): CliArgs {
    const args: CliArgs = {
        skipEmails: [],
        startNumber: 2,
        write: false,
    };

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i]!;
        if (arg === '--members' && argv[i + 1]) {
            args.membersPath = argv[++i]!;
        } else if (arg === '--archived' && argv[i + 1]) {
            args.archivedPath = argv[++i]!;
        } else if (arg === '--skip-email' && argv[i + 1]) {
            const raw = argv[++i]!;
            args.skipEmails.push(
                ...raw
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
            );
        } else if (arg === '--start-number' && argv[i + 1]) {
            const parsed = Number.parseInt(argv[++i]!, 10);
            if (!Number.isInteger(parsed) || parsed < 1) {
                throw new Error('--start-number muss eine ganze Zahl >= 1 sein.');
            }
            args.startNumber = parsed;
        } else if (arg === '--d1-id' && argv[i + 1]) {
            const rawD1Id = argv[++i]!.trim();
            if (!/^[0-9a-f-]{8,64}$/i.test(rawD1Id)) {
                throw new Error('--d1-id muss eine gültige Cloudflare D1 Database-ID (UUID) sein.');
            }
            args.d1Id = rawD1Id;
        } else if (arg === '--write') {
            args.write = true;
        } else if (arg === '--help' || arg === '-h') {
            printUsage();
            process.exit(0);
        } else {
            throw new Error(`Unbekanntes Argument: ${arg}`);
        }
    }

    return args;
}

function printUsage(): void {
    console.log(`
CHORisma Leipzig e.V. – Lokaler CSV-Mitgliederimport (Dry-Run & D1-SQL-Generator)

Verwendung:
  pnpm db:import-members \\
    [--members /pfad/zu/Mitglieder.csv] \\
    [--archived /pfad/zu/Ausgetretene.csv] \\
    [--skip-email deine.admin@adresse.de] \\
    [--start-number 2] \\
    [--write] [--d1-id <PROD_D1_ID>]

Hinweise:
  - Mindestens eine Datei (--members und/oder --archived) muss angegeben werden.
  - Ohne --write läuft ein reiner Dry-Run (es werden keine Dateien erzeugt).
  - Mit --write wird die SQL-Datei lokal unter apps/api/.wrangler/import-members.sql
    (im .gitignore, Dateimodus 0600) geschrieben und darf niemals committet werden.
  - Es werden keine Einladungs-E-Mails verschickt und keine 2026-Beiträge angelegt.
`);
}

function writePrivateFile(filePath: string, content: string): void {
    // Vorhandene Datei entfernen, damit Dateirechte garantiert 0600 sind (auch bei Überschreiben)
    if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
    }
    fs.writeFileSync(filePath, content, { encoding: 'utf-8', mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
}

function readUtf8Strict(filePath: string): string {
    const rawBytes = fs.readFileSync(filePath);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
    } catch {
        throw new Error(
            `Datei "${filePath}" ist kein gültiges UTF-8 (z. B. Windows-1252 aus Excel – Umlaute würden zerstört). Bitte als "CSV UTF-8" neu exportieren.`,
        );
    }
}

function runCli(): void {
    const args = parseCliArgs(process.argv.slice(2));
    if (!args.membersPath && !args.archivedPath) {
        printUsage();
        throw new Error(
            'Bitte mindestens --members <Mitglieder.csv> oder --archived <Ausgetretene.csv> angeben.',
        );
    }

    const baseDir = process.env.INIT_CWD || process.cwd();
    const membersCsvText = args.membersPath
        ? readUtf8Strict(path.resolve(baseDir, args.membersPath))
        : undefined;
    const archivedCsvText = args.archivedPath
        ? readUtf8Strict(path.resolve(baseDir, args.archivedPath))
        : undefined;

    const result = buildMemberImportSql({
        membersCsvText,
        archivedCsvText,
        skipEmails: args.skipEmails,
        startMemberNumber: args.startNumber,
    });

    const { summary } = result;
    console.log('\n=== CHORisma CSV-Import – Auswertung ===');
    console.log(`Modus:            ${args.write ? 'WRITE (erzeugt lokales SQL)' : 'DRY-RUN (nur Prüfung)'}`);
    console.log(`Gesamt zu import: ${summary.totalToImport}`);
    console.log(
        `  Aktiv:          ${summary.activeCount} | Passiv: ${summary.passiveCount} | Pausiert: ${summary.pausedCount} | Archiv (left): ${summary.archivedCount}`,
    );
    console.log(
        `Mitglieds-Nrn.:   ${summary.firstAssignedNumber ?? '–'} bis ${summary.lastAssignedNumber ?? '–'} (Archiv: NULL)`,
    );
    console.log(`Übersprungen:     ${summary.skippedExistingCount} (via --skip-email)`);
    console.log(
        `Tarife (2027):    Vollzahler=${summary.byTariff.full}, Ermäßigt=${summary.byTariff.reduced}, Beitragsfrei=${summary.byTariff.exempt}`,
    );
    console.log('Stimmgruppen:');
    for (const [vg, count] of Object.entries(summary.byVoiceGroup).sort(([a], [b]) =>
        a.localeCompare(b, 'de'),
    )) {
        console.log(`  - ${vg}: ${count}`);
    }

    if (result.warnings.length > 0) {
        console.log(`\n⚠️  Hinweise (${result.warnings.length}):`);
        for (const w of result.warnings) {
            console.log(`  - ${w}`);
        }
    }

    if (result.errors.length > 0) {
        console.error(`\n❌ Fehler (${result.errors.length}) – Import abgebrochen:`);
        for (const e of result.errors) {
            console.error(`  - ${e}`);
        }
        process.exit(1);
    }

    if (!args.write) {
        console.log(
            '\n✅ Dry-Run erfolgreich! Starte den Befehl erneut mit --write (und optional --d1-id <PROD_D1_ID>), um das lokale Import-SQL zu erzeugen.\n',
        );
        return;
    }

    const __filename = fileURLToPath(import.meta.url);
    const apiRoot = path.resolve(path.dirname(__filename), '../..');
    const wranglerDir = path.join(apiRoot, '.wrangler');
    fs.mkdirSync(wranglerDir, { recursive: true });

    const sqlPath = path.join(wranglerDir, 'import-members.sql');
    writePrivateFile(sqlPath, result.sql);

    if (args.d1Id) {
        const cfgPath = path.join(wranglerDir, 'import-d1.toml');
        writePrivateFile(
            cfgPath,
            [
                'name = "chorisma-api-prod"',
                'compatibility_date = "2026-01-01"',
                '',
                '[[d1_databases]]',
                'binding = "DB"',
                'database_name = "chorisma-db-prod"',
                `database_id = "${args.d1Id}"`,
                '',
            ].join('\n'),
        );
        console.log('\n✅ Lokale Import-Dateien unter apps/api/.wrangler/ (im .gitignore, Modus 0600) erzeugt.');
        console.log('⚠️  Bitte kurz prüfen, dass --d1-id wirklich die PRODUCTION-D1-ID (niemals Staging!) ist.');
        console.log('\nGegen Production D1 ausführen und Dateien direkt wieder löschen:');
        console.log(
            '  cd apps/api && pnpm exec wrangler d1 execute chorisma-db-prod --config .wrangler/import-d1.toml --remote --file=.wrangler/import-members.sql && rm -f .wrangler/import-members.sql .wrangler/import-d1.toml\n',
        );
    } else {
        console.log('\n✅ Lokale SQL-Datei apps/api/.wrangler/import-members.sql (im .gitignore, Modus 0600) erzeugt.');
        console.log(
            'Hinweis: Da apps/api/wrangler.toml bewusst eine Platzhalter-ID enthält, starte den Befehl zum Ausführen per Wrangler erneut mit --write --d1-id <PROD_D1_ID> (oder führe die SQL-Datei direkt in der Cloudflare D1 Console aus und lösche sie danach mit `rm -f apps/api/.wrangler/import-members.sql`).\n',
        );
    }
}

const isDirectExecution =
    process.argv[1] !== undefined &&
    path.resolve(process.argv[1]) ===
        path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
    try {
        runCli();
    } catch (err) {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    }
}
