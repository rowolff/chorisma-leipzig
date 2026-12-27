import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { hashPassword } from 'better-auth/crypto';
import type { MemberStatus, Tariff, UserRole, VoiceGroup } from '@chorisma/shared';
import {
    account,
    appErrorLogs,
    auditLogs,
    birthdayGifts,
    duesAssessments,
    duesPayments,
    duesSettings,
    invitations,
    members,
    memberStatusHistory,
    newsAttachments,
    newsComments,
    newsPosts,
    rateLimitBuckets,
    rehearsalAttendance,
    rehearsals,
    schema,
    session,
    user,
    verification,
} from './schema.js';
import { sha256Hex } from '../lib/crypto.js';

export const DEV_SEED_PASSWORD = 'ChorismaDev2026!';
export const DEV_INVITE_TOKEN = 'dev-invite-token-chorisma-2026-example';
const MIN_STAGING_SEED_PASSWORD_LENGTH = 12;

export interface SeedGuardEnv {
    APP_ENV?: string;
    ALLOW_SEED?: string;
    SEED_PASSWORD?: string;
}

export interface SeedDatabaseOptions {
    seedPassword?: string;
    /**
     * Token für die Beispiel-Einladung (Johanna M-004):
     * - `undefined` → lokaler Default (`DEV_INVITE_TOKEN`)
     * - `null` → keine Beispiel-Einladung anlegen (Standard für Staging, damit kein öffentliches Repo-Token existiert)
     */
    inviteToken?: string | null;
}

/**
 * Harte Schutzregel (AGENTS.md §4.1):
 * Seed-Skript bricht zwingend ab, wenn APP_ENV === "production" oder ALLOW_SEED !== "true".
 */
export function assertSeedAllowed(env: SeedGuardEnv): void {
    if (env.APP_ENV === 'production') {
        throw new Error(
            'ABBRUCH: Seed-Skript ist in APP_ENV="production" streng verboten!',
        );
    }
    if (env.ALLOW_SEED !== 'true') {
        throw new Error(
            'ABBRUCH: Seed-Skript benötigt explizit ALLOW_SEED="true" (und APP_ENV !== "production").',
        );
    }
}

/**
 * Ermittelt das Seed-Passwort abhängig von der Umgebung:
 * - In "staging" MUSS SEED_PASSWORD gesetzt sein (mind. 12 Zeichen, verschieden vom
 *   öffentlichen lokalen Demo-Passwort aus README.md), damit Bots/Scanner das Repo-Passwort
 *   niemals auf Staging nutzen können.
 * - Lokal ("local") fällt es bequem auf DEV_SEED_PASSWORD zurück, sofern SEED_PASSWORD leer ist.
 */
export function resolveSeedPassword(env: SeedGuardEnv): string {
    const customPassword = env.SEED_PASSWORD;
    if (customPassword && /[\r\n]/.test(customPassword)) {
        throw new Error(
            'ABBRUCH: SEED_PASSWORD darf keine Zeilenumbrüche (CR/LF) enthalten.',
        );
    }

    if (env.APP_ENV === 'staging') {
        if (
            !customPassword ||
            customPassword.trim().length < MIN_STAGING_SEED_PASSWORD_LENGTH
        ) {
            throw new Error(
                `ABBRUCH: Für APP_ENV="staging" muss SEED_PASSWORD mit mindestens ${MIN_STAGING_SEED_PASSWORD_LENGTH} Zeichen gesetzt sein (z. B. über GitHub Secret STAGING_SEED_PASSWORD).`,
            );
        }
        const normalizedDev = DEV_SEED_PASSWORD.normalize('NFKC');
        if (
            customPassword.normalize('NFKC') === normalizedDev ||
            customPassword.trim().normalize('NFKC') === normalizedDev
        ) {
            throw new Error(
                'ABBRUCH: Für APP_ENV="staging" darf nicht das öffentliche lokale Demo-Passwort aus README.md verwendet werden.',
            );
        }
        return customPassword;
    }

    if (customPassword && customPassword.length > 0) {
        if (customPassword.trim().length < 8) {
            throw new Error(
                'ABBRUCH: Benutzerdefiniertes SEED_PASSWORD muss mindestens 8 Zeichen lang sein.',
            );
        }
        return customPassword;
    }

    return DEV_SEED_PASSWORD;
}

interface SeedMemberSpec {
    id: string;
    memberNumber: string | null;
    status: MemberStatus;
    firstName: string;
    lastName: string;
    nameTag: string | null;
    voiceGroup: VoiceGroup;
    email: string;
    phone: string;
    address: string;
    birthday: string;
    chocolateWish: string;
    photoConsent: boolean;
    tariff: Tariff;
    paymentInterval: 'yearly' | 'half_yearly' | 'quarterly' | 'monthly' | 'none';
    joinedAt: string | null;
    leftAt?: string | null;
    scarfIssued?: boolean;
    folderIssued?: boolean;
    accountRole?: UserRole;
    accountKey?: string;
}

function deterministicUuid(index: number): string {
    const hex = index.toString(16).padStart(12, '0');
    return `00000000-0000-4000-8000-${hex}`;
}

