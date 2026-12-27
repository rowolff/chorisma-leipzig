<script lang="ts">
	import { CURRENT_PRIVACY_POLICY_VERSION, IMPRINT_INFO } from '@chorisma/shared';
</script>

<svelte:head>
	<title>Datenschutzerklärung – CHORisma Leipzig</title>
</svelte:head>

<article class="max-w-3xl space-y-6">
	<div class="border-l-4 border-[var(--chorisma-sky)] pl-4">
		<p class="text-xs uppercase tracking-wider font-semibold text-[var(--color-ink-muted)]">
			Stand / Version: {CURRENT_PRIVACY_POLICY_VERSION}
		</p>
		<h1 class="text-2xl md:text-3xl font-bold mt-0.5">Datenschutzerklärung</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Informationen zur Verarbeitung personenbezogener Daten gemäß Art. 13 DSGVO
		</p>
	</div>

	<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 sm:p-6 space-y-6 text-sm leading-relaxed">
		<section class="space-y-2">
			<h2 class="text-lg font-bold">1. Verantwortlicher</h2>
			<p>
				Verantwortlicher im Sinne der Datenschutz-Grundverordnung (DSGVO) ist:
			</p>
			<p class="p-3 bg-[var(--color-surface)] border border-[var(--color-border)]">
				{#each IMPRINT_INFO.addressLines as line}
					{line}<br />
				{/each}
				Vertreten durch den Vorstand: {IMPRINT_INFO.boardMembers.join(', ')}<br />
				E-Mail: <a href="mailto:{IMPRINT_INFO.email}">{IMPRINT_INFO.email}</a>
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">2. Zwecke und Rechtsgrundlagen der Verarbeitung</h2>
			<p>
				Wir verarbeiten personenbezogene Daten ausschließlich zum Zweck der Mitglieder-,
				Proben-, Beitrags- und Vereinsverwaltung im geschlossenen Mitgliederbereich
				(strictly Invite-Only):
			</p>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Vereinsmitgliedschaft &amp; Probenbetrieb (Art. 6 Abs. 1 lit. b DSGVO):</strong>
					Verwaltung von Stammdaten (Name, Namensschild, Stimmgruppe, Adresse, Telefon, E-Mail,
					Geburtsdatum, Eintritts-/Austrittsdaten), Proben-Zu- und
					Abmeldungen, QR-Check-in sowie Beitragserhebung.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Vereinsinterne Kommunikation &amp; News-Kommentare (Art. 6 Abs. 1 lit. b / f DSGVO):</strong>
					Veröffentlichung von Vereins-News sowie freiwillige Kommentare von Mitgliedern
					(gespeichert werden Autorname, Kommentartext, Zeitstempel sowie ggf. ein
					Moderationsvermerk bei Ausblendung gemäß unseren
					<a href="/nutzungsbedingungen" class="underline">Forenregeln</a>). Eigene Kommentare
					können jederzeit selbst bearbeitet oder gelöscht werden.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Gesetzliche Pflichten (Art. 6 Abs. 1 lit. c DSGVO):</strong>
					Aufbewahrung steuer- und vereinsrechtlich relevanter Beitrags- und Zahlungsnachweise.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Einwilligung (Art. 6 Abs. 1 lit. a DSGVO):</strong>
					Freiwillige Angaben wie Fotoerlaubnis für Öffentlichkeitsarbeit, ein freiwilliges
					Profilbild (wird im Browser vor dem Upload auf 256×256 px ohne EXIF-/GPS-Daten
					skaliert, im EU-R2-Speicher abgelegt und nur für eingeloggte Mitglieder sichtbar)
					oder der persönliche Schokoladenwunsch für Geburtstage. Eine Einwilligung kann
					jederzeit im eigenen Profil unter <a href="/me">/me</a> mit Wirkung für die Zukunft
					geändert oder widerrufen (bzw. das Profilbild gelöscht) werden.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO):</strong>
					Sicherer technischer Betrieb, Missbrauchs- und Zugriffs-Schutz (RBAC, Account-Sperre)
					sowie anonymisierte Fehlerprotokollierung zur Behebung technischer Störungen.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">3. Sichtbarkeit innerhalb des Vereins (Datenminimierung)</h2>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Mitgliederliste:</strong>
					Normale Mitglieder sehen ausschließlich Vorname, Nachname, Namensschild und
					Stimmgruppe – niemals Adresse, Telefonnummer, E-Mail-Adresse, Geburtsdatum oder
					Beitragsdaten anderer Mitglieder.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Vereinsleitung (Vorstand &amp; Chorleitung) &amp; Admins:</strong>
					Erweiterte Stammdaten, Anwesenheiten, News-Verwaltung und Beitragsdaten sind serverseitig
					strikt auf autorisierte Accounts der Vereinsleitung sowie Admins beschränkt; Audit- und
					Fehlerlogs sind ausschließlich Admins vorbehalten.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">4. Cookies, lokaler Speicher &amp; kein Tracking</h2>
			<p>
				Diese Anwendung verwendet <strong>keine Marketing-, Analyse- oder Drittanbieter-Cookies</strong>
				und bindet keine externen Schriftarten oder Tracking-Skripte ein (alle Schriftarten
				werden direkt von unserem eigenen Server ausgeliefert).
			</p>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Sitzungs-Cookie (`HttpOnly`):</strong>
					Technisch unbedingt erforderlich für die sichere Anmeldung im Mitgliederbereich
					(§ 25 Abs. 2 Nr. 2 TDDDG).
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Sicherheits-Cookies von Cloudflare (`__cf_bm`, `cf_clearance`):</strong>
					Technisch unbedingt erforderlich zur Abwehr automatisierter Angriffe und Bots
					(Bot Fight Mode bzw. Sicherheitsprüfung bei Zugriffen außerhalb Europas, § 25 Abs. 2 Nr. 2
					TDDDG, Art. 6 Abs. 1 lit. f DSGVO). Speicherdauer: <code>__cf_bm</code> bis zu 30 Minuten;
					<code>cf_clearance</code> wird nur nach bestandener Sicherheitsprüfung gesetzt (Standarddauer
					30 Minuten).
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Lokaler Browser-Speicher (`localStorage` &amp; `sessionStorage`):</strong>
					In <code>localStorage</code> wird ausschließlich die Versionsnummer des bereits bestätigten
					Datenschutzhinweises auf dem jeweiligen Gerät gespeichert. In <code>sessionStorage</code>
					wird temporär der Zeitstempel <code>chorisma_chunk_reload_at</code> abgelegt, um nach einem
					App-Update einen einmaligen automatischen Neuladevorgang ohne Endlosschleife zu ermöglichen
					(wird beim Schließen des Browser-Tabs automatisch gelöscht).
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">5. Anonymisierte Fehler-Telemetrie (keine Nutzerverfolgung)</h2>
			<p>
				Zur schnellen Erkennung und Behebung von Programmierfehlern oder Abstürzen auf
				Mitglieder-Smartphones erfasst die App <strong>ausschließlich im Fehlerfall</strong>
				ein anonymisiertes Fehlerprotokoll (Art. 6 Abs. 1 lit. f DSGVO).
			</p>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Erfasste Daten:</strong>
					Technische Fehlermeldung, Stacktrace, aufgerufener Seitenpfad (ohne URL-Parameter/Tokens),
					grobe Browser- und Betriebssystem-Familie (z. B. „Safari / iOS“), Zeitstempel.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Nicht erfasst:</strong>
					Keine IP-Adresse, keine Nutzer-ID, kein Name, keine E-Mail-Adresse, keine
					Seitenaufrufe oder Klickpfade. Etwaige E-Mails oder Tokens in Fehlermeldungen werden
					vor der Speicherung automatisch unkenntlich gemacht.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Speicherdauer:</strong>
					Fehlerprotokolle sind ausschließlich für technische Administratoren einsehbar und werden
					automatisch nach spätestens <strong>30 Tagen</strong> gelöscht.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">6. Hosting, Dateispeicher &amp; E-Mail-Versand (Auftragsverarbeitung)</h2>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Hosting, Datenbank &amp; PDF-Speicher (Cloudflare):</strong>
					Die Anwendung (Web-Oberfläche, API, Datenbank D1 sowie Objektspeicher R2 in EU-Jurisdiktion
					für ausschließlich nach Login abrufbare Newsfeed-PDFs) wird auf der Infrastruktur von
					<strong>Cloudflare</strong> (Cloudflare, Inc. / Cloudflare Germany GmbH) im Rahmen eines
					Auftragsverarbeitungsvertrags (AVV gemäß Art. 28 DSGVO) betrieben. Für etwaige
					Übermittlungen in Drittländer bestehen geeignete Garantien gemäß Art. 44 ff. DSGVO
					(EU-US Data Privacy Framework und Standardvertragsklauseln).
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">E-Mail-Versand (Brevo / EU):</strong>
					Für persönliche Einladungslinks, Passwort-Zurücksetzen-Mails sowie optionale
					Newsfeed-Benachrichtigungen nutzen wir im Produktivbetrieb den europäischen Anbieter
					<strong>Brevo (Sendinblue SAS, Paris, Frankreich)</strong> auf Grundlage eines AVV nach
					Art. 28 DSGVO. Newsfeed-E-Mails werden stets als datenschutzfreundliche Einzel-E-Mails
					(ohne offene Empfängerlisten/BCC) zugestellt; Antworten an
					<code>news@chorisma-leipzig.app</code> werden über
					<strong>Cloudflare Email Routing</strong> (ohne dauerhafte E-Mail-Speicherung bei
					Cloudflare) automatisch an das Vorstandspostfach
					<a href="mailto:{IMPRINT_INFO.email}">{IMPRINT_INFO.email}</a> weitergeleitet.
					Für technische Zustell- und Link-Funktionen von Brevo ist das anonymisierte
					E-Mail-Tracking (<em>Anonymous Email Tracking</em>) aktiviert, sodass keine
					personenbezogene Auswertung von Öffnungen, Klicks oder IP-Adressen einzelner
					Mitglieder erfolgt.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Sicherheits-Protokollierung (Audit-Log):</strong>
					Administrativ relevante Änderungen (z. B. Rollenwechsel, Einladungen, Statuswechsel,
					Beitragsbuchungen, Passwortänderungen) werden aus Sicherheitsgründen (Art. 6 Abs. 1 lit. f
					DSGVO) revisionssicher ohne Passwörter oder Zugangstokens protokolliert und sind
					ausschließlich für Administratoren einsehbar.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">7. Speicherdauer &amp; Löschung</h2>
			<p>
				Bei Austritt aus dem Verein wird der App-Zugang sofort gesperrt und alle aktiven
				Sitzungen werden widerrufen. Personenbezogene Daten werden gelöscht, sobald sie für
				die Vereinsverwaltung nicht mehr erforderlich sind und keine gesetzlichen
				Aufbewahrungspflichten (insbesondere für steuerrelevante Beitragszahlungen bis zu
				10 Jahre nach AO/HGB) entgegenstehen.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">8. Deine Rechte als betroffene Person</h2>
			<p>
				Du hast gegenüber dem Verein jederzeit das Recht auf Auskunft (Art. 15 DSGVO),
				Berichtigung (Art. 16 DSGVO), Löschung (Art. 17 DSGVO), Einschränkung der Verarbeitung
				(Art. 18 DSGVO), Datenübertragbarkeit (Art. 20 DSGVO) sowie Widerspruch gegen
				Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21 DSGVO). Wende dich
				hierzu einfach an
				<a href="mailto:{IMPRINT_INFO.email}" class="font-semibold">{IMPRINT_INFO.email}</a>.
			</p>
			<p class="text-[var(--color-ink-muted)]">
				Zudem besteht ein Beschwerderecht bei einer Datenschutz-Aufsichtsbehörde, insbesondere
				bei der für Sachsen zuständigen Behörde:
				<strong>Sächsische Datenschutz- und Transparenzbeauftragte</strong>, Devrientstraße 5,
				01067 Dresden (<a
					href="https://www.datenschutz.sachsen.de/"
					target="_blank"
					rel="noopener noreferrer">www.datenschutz.sachsen.de</a
				>).
			</p>
		</section>
	</div>
</article>
