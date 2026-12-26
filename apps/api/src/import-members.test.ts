import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import {
    buildMemberImportSql,
    detectCsvDelimiter,
    parseCsvText,
    parseGermanOrIsoDate,
    splitFullName,
} from './db/import-members.js';

function applyDrizzleMigrations(sqlite: Database.Database): void {
    const __filename = fileURLToPath(import.meta.url);
    const migrationsDir = path.resolve(path.dirname(__filename), '../drizzle');
    const sqlFiles = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

    for (const file of sqlFiles) {
        const sqlContent = fs.readFileSync(
            path.join(migrationsDir, file),
            'utf-8',
        );
        const statements = sqlContent
            .split('--> statement-breakpoint')
            .map((s) => s.trim())
            .filter(Boolean);
        for (const stmt of statements) {
            sqlite.exec(stmt);
        }
    }
}

describe('import-members (CSV-Parser, Validierung & D1-SQL-Generator)', () => {
    it('erkennt Trennzeichen (;, Tab, Komma) und parst gequotete Felder korrekt', () => {
        expect(detectCsvDelimiter('Status;"Nachname, Vorname";E-Mail\n')).toBe(';');
        expect(detectCsvDelimiter('Austrittsjahr\tNachname, Vorname\tE-Mail\n')).toBe('\t');
        expect(detectCsvDelimiter('Status,"Nachname, Vorname",E-Mail\n')).toBe(',');

        const rows = parseCsvText(
            '\uFEFFStatus;"Nachname, Vorname";Bemerkung\r\nAktiv;"Müller, Anna";"Mag ""Schoki"", sehr nett"\r\n',
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]).toEqual({
            status: 'Aktiv',
            'nachname, vorname': 'Müller, Anna',
            bemerkung: 'Mag "Schoki", sehr nett',
        });
    });

    it('validiert deutsche & ISO-Daten sowie Namensaufteilung zuverlässig', () => {
        expect(parseGermanOrIsoDate('22.01.2024')).toBe('2024-01-22');
        expect(parseGermanOrIsoDate('3.7.1983')).toBe('1983-07-03');
        expect(parseGermanOrIsoDate('2024-01-22')).toBe('2024-01-22');
        expect(parseGermanOrIsoDate('29.02.2024')).toBe('2024-02-29');
        expect(parseGermanOrIsoDate('31.02.2024')).toBeUndefined();
        expect(parseGermanOrIsoDate('ungültig')).toBeUndefined();
        expect(parseGermanOrIsoDate('')).toBeNull();

        expect(splitFullName('Mustermann, Anna Maria')).toEqual({
            firstName: 'Anna Maria',
            lastName: 'Mustermann',
            usedSpaceFallback: false,
        });
        expect(splitFullName('Max Mustermann')).toEqual({
            firstName: 'Max',
            lastName: 'Mustermann',
            usedSpaceFallback: true,
        });
    });

    it('erzeugt gültiges, in SQLite ausführbares Import-SQL inkl. Archiv, Skip-Email & Sonderfällen', () => {
        const membersCsv = [
            'Mitglieds-ID;Status;Nachname, Vorname;Register;Stimmgruppe;Tarif 2027;Zahlungsintervall;Adresse;Handy;E-Mail;Geburtstag;Alter;Eintritt;Schokolade (aktuell);Fotoerlaubnis;Datenschutzerlaubnis;Namensschild;Bemerkung',
            'M-001;Aktiv;"Admin, Bestehend";Bass;Bass 2;Vollzahler;Jährlich;Musterstr. 1;0170-1;admin@example.test;03.07.1983;43;22.01.2024;Apfel;ja;ja;;Vorstand',
            'M-002;Aktiv;"Sängerin, Clara";Sopran;Sopran 1;Ermäßigt;Quartalsweise;"Ring 5, 04109 Leipzig";0170-2;Clara.Saengerin@Example.Test;30.12.2000;25;12.09.2024;vegan dunkel;ja nach Absprache;ja;Clärchen;Beirat',
            'M-003;Passiv;"Passiv, Paul";Passiv;Passiv / Keine;Vollzahler;Halbjährlich;Weg 9;0170-3;paul@example.test;16.02.1988;38;01.10.2011;;ja;ja;;zahlendes Mitglied (passiv)',
            'M-004;Inaktiv / Pausiert;"Pausiert, Petra";Sopran;Sopran;Beitragsfrei;Keine;Allee 3;;petra@example.test;04.04.1990;36;25.08.2022;Bio-Schoki;nein;ja;;pausiert 2026',
        ].join('\n');

        const archivedCsv = [
            'Austrittsjahr\tNachname, Vorname\tAdresse\tHandy\tE-Mail\tGeburtstag\tEintritt\tAustritt',
            '2023\tAlt, Anton\tStr. 2\t0170-9\tanton@example.test\t01.01.1980\t01.05.2015\t31.12.2023',
            '2021\tWiedereintritt, Clara\tRing 5\t\tclara.saengerin@example.test\t30.12.2000\t01.01.2019\t',
        ].join('\n');

        const res = buildMemberImportSql({
            membersCsvText: membersCsv,
            archivedCsvText: archivedCsv,
            skipEmails: ['ADMIN@example.test'],
            startMemberNumber: 2,
            now: new Date('2026-12-26T10:00:00Z'),
        });

        expect(res.errors).toEqual([]);
        expect(res.summary.skippedExistingCount).toBe(1);
        expect(res.summary.totalToImport).toBe(5);
        expect(res.summary.activeCount).toBe(1);
        expect(res.summary.passiveCount).toBe(1);
        expect(res.summary.pausedCount).toBe(1);
        expect(res.summary.archivedCount).toBe(2);
        expect(res.summary.firstAssignedNumber).toBe('M-002');
        expect(res.summary.lastAssignedNumber).toBe('M-004');
        expect(res.summary.archivedDuplicateEmailsCleared).toBe(1);

        // SQL direkt gegen eine echte SQLite-DB mit allen Drizzle-Migrationen ausführen!
        const sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(sqlite);

        // Bestehenden M-001 Admin simulieren
        sqlite.exec(`
            INSERT INTO "members" ("id", "member_number", "status", "first_name", "last_name", "email", "photo_consent", "tariff", "payment_interval", "scarf_issued", "folder_issued", "created_at", "updated_at")
            VALUES ('00000000-0000-4000-8000-000000000001', 'M-001', 'active', 'Admin', 'Bestehend', 'admin@example.test', 0, 'full', 'yearly', 0, 0, 1700000000000, 1700000000000);
        `);

        expect(() => sqlite.exec(res.sql)).not.toThrow();

        const rows = sqlite
            .prepare(
                `SELECT member_number, status, first_name, last_name, name_tag, voice_group, email, photo_consent, tariff, payment_interval, joined_at, left_at, notes FROM members ORDER BY COALESCE(member_number, 'Z')`,
            )
            .all() as Array<Record<string, unknown>>;

        expect(rows).toHaveLength(6); // 1 bestehend + 5 importiert

        const clara = rows.find((r) => r.member_number === 'M-002')!;
        expect(clara.first_name).toBe('Clara');
        expect(clara.last_name).toBe('Sängerin');
        expect(clara.name_tag).toBe('Clärchen');
        expect(clara.voice_group).toBe('Sopran 1');
        expect(clara.email).toBe('clara.saengerin@example.test');
        expect(clara.photo_consent).toBe(0); // "ja nach Absprache" konservativ false
        expect(String(clara.notes)).toContain('Fotoerlaubnis: ja nach Absprache');
        expect(clara.tariff).toBe('reduced');
        expect(clara.payment_interval).toBe('quarterly');
        expect(clara.joined_at).toBe('2024-09-12');

        const petra = rows.find((r) => r.member_number === 'M-004')!;
        expect(petra.status).toBe('paused');
        expect(petra.voice_group).toBeNull(); // reines "Sopran" -> null + Notiz
        expect(String(petra.notes)).toContain('Stimmgruppe lt. Import: Sopran');

        const archivedRows = rows.filter((r) => r.status === 'left');
        expect(archivedRows).toHaveLength(2);
        for (const a of archivedRows) {
            expect(a.member_number).toBeNull();
        }
        const claraArchived = archivedRows.find((r) => r.last_name === 'Wiedereintritt')!;
        expect(claraArchived.email).toBeNull(); // Duplikat im Archiv auf NULL bereinigt
        expect(claraArchived.left_at).toBe('2021-12-31'); // aus Austrittsjahr abgeleitet

        const auditCount = (
            sqlite.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE action = 'system.members_imported'`).get() as {
                c: number;
            }
        ).c;
        expect(auditCount).toBe(1);
    });

    it('bricht bei doppelten E-Mails in der aktiven Mitgliederliste hart mit Fehler ab', () => {
        const csv = [
            'Status;Nachname, Vorname;Stimmgruppe;Tarif 2027;Zahlungsintervall;E-Mail',
            'Aktiv;"Eins, Anna";Sopran 1;Vollzahler;Jährlich;doppelt@example.test',
            'Aktiv;"Zwei, Berta";Sopran 2;Vollzahler;Jährlich;DOPPELT@example.test',
        ].join('\n');

        const res = buildMemberImportSql({ membersCsvText: csv });
        expect(res.errors.length).toBeGreaterThan(0);
        expect(res.sql).toBe('');
    });

    it('erkennt ungeschlossene Quotes, Spaltenverschiebung, doppelte Skip-Emails, fehlenden Status & defekte Namen/Emails', () => {
        // 1. Ungeschlossenes Anführungszeichen am Dateiende & kaputtes Quote mitten in Folgezeile
        const unclosedEof = buildMemberImportSql({
            membersCsvText: 'Status;Nachname, Vorname;Bemerkung\nAktiv;"Müller, Anna";"offener Text ohne Ende',
        });
        expect(unclosedEof.errors.some((e) => e.includes('Nicht geschlossenes Anführungszeichen'))).toBe(true);
        expect(unclosedEof.sql).toBe('');

        const corruptedQuote = buildMemberImportSql({
            membersCsvText: 'Status;Nachname, Vorname;Bemerkung\nAktiv;"Müller, Anna";"offener Text\nAktiv;"Schmidt, Bob";ok',
        });
        expect(corruptedQuote.errors.some((e) => e.includes('Anführungszeichen'))).toBe(true);
        expect(corruptedQuote.sql).toBe('');

        // 2. Spaltenverschiebung durch ungequotetes Semikolon
        const shifted = buildMemberImportSql({
            membersCsvText: 'Status;Nachname, Vorname;Fotoerlaubnis\nAktiv;"Müller, Anna";Text;ja',
        });
        expect(shifted.errors.some((e) => e.includes('Spaltenzahl'))).toBe(true);

        // 3. Anführungszeichen mitten im ungequoteten Feld bleiben Text (verschlucken keine Folgezeile)
        const midQuote = buildMemberImportSql({
            membersCsvText: [
                'Status;Nachname, Vorname;Tarif 2027;Zahlungsintervall;Bemerkung',
                'Aktiv;"Müller, Anna";Vollzahler;Jährlich;Mag 75" Schokolade',
                'Aktiv;"Schmidt, Bob";Vollzahler;Jährlich;Normal',
            ].join('\n'),
        });
        expect(midQuote.errors).toEqual([]);
        expect(midQuote.summary.totalToImport).toBe(2);

        // 4. Doppelte --skip-email wird als Duplikat abgelehnt statt stillschweigend doppelt übersprungen
        const dupSkip = buildMemberImportSql({
            membersCsvText: [
                'Status;Nachname, Vorname;Tarif 2027;Zahlungsintervall;E-Mail',
                'Aktiv;"Admin, Eins";Vollzahler;Jährlich;admin@example.test',
                'Aktiv;"Admin, Zwei";Vollzahler;Jährlich;ADMIN@example.test',
            ].join('\n'),
            skipEmails: ['admin@example.test'],
        });
        expect(dupSkip.errors.some((e) => e.includes('Doppelte E-Mail'))).toBe(true);

        // 5. Fehlender Status, "Ausgetreten" in --members, kaputtes Komma im Namen & ungültige E-Mail
        const badRows = buildMemberImportSql({
            membersCsvText: [
                'Status;Nachname, Vorname;Tarif 2027;Zahlungsintervall;E-Mail',
                ';Nachname, Vorname;Vollzahler;Jährlich;a@example.test',
                'Ausgetreten;"Alt, Person";Vollzahler;Jährlich;b@example.test',
                'Aktiv;", Anna";Vollzahler;Jährlich;c@example.test',
                'Aktiv;"von Mustermann,";Vollzahler;Jährlich;d@example.test',
                'Aktiv;"Gut, Name";Vollzahler;Jährlich;anna@example..test',
            ].join('\n'),
        });
        expect(badRows.errors).toHaveLength(5);
        expect(badRows.sql).toBe('');
    });

    it('unterstützt getrennten --archived-Import ohne Kollision mit bestehenden aktiven E-Mails in D1', () => {
        const archivedOnlyCsv = [
            'Austrittsjahr\tNachname, Vorname\tAdresse\tHandy\tE-Mail\tGeburtstag\tEintritt\tAustritt',
            '2022\tWiedereintritt, Admin\tMusterstr. 1\t\tadmin@example.test\t03.07.1983\t01.01.2020\t31.12.2022',
            '2023\tEhemalig, Eva\tWeg 2\t\teva.alt@example.test\t05.05.1990\t01.05.2018\t30.06.2023',
        ].join('\n');

        const res = buildMemberImportSql({
            archivedCsvText: archivedOnlyCsv,
            now: new Date('2026-12-26T10:00:00Z'),
        });
        expect(res.errors).toEqual([]);
        expect(res.summary.archivedCount).toBe(2);
        expect(res.summary.activeCount).toBe(0);

        const sqlite = new Database(':memory:');
        sqlite.pragma('foreign_keys = ON');
        applyDrizzleMigrations(sqlite);

        // Bestehendes aktives Mitglied mit derselben E-Mail wie im Archiv (Wiedereintritt)
        sqlite.exec(`
            INSERT INTO "members" ("id", "member_number", "status", "first_name", "last_name", "email", "photo_consent", "tariff", "payment_interval", "scarf_issued", "folder_issued", "created_at", "updated_at")
            VALUES ('00000000-0000-4000-8000-000000000001', 'M-001', 'active', 'Admin', 'Aktiv', 'admin@example.test', 0, 'full', 'yearly', 0, 0, 1700000000000, 1700000000000);
        `);

        expect(() => sqlite.exec(res.sql)).not.toThrow();

        const archived = sqlite
            .prepare(`SELECT last_name, email, member_number FROM members WHERE status = 'left' ORDER BY last_name`)
            .all() as Array<{ last_name: string; email: string | null; member_number: string | null }>;
        expect(archived).toEqual([
            { last_name: 'Ehemalig', email: 'eva.alt@example.test', member_number: null },
            { last_name: 'Wiedereintritt', email: null, member_number: null },
        ]);
    });
});