function formatDateIso(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Erzeugt eine Serie von Donnerstagen rund um das heutige Datum (4 vergangen, 4 kommend).
 */
function buildThursdaySchedule(referenceDate: Date): {
    dateIso: string;
    isPast: boolean;
    opensAt: Date;
    closesAt: Date;
}[] {
    const base = new Date(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate(),
    );
    const dayOfWeek = base.getDay(); // 0=So, 4=Do
    const daysUntilThursday = (4 - dayOfWeek + 7) % 7;
    const nextThursday = new Date(base);
    nextThursday.setDate(base.getDate() + daysUntilThursday);

    const offsets = [-4, -3, -2, -1, 0, 1, 2, 3];
    return offsets.map((weekOffset) => {
        const d = new Date(nextThursday);
        d.setDate(nextThursday.getDate() + weekOffset * 7);
        const opensAt = new Date(
            d.getFullYear(),
            d.getMonth(),
            d.getDate(),
            18,
            15,
            0,
        );
        const closesAt = new Date(
            d.getFullYear(),
            d.getMonth(),
            d.getDate(),
            21,
            30,
            0,
        );
        return {
            dateIso: formatDateIso(d),
            isPast: weekOffset < 0,
            opensAt,
            closesAt,
        };
    });
}

const FANTASY_MEMBERS: SeedMemberSpec[] = [
    // --- 3 Login-Demo-Accounts (immer *.example.test!) ---
    {
        id: deterministicUuid(1),
        memberNumber: 'M-001',
        status: 'active',
        firstName: 'Clara',
        lastName: 'Klangwerk',
        nameTag: 'Clara',
        voiceGroup: 'Sopran 1',
        email: 'admin@example.test',
        phone: '+49 151 0000 0101',
        address: 'Fantasieweg 1, 04109 Leipzig',
        birthday: '1988-03-14',
        chocolateWish: 'Zartbitter 70% mit Meersalz',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2019-09-05',
        scarfIssued: true,
        folderIssued: true,
        accountRole: 'admin',
    },
    {
        id: deterministicUuid(2),
        memberNumber: 'M-002',
        status: 'active',
        firstName: 'Henrik',
        lastName: 'Notenblatt',
        nameTag: 'Henrik',
        voiceGroup: 'Tenor 1',
        email: 'vorstand@example.test',
        phone: '+49 151 0000 0102',
        address: 'Probenstraße 12, 04229 Leipzig',
        birthday: '1984-07-22',
        chocolateWish: 'Vollmilch Haselnuss',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'half_yearly',
        joinedAt: '2020-02-06',
        scarfIssued: true,
        folderIssued: true,
        accountRole: 'board',
    },
    {
        id: deterministicUuid(3),
        memberNumber: 'M-003',
        status: 'active',
        firstName: 'Mira',
        lastName: 'Tonleiter',
        nameTag: 'Mira',
        voiceGroup: 'Alt 1',
        email: 'mitglied@example.test',
        phone: '+49 151 0000 0103',
        address: 'Harmonieallee 8, 04177 Leipzig',
        birthday: '1995-11-03',
        chocolateWish: 'Weiße Schokolade Mandel',
        photoConsent: true,
        tariff: 'reduced',
        paymentInterval: 'quarterly',
        joinedAt: '2023-04-13',
        scarfIssued: true,
        folderIssued: true,
        accountRole: 'member',
    },

    // --- Weitere fiktive Chormitglieder in allen 8 Stimmgruppen ---
    {
        id: deterministicUuid(4),
        memberNumber: 'M-004',
        status: 'active',
        firstName: 'Johanna',
        lastName: 'Silberklang',
        nameTag: 'Hanna',
        voiceGroup: 'Sopran 1',
        email: 'johanna.silberklang@example.test',
        phone: '+49 151 0000 0104',
        address: 'Ahornplatz 4, 04105 Leipzig',
        birthday: '1991-01-19',
        chocolateWish: 'Nougat',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2021-05-06',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(5),
        memberNumber: 'M-005',
        status: 'active',
        firstName: 'Tabea',
        lastName: 'Morgenstern',
        nameTag: 'Tabea',
        voiceGroup: 'Sopran 1',
        email: 'tabea.morgenstern@example.test',
        phone: '+49 151 0000 0105',
        address: 'Lindenring 19, 04177 Leipzig',
        birthday: '1997-06-08',
        chocolateWish: 'Himbeer-Zartbitter',
        photoConsent: false,
        tariff: 'reduced',
        paymentInterval: 'yearly',
        joinedAt: '2024-01-18',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(6),
        memberNumber: 'M-006',
        status: 'active',
        firstName: 'Annelie',
        lastName: 'Sommerfeld',
        nameTag: 'Anne',
        voiceGroup: 'Sopran 2',
        email: 'annelie.sommerfeld@example.test',
        phone: '+49 151 0000 0106',
        address: 'Buchenweg 7, 04275 Leipzig',
        birthday: '1986-04-27',
        chocolateWish: 'Karamell-Meersalz',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2018-10-11',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(7),
        memberNumber: 'M-007',
        status: 'active',
        firstName: 'Leonie',
        lastName: 'Vogelgesang',
        nameTag: 'Leo',
        voiceGroup: 'Sopran 2',
        email: 'leonie.vogelgesang@example.test',
        phone: '+49 151 0000 0107',
        address: 'Kanalgasse 23, 04229 Leipzig',
        birthday: '1993-09-12',
        chocolateWish: 'Marzipan',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'half_yearly',
        joinedAt: '2022-03-10',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(8),
        memberNumber: 'M-008',
        status: 'active',
        firstName: 'Katrin',
        lastName: 'Wellenreiter',
        nameTag: 'Katrin',
        voiceGroup: 'Sopran 2',
        email: 'katrin.wellenreiter@example.test',
        phone: '+49 151 0000 0108',
        address: 'Parkstraße 5, 04107 Leipzig',
        birthday: '1982-12-28',
        chocolateWish: 'Orange-Zartbitter',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2017-06-01',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(9),
        memberNumber: 'M-009',
        status: 'active',
        firstName: 'Friederike',
        lastName: 'Abendrot',
        nameTag: 'Rike',
        voiceGroup: 'Alt 1',
        email: 'friederike.abendrot@example.test',
        phone: '+49 151 0000 0109',
        address: 'Steinstraße 44, 04275 Leipzig',
        birthday: '1989-02-11',
        chocolateWish: 'Pfefferminz',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2020-09-17',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(10),
        memberNumber: 'M-010',
        status: 'active',
        firstName: 'Sabine',
        lastName: 'Sternberg',
        nameTag: 'Bine',
        voiceGroup: 'Alt 1',
        email: 'sabine.sternberg@example.test',
        phone: '+49 151 0000 0110',
        address: 'Gartenweg 11, 04315 Leipzig',
        birthday: '1979-08-05',
        chocolateWish: 'Vollmilch Traube-Nuss',
        photoConsent: false,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2016-01-14',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(11),
        memberNumber: 'M-011',
        status: 'active',
        firstName: 'Marlene',
        lastName: 'Taktgefühl',
        nameTag: 'Marlene',
        voiceGroup: 'Alt 2',
        email: 'marlene.taktgefuehl@example.test',
        phone: '+49 151 0000 0111',
        address: 'Elsterblick 3, 04109 Leipzig',
        birthday: '1990-05-30',
        chocolateWish: 'Vegane Haselnuss',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'half_yearly',
        joinedAt: '2021-11-04',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(12),
        memberNumber: 'M-012',
        status: 'active',
        firstName: 'Nora',
        lastName: 'Klangfarbe',
        nameTag: 'Nora',
        voiceGroup: 'Alt 2',
        email: 'nora.klangfarbe@example.test',
        phone: '+49 151 0000 0112',
        address: 'Wiesenstraße 18, 04277 Leipzig',
        birthday: '1994-10-16',
        chocolateWish: 'Pistazie',
        photoConsent: true,
        tariff: 'reduced',
        paymentInterval: 'monthly',
        joinedAt: '2023-09-07',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(13),
        memberNumber: 'M-013',
        status: 'active',
        firstName: 'Ulrike',
        lastName: 'Blütenhain',
        nameTag: 'Ulli',
        voiceGroup: 'Alt 2',
        email: 'ulrike.bluetenhain@example.test',
        phone: '+49 151 0000 0113',
        address: 'Südring 29, 04279 Leipzig',
        birthday: '1977-03-02',
        chocolateWish: 'Zartbitter 85%',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2015-04-09',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(14),
        memberNumber: 'M-014',
        status: 'active',
        firstName: 'Lukas',
        lastName: 'Akkord',
        nameTag: 'Lukas',
        voiceGroup: 'Tenor 1',
        email: 'lukas.akkord@example.test',
        phone: '+49 151 0000 0114',
        address: 'Mühlenstraße 14, 04177 Leipzig',
        birthday: '1992-07-04',
        chocolateWish: 'Espresso-Schokolade',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2021-01-21',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(15),
        memberNumber: 'M-015',
        status: 'active',
        firstName: 'Jonas',
        lastName: 'Pfeifer',
        nameTag: 'Jonas',
        voiceGroup: 'Tenor 1',
        email: 'jonas.pfeifer@example.test',
        phone: '+49 151 0000 0115',
        address: 'Nordplatz 9, 04105 Leipzig',
        birthday: '1999-12-01',
        chocolateWish: 'Keks-Vollmilch',
        photoConsent: true,
        tariff: 'reduced',
        paymentInterval: 'yearly',
        joinedAt: '2024-03-07',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(16),
        memberNumber: 'M-016',
        status: 'active',
        firstName: 'Matthias',
        lastName: 'Dreiklang',
        nameTag: 'Matze',
        voiceGroup: 'Tenor 2',
        email: 'matthias.dreiklang@example.test',
        phone: '+49 151 0000 0116',
        address: 'Rosenweg 21, 04317 Leipzig',
        birthday: '1985-05-15',
        chocolateWish: 'Chili-Zartbitter',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'half_yearly',
        joinedAt: '2019-02-14',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(17),
        memberNumber: 'M-017',
        status: 'active',
        firstName: 'Tobias',
        lastName: 'Feldmann',
        nameTag: 'Tobi',
        voiceGroup: 'Tenor 2',
        email: 'tobias.feldmann@example.test',
        phone: '+49 151 0000 0117',
        address: 'Brückenstraße 6, 04229 Leipzig',
        birthday: '1987-09-23',
        chocolateWish: 'Erdnuss-Karamell',
        photoConsent: false,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2022-08-18',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(18),
        memberNumber: 'M-018',
        status: 'active',
        firstName: 'Philipp',
        lastName: 'Kanon',
        nameTag: 'Phil',
        voiceGroup: 'Bass 1',
        email: 'philipp.kanon@example.test',
        phone: '+49 151 0000 0118',
        address: 'Waldstraße 33, 04105 Leipzig',
        birthday: '1983-06-19',
        chocolateWish: 'Mandelsplitter',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2018-04-12',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(19),
        memberNumber: 'M-019',
        status: 'active',
        firstName: 'Felix',
        lastName: 'Grundton',
        nameTag: 'Felix',
        voiceGroup: 'Bass 1',
        email: 'felix.grundton@example.test',
        phone: '+49 151 0000 0119',
        address: 'Uferstraße 16, 04109 Leipzig',
        birthday: '1996-02-24',
        chocolateWish: 'Vollmilch Pur',
        photoConsent: true,
        tariff: 'reduced',
        paymentInterval: 'quarterly',
        joinedAt: '2023-10-05',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(20),
        memberNumber: 'M-020',
        status: 'active',
        firstName: 'Stefan',
        lastName: 'Tiefton',
        nameTag: 'Stefan',
        voiceGroup: 'Bass 2',
        email: 'stefan.tiefton@example.test',
        phone: '+49 151 0000 0120',
        address: 'Lindenallee 50, 04229 Leipzig',
        birthday: '1976-11-11',
        chocolateWish: 'Rum-Traube-Nuss',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'yearly',
        joinedAt: '2014-09-04',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(21),
        memberNumber: 'M-021',
        status: 'active',
        firstName: 'Moritz',
        lastName: 'Kontrapunkt',
        nameTag: 'Mo',
        voiceGroup: 'Bass 2',
        email: 'moritz.kontrapunkt@example.test',
        phone: '+49 151 0000 0121',
        address: 'Kastaniengasse 2, 04275 Leipzig',
        birthday: '1991-08-29',
        chocolateWish: 'Salzbrezel-Schokolade',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'half_yearly',
        joinedAt: '2020-11-12',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(22),
        memberNumber: 'M-022',
        status: 'active',
        firstName: 'Kerstin',
        lastName: 'Taktstock',
        nameTag: 'Kerstin',
        voiceGroup: 'Chorleitung',
        email: 'chorleitung@example.test',
        phone: '+49 151 0000 0122',
        address: 'Musikring 1, 04109 Leipzig',
        birthday: '1981-04-03',
        chocolateWish: 'Edelbitter Himbeere',
        photoConsent: true,
        tariff: 'exempt',
        paymentInterval: 'none',
        joinedAt: '2016-09-01',
        scarfIssued: false,
        folderIssued: true,
        accountRole: 'board',
        accountKey: 'choir_director',
    },
    {
        id: deterministicUuid(23),
        memberNumber: 'M-023',
        status: 'passive',
        firstName: 'Doris',
        lastName: 'Pausenzeichen',
        nameTag: 'Doris',
        voiceGroup: 'Passiv / Keine',
        email: 'doris.pausenzeichen@example.test',
        phone: '+49 151 0000 0123',
        address: 'Seeblick 15, 04249 Leipzig',
        birthday: '1974-01-25',
        chocolateWish: 'Edelmarzipan',
        photoConsent: false,
        tariff: 'reduced',
        paymentInterval: 'yearly',
        joinedAt: '2015-03-19',
        scarfIssued: true,
        folderIssued: false,
    },
    {
        id: deterministicUuid(24),
        memberNumber: 'M-024',
        status: 'paused',
        firstName: 'Bastian',
        lastName: 'Fermate',
        nameTag: 'Basti',
        voiceGroup: 'Bass 1',
        email: 'bastian.fermate@example.test',
        phone: '+49 151 0000 0124',
        address: 'Teichstraße 8, 04318 Leipzig',
        birthday: '1988-10-07',
        chocolateWish: 'Joghurt-Erdbeer',
        photoConsent: true,
        tariff: 'exempt',
        paymentInterval: 'none',
        joinedAt: '2019-06-13',
        scarfIssued: true,
        folderIssued: true,
    },
    {
        id: deterministicUuid(25),
        memberNumber: 'M-025',
        status: 'left',
        firstName: 'Elena',
        lastName: 'Abschiedslied',
        nameTag: 'Elena',
        voiceGroup: 'Sopran 2',
        email: 'elena.abschied@example.test',
        phone: '+49 151 0000 0125',
        address: 'Alte Straße 99, 04155 Leipzig',
        birthday: '1990-07-17',
        chocolateWish: 'Vollmilch',
        photoConsent: false,
        tariff: 'exempt',
        paymentInterval: 'none',
        joinedAt: '2018-02-01',
        leftAt: '2025-12-31',
        scarfIssued: false,
        folderIssued: false,
    },

    // --- 3 Schnupperer (ohne M-XXX Nummer) ---
    {
        id: deterministicUuid(101),
        memberNumber: null,
        status: 'trial',
        firstName: 'Svenja',
        lastName: 'Neuklang',
        nameTag: 'Svenja',
        voiceGroup: 'Sopran 1',
        email: 'schnupper1@example.test',
        phone: '+49 151 0000 0201',
        address: 'Testgasse 1, 04109 Leipzig',
        birthday: '1998-05-12',
        chocolateWish: 'Vollmilch',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'none',
        joinedAt: null,
    },
    {
        id: deterministicUuid(102),
        memberNumber: null,
        status: 'trial',
        firstName: 'David',
        lastName: 'Probestimme',
        nameTag: 'David',
        voiceGroup: 'Tenor 2',
        email: 'schnupper2@example.test',
        phone: '+49 151 0000 0202',
        address: 'Testgasse 2, 04229 Leipzig',
        birthday: '1994-09-30',
        chocolateWish: 'Zartbitter',
        photoConsent: true,
        tariff: 'reduced',
        paymentInterval: 'none',
        joinedAt: null,
    },
    {
        id: deterministicUuid(103),
        memberNumber: null,
        status: 'trial_form_open',
        firstName: 'Greta',
        lastName: 'Einstieg',
        nameTag: 'Greta',
        voiceGroup: 'Alt 1',
        email: 'schnupper3@example.test',
        phone: '+49 151 0000 0203',
        address: 'Testgasse 3, 04275 Leipzig',
        birthday: '1992-03-21',
        chocolateWish: 'Nougat',
        photoConsent: true,
        tariff: 'full',
        paymentInterval: 'none',
        joinedAt: null,
    },
];

export interface SeedResult {
    membersCount: number;
    trialsCount: number;
    usersCount: number;
    rehearsalsCount: number;
    demoPassword: string;
    sampleInviteToken: string | null;
}

export async function seedDatabase(
    db: BetterSQLite3Database<typeof schema>,
    now = new Date(),
    options: SeedDatabaseOptions = {},
): Promise<SeedResult> {
    const seedPassword = options.seedPassword ?? DEV_SEED_PASSWORD;
    const inviteToken =
        options.inviteToken === undefined
            ? DEV_INVITE_TOKEN
            : options.inviteToken;
    // 1. Bestehende Testdaten in FK-sicherer Reihenfolge leeren
    db.delete(rateLimitBuckets).run();
    db.delete(appErrorLogs).run();
    db.delete(auditLogs).run();
    db.delete(newsComments).run();
    db.delete(newsAttachments).run();
    db.delete(newsPosts).run();
    db.delete(birthdayGifts).run();
    db.delete(duesPayments).run();
    db.delete(duesAssessments).run();
    db.delete(duesSettings).run();
    db.delete(rehearsalAttendance).run();
    db.delete(rehearsals).run();
    db.delete(memberStatusHistory).run();
    db.delete(invitations).run();
    db.delete(session).run();
    db.delete(account).run();
    db.delete(verification).run();
    db.delete(user).run();
    db.delete(members).run();

    // 2. Fantasie-Mitglieder einfügen
    for (const m of FANTASY_MEMBERS) {
        db.insert(members)
            .values({
                id: m.id,
                memberNumber: m.memberNumber,
                status: m.status,
                firstName: m.firstName,
                lastName: m.lastName,
                nameTag: m.nameTag,
                voiceGroup: m.voiceGroup,
                email: m.email,
                phone: m.phone,
                address: m.address,
                birthday: m.birthday,
                chocolateWish: m.chocolateWish,
                photoConsent: m.photoConsent,
                tariff: m.tariff,
                paymentInterval: m.paymentInterval,
                joinedAt: m.joinedAt,
                leftAt: m.leftAt ?? null,
                scarfIssued: m.scarfIssued ?? false,
                folderIssued: m.folderIssued ?? false,
                createdAt: now,
                updatedAt: now,
            })
            .run();

        db.insert(memberStatusHistory)
            .values({
                id: crypto.randomUUID(),
                memberId: m.id,
                fromStatus: null,
                toStatus: m.status,
                effectiveDate: m.joinedAt ?? formatDateIso(now),
                reason: 'Initialer Seed-Eintrag (Fantasiedaten)',
                createdAt: now,
            })
            .run();
    }

    // 3. Login-Accounts für admin@, vorstand@, mitglied@ (mit echtem Better-Auth-Passwort-Hash)
    const passwordHash = await hashPassword(seedPassword);
    const accountSpecs = FANTASY_MEMBERS.filter((m) => m.accountRole);
    let adminUserId: string | null = null;

    for (const m of accountSpecs) {
        const key = m.accountKey ?? m.accountRole!;
        const userId = `user-${key}`;
        if (m.accountRole === 'admin') {
            adminUserId = userId;
        }

        db.insert(user)
            .values({
                id: userId,
                name: `${m.firstName} ${m.lastName}`,
                email: m.email,
                emailVerified: true,
                role: m.accountRole!,
                memberId: m.id,
                banned: false,
                createdAt: now,
                updatedAt: now,
            })
            .run();

        db.insert(account)
            .values({
                id: `acc-${key}`,
                accountId: userId,
                providerId: 'credential',
                userId,
                password: passwordHash,
                createdAt: now,
                updatedAt: now,
            })
            .run();
    }

    // 4. Beispiel-Einladungslink für ein aktives Mitglied ohne Account (Johanna M-004, lokal only)
    if (inviteToken !== null) {
        const inviteTokenHash = await sha256Hex(inviteToken);
        db.insert(invitations)
            .values({
                id: deterministicUuid(900),
                tokenHash: inviteTokenHash,
                email: 'johanna.silberklang@example.test',
                memberId: deterministicUuid(4),
                role: 'member',
                invitedByUserId: adminUserId,
                expiresAt: new Date(now.getTime() + 1000 * 60 * 60 * 24 * 14),
                createdAt: now,
            })
            .run();
    }

    // 5. Beispiel-Donnerstagsproben (4 vergangen, 4 kommend) + Anwesenheiten
    const thursdays = buildThursdaySchedule(now);
    const rehearsalIds: { id: string; isPast: boolean; idx: number }[] = [];

    thursdays.forEach((slot, idx) => {
        const rehearsalId = deterministicUuid(500 + idx);
        rehearsalIds.push({ id: rehearsalId, isPast: slot.isPast, idx });

        db.insert(rehearsals)
            .values({
                id: rehearsalId,
                rehearsalDate: slot.dateIso,
                startTime: '19:00',
                endTime: '21:00',
                title:
                    idx === 4
                        ? 'Donnerstagsprobe – Konzertvorbereitung'
                        : 'Donnerstagsprobe',
                location: 'Gemeindesaal Leipzig-Zentrum (Beispielort)',
                status: slot.isPast ? 'completed' : 'scheduled',
                qrToken: `qr-chorisma-${slot.dateIso}-${String(idx + 1).padStart(2, '0')}abcdef`,
                checkinOpensAt: slot.opensAt,
                checkinClosesAt: slot.closesAt,
                notes:
                    idx === 4
                        ? 'Bitte Notenmappe und Bleistift mitbringen.'
                        : null,
                createdAt: now,
                updatedAt: now,
            })
            .run();
    });

    // Vergangene Proben: Anwesenheiten + Schnupper-Besuche (1.-3. Probe)
    const activeMembers = FANTASY_MEMBERS.filter((m) => m.status === 'active');
    const trialMembers = FANTASY_MEMBERS.filter(
        (m) => m.status === 'trial' || m.status === 'trial_form_open',
    );

    for (const r of rehearsalIds.filter((item) => item.isPast)) {
        for (let i = 0; i < activeMembers.length; i++) {
            const member = activeMembers[i]!;
            // Mitglied 17 fehlt 4x in Folge unentschuldigt -> Testdaten für Fehlzeiten-Radar
            if (member.memberNumber === 'M-017') continue;

            const isExcused = (i + r.idx) % 7 === 0;
            db.insert(rehearsalAttendance)
                .values({
                    id: crypto.randomUUID(),
                    rehearsalId: r.id,
                    memberId: member.id,
                    rsvpStatus: isExcused ? 'excused' : 'attending',
                    rsvpNote: isExcused ? 'Beruflich verhindert' : null,
                    rsvpUpdatedAt: now,
                    checkedInAt: isExcused ? null : now,
                    checkinMethod: isExcused ? null : 'qr',
                    createdAt: now,
                    updatedAt: now,
                })
                .run();
        }

        // Schnupperer: Svenja (1 Probe), David (2 Proben), Greta (3 Proben)
        if (r.idx === 3 && trialMembers[0]) {
            db.insert(rehearsalAttendance)
                .values({
                    id: crypto.randomUUID(),
                    rehearsalId: r.id,
                    memberId: trialMembers[0].id,
                    rsvpStatus: 'attending',
                    checkedInAt: now,
                    checkinMethod: 'manual',
                    createdAt: now,
                    updatedAt: now,
                })
                .run();
        }
        if (r.idx >= 2 && trialMembers[1]) {
            db.insert(rehearsalAttendance)
                .values({
                    id: crypto.randomUUID(),
                    rehearsalId: r.id,
                    memberId: trialMembers[1].id,
                    rsvpStatus: 'attending',
                    checkedInAt: now,
                    checkinMethod: 'manual',
                    createdAt: now,
                    updatedAt: now,
                })
                .run();
        }
        if (r.idx >= 1 && trialMembers[2]) {
            db.insert(rehearsalAttendance)
                .values({
                    id: crypto.randomUUID(),
                    rehearsalId: r.id,
                    memberId: trialMembers[2].id,
                    rsvpStatus: 'attending',
                    checkedInAt: now,
                    checkinMethod: 'manual',
                    createdAt: now,
                    updatedAt: now,
                })
                .run();
        }
    }

    // Nächste kommende Probe: Beispiel-RSVPs
    const nextRehearsal = rehearsalIds.find((r) => !r.isPast);
    if (nextRehearsal) {
        db.insert(rehearsalAttendance)
            .values({
                id: crypto.randomUUID(),
                rehearsalId: nextRehearsal.id,
                memberId: deterministicUuid(1),
                rsvpStatus: 'attending',
                rsvpUpdatedAt: now,
                createdAt: now,
                updatedAt: now,
            })
            .run();

        db.insert(rehearsalAttendance)
            .values({
                id: crypto.randomUUID(),
                rehearsalId: nextRehearsal.id,
                memberId: deterministicUuid(2),
                rsvpStatus: 'attending',
                rsvpUpdatedAt: now,
                createdAt: now,
                updatedAt: now,
            })
            .run();
    }

    // 6. Beitragssätze & Beiträge (immer in Cent!)
    const currentYear = now.getFullYear();
    const nextYear = currentYear + 1;

    db.insert(duesSettings)
        .values([
            {
                year: currentYear,
                fullAmountCents: 18000, // 180,00 €
                reducedAmountCents: 12000, // 120,00 €
                passiveAmountCents: 6000, // 60,00 €
                notes: `Beitragssätze ${currentYear} (Fantasiedaten)`,
                createdAt: now,
                updatedAt: now,
            },
            {
                year: nextYear,
                fullAmountCents: 20000, // 200,00 €
                reducedAmountCents: 13000, // 130,00 €
                passiveAmountCents: 6000, // 60,00 €
                notes: `Geplante Beitragssätze ${nextYear}`,
                createdAt: now,
                updatedAt: now,
            },
        ])
        .run();

    for (let i = 0; i < FANTASY_MEMBERS.length; i++) {
        const m = FANTASY_MEMBERS[i]!;
        if (m.status !== 'active' && m.status !== 'passive') continue;

        let amountDueCents = 0;
        if (m.tariff === 'exempt') {
            amountDueCents = 0;
        } else if (m.status === 'passive') {
            amountDueCents = 6000;
        } else if (m.tariff === 'reduced') {
            amountDueCents = 12000;
        } else {
            amountDueCents = 18000;
        }

        const assessmentId = deterministicUuid(700 + i);
        db.insert(duesAssessments)
            .values({
                id: assessmentId,
                memberId: m.id,
                year: currentYear,
                tariff: m.tariff,
                amountDueCents,
                createdAt: now,
                updatedAt: now,
            })
            .run();

        if (amountDueCents > 0) {
            if (i % 3 === 0) {
                // Vollständig bezahlt
                db.insert(duesPayments)
                    .values({
                        id: crypto.randomUUID(),
                        assessmentId,
                        memberId: m.id,
                        year: currentYear,
                        amountCents: amountDueCents,
                        paidAt: `${currentYear}-01-20`,
                        method: 'bank_transfer',
                        reference: `Beitrag ${currentYear} ${m.memberNumber}`,
                        recordedByUserId: adminUserId,
                        createdAt: now,
                    })
                    .run();
            } else if (i % 3 === 1 || m.email === 'mitglied@example.test') {
                // Teilzahlung (Halbjahresrate)
                db.insert(duesPayments)
                    .values({
                        id: crypto.randomUUID(),
                        assessmentId,
                        memberId: m.id,
                        year: currentYear,
                        amountCents: Math.floor(amountDueCents / 2),
                        paidAt: `${currentYear}-02-15`,
                        method: 'bank_transfer',
                        reference: `1. Rate ${currentYear} ${m.memberNumber}`,
                        recordedByUserId: adminUserId,
                        createdAt: now,
                    })
                    .run();
            }
        }
    }

    // 7. Geburtstagsliste (Schokoladen-Checkliste)
    db.insert(birthdayGifts)
        .values([
            {
                id: crypto.randomUUID(),
                memberId: deterministicUuid(1),
                year: currentYear,
                bought: true,
                boughtAt: `${currentYear}-03-10`,
                handedOver: true,
                handedOverAt: `${currentYear}-03-14`,
                updatedAt: now,
            },
            {
                id: crypto.randomUUID(),
                memberId: deterministicUuid(3),
                year: currentYear,
                bought: true,
                boughtAt: `${currentYear}-11-01`,
                handedOver: false,
                updatedAt: now,
            },
        ])
        .run();

    // 8. Beispiel-Newsfeed-Beiträge (Phase 2)
    db.insert(newsPosts)
        .values([
            {
                id: deterministicUuid(801),
                title: 'Willkommen im neuen CHORisma-Newsfeed!',
                contentMarkdown: [
                    'Liebe Chormitglieder,',
                    '',
                    'ab sofort findet ihr alle wichtigen **Probeninfos, Konzertprogramme und Vereins-News** direkt hier auf der Startseite.',
                    '',
                    '### Was ist neu?',
                    '- **Alles an einem Ort:** Wichtige Ankündigungen erscheinen oben angepinnt.',
                    '- **PDF-Anhänge:** Konzertprogramme, Abläufe und Notenblätter lassen sich direkt geschützt in der App öffnen.',
                    '- **Direkte Abmeldung:** Euer Proben-Status und Beitragsstand bleiben weiterhin direkt im Blick.',
                    '',
                    'Bei Fragen antwortet wie gewohnt per E-Mail an den Vorstand (`chorisma2000@gmail.com`).',
                ].join('\n'),
                category: 'general',
                pinned: true,
                authorUserId: 'user-board',
                authorName: 'Henrik Notenblatt',
                publishedAt: new Date(now.getTime() - 1000 * 60 * 60 * 6),
                createdAt: now,
                updatedAt: now,
            },
            {
                id: deterministicUuid(802),
                title: 'Probenfokus am Donnerstag: Sommerkonzert-Repertoire',
                contentMarkdown: [
                    'Hallo zusammen,',
                    '',
                    'am kommenden Donnerstag arbeiten wir intensiv an den Übergängen im zweiten Konzertteil:',
                    '',
                    '1. Einsingen & Atemstütze (19:00 Uhr pünktlich)',
                    '2. Durchlauf *A-cappella-Set* (Stimmen bitte vorher noch einmal anhören)',
                    '3. Feinschliff Dynamik in den Takten 42–68',
                    '',
                    'Bitte vergesst Bleistift und Wasserflasche nicht!',
                ].join('\n'),
                category: 'rehearsal',
                pinned: false,
                authorUserId: 'user-choir_director',
                authorName: 'Kerstin Taktstock',
                publishedAt: new Date(now.getTime() - 1000 * 60 * 60 * 24 * 2),
                createdAt: now,
                updatedAt: now,
            },
            {
                id: deterministicUuid(803),
                title: 'Save the Date: Sommerkonzert & anschließendes Beisammensein',
                contentMarkdown: [
                    'Unser nächstes großes Konzert steht vor der Tür! Der genaue Ablaufplan für Einsingen, Stellprobe und Einlass wird in Kürze als PDF hier angehängt.',
                    '',
                    '> Tipp: Gebt Freunden und Familie gerne schon den Termin weiter.',
                ].join('\n'),
                category: 'concert',
                pinned: false,
                authorUserId: 'user-admin',
                authorName: 'Clara Klangwerk',
                publishedAt: new Date(now.getTime() - 1000 * 60 * 60 * 24 * 5),
                createdAt: now,
                updatedAt: now,
            },
        ])
        .run();

    // 8b. Beispiel-Kommentare im News-Forum (Phase 2.5)
    db.insert(newsComments)
        .values([
            {
                id: deterministicUuid(821),
                postId: deterministicUuid(801),
                authorUserId: 'user-member',
                authorName: 'Mira Tonleiter',
                body: 'Mega übersichtlich! Freue mich riesig, dass die Infos und PDFs jetzt alle an einem Ort sind.',
                createdAt: new Date(now.getTime() - 1000 * 60 * 60 * 4),
                updatedAt: new Date(now.getTime() - 1000 * 60 * 60 * 4),
            },
            {
                id: deterministicUuid(822),
                postId: deterministicUuid(802),
                authorUserId: 'user-board',
                authorName: 'Henrik Notenblatt',
                body: 'Danke Kerstin! Ich bringe am Donnerstag auch Ersatz-Bleistifte für alle mit.',
                createdAt: new Date(now.getTime() - 1000 * 60 * 60 * 18),
                updatedAt: new Date(now.getTime() - 1000 * 60 * 60 * 18),
            },
        ])
        .run();

    // 9. Initialer Audit-Log-Eintrag (Beispiel)
    db.insert(auditLogs)
        .values({
            id: deterministicUuid(850),
            actorUserId: adminUserId,
            actorEmail: 'admin@example.test',
            actorRole: 'admin',
            action: 'system.seed_initialized',
            targetType: 'system',
            targetId: null,
            summary: 'Fantasiedaten-Seed für lokale/staging Umgebung initialisiert',
            createdAt: now,
        })
        .run();

    return {
        membersCount: FANTASY_MEMBERS.filter((m) => m.memberNumber !== null)
            .length,
        trialsCount: trialMembers.length,
        usersCount: accountSpecs.length,
        rehearsalsCount: rehearsalIds.length,
        demoPassword:
            seedPassword === DEV_SEED_PASSWORD
                ? DEV_SEED_PASSWORD
                : '(benutzerdefiniertes SEED_PASSWORD)',
        sampleInviteToken: inviteToken,
    };
}

function findLocalD1SqlitePath(): string {
    if (process.env.LOCAL_D1_SQLITE_PATH) {
        return path.resolve(process.env.LOCAL_D1_SQLITE_PATH);
    }

    const __filename = fileURLToPath(import.meta.url);
    const apiRoot = path.resolve(path.dirname(__filename), '../..');
    const d1Dir = path.join(
        apiRoot,
        '.wrangler',
        'state',
        'v3',
        'd1',
        'miniflare-D1DatabaseObject',
    );

    if (!fs.existsSync(d1Dir)) {
        throw new Error(
            `Lokale D1-Datenbank nicht gefunden unter ${d1Dir}. Bitte zuerst "pnpm db:migrate:local" ausführen.`,
        );
    }

    const sqliteFiles = fs
        .readdirSync(d1Dir)
        .filter((f) => f.endsWith('.sqlite'))
        .map((f) => path.join(d1Dir, f));

    for (const candidate of sqliteFiles) {
        const probe = new Database(candidate, { readonly: true });
        try {
            const row = probe
                .prepare(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='members'",
                )
                .get();
            if (row) {
                return candidate;
            }
        } finally {
            probe.close();
        }
    }

    throw new Error(
        `Keine migrierte D1-SQLite-Datei mit Tabelle "members" in ${d1Dir} gefunden. Bitte zuerst "pnpm db:migrate:local" ausführen.`,
    );
}

async function runCli(): Promise<void> {
    const env = {
        APP_ENV: process.env.APP_ENV,
        ALLOW_SEED: process.env.ALLOW_SEED,
        SEED_PASSWORD: process.env.SEED_PASSWORD,
    };
    assertSeedAllowed(env);
    const seedPassword = resolveSeedPassword(env);
    // In Staging keine statische Beispiel-Einladung anlegen (Einladungen über /board/members erzeugen)
    const inviteToken = env.APP_ENV === 'staging' ? null : DEV_INVITE_TOKEN;

    const sqlitePath = findLocalD1SqlitePath();
    const sqlite = new Database(sqlitePath);
    sqlite.pragma('foreign_keys = ON');

    try {
        const db = drizzle(sqlite, { schema });
        const result = await seedDatabase(db, new Date(), {
            seedPassword,
            inviteToken,
        });
        console.log('CHORisma Leipzig – Fantasiedaten-Seed erfolgreich!');
        console.log(`  SQLite-Datei : ${sqlitePath}`);
        console.log(`  Mitglieder   : ${result.membersCount} (alle 8 Stimmgruppen + Chorleitung/Passiv/Archiv)`);
        console.log(`  Schnupperer  : ${result.trialsCount}`);
        console.log(`  Proben       : ${result.rehearsalsCount} (Donnerstagsproben)`);
        console.log(`  Login-Konten : ${result.usersCount} (Passwort: ${result.demoPassword})`);
        console.log('    - admin@example.test        (admin)');
        console.log('    - vorstand@example.test     (board / Vereinsleitung)');
        console.log('    - chorleitung@example.test  (board / Vereinsleitung)');
        console.log('    - mitglied@example.test     (member)');
        if (result.sampleInviteToken) {
            console.log(`  Test-Invite  : /invite?token=${result.sampleInviteToken}`);
        } else {
            console.log('  Test-Invite  : deaktiviert (neue Einladungen unter /board/members erstellen)');
        }
    } finally {
        sqlite.close();
    }
}

const isDirectExecution =
    process.argv[1] !== undefined &&
    path.resolve(process.argv[1]) ===
        path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
    runCli().catch((err) => {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    });
}
