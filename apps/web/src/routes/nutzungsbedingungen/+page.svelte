<script lang="ts">
	import { IMPRINT_INFO } from '@chorisma/shared';
</script>

<svelte:head>
	<title>Forenregeln &amp; Nutzungsbedingungen – CHORisma Leipzig</title>
</svelte:head>

<article class="max-w-3xl space-y-6">
	<div class="border-l-4 border-[var(--chorisma-orange)] pl-4">
		<p class="text-xs uppercase tracking-wider font-semibold text-[var(--color-ink-muted)]">
			CHORisma Leipzig e.V. · Interner Mitgliederbereich
		</p>
		<h1 class="text-2xl md:text-3xl font-bold mt-0.5">
			Forenregeln &amp; Nutzungsbedingungen
		</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Spielregeln für ein respektvolles und sicheres Miteinander in den Chor-News und Kommentaren
		</p>
	</div>

	<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 sm:p-6 space-y-6 text-sm leading-relaxed">
		<section class="space-y-2">
			<h2 class="text-lg font-bold">1. Geltungsbereich</h2>
			<p>
				Diese Nutzungsbedingungen gelten für alle registrierten Mitglieder von
				<strong>{IMPRINT_INFO.organizationName}</strong> bei der Nutzung der internen
				Mitglieder-App, insbesondere beim Lesen und Kommentieren im Bereich
				<strong>News &amp; Diskussionen</strong>.
			</p>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">2. Respektvoller Umgang (Netiquette)</h2>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Freundlich &amp; konstruktiv:</strong>
					Wir kommunizieren miteinander wie in der Donnerstagprobe – respektvoll,
					wertschätzend und sachlich.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Keine Beleidigungen oder Diskriminierung:</strong>
					Beleidigungen, persönliche Angriffe, diskriminierende, rassistische, sexistische oder
					rechtswidrige Inhalte sind untersagt.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Beim Thema bleiben:</strong>
					Kommentare dienen dem Austausch rund um Proben, Konzerte, Termine und das Vereinsleben.
					Werbung oder Spam gehören nicht in den Mitgliederbereich.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">3. Vertraulichkeit &amp; Urheberrecht</h2>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Interner Bereich:</strong>
					Beiträge, Kommentare, Mitgliederdaten sowie angehängte PDF-Dokumente, Noten und
					Learning-Files sind ausschließlich für die vereinsinterne Nutzung bestimmt und dürfen
					nicht unbefugt an Dritte weitergegeben oder öffentlich geteilt werden.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Datenschutz anderer Mitglieder:</strong>
					Bitte veröffentliche in Kommentaren keine privaten Kontaktdaten (Telefonnummern,
					Adressen, private E-Mails) anderer Personen ohne deren Einverständnis.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">4. Eigene Inhalte &amp; Moderation</h2>
			<ul class="list-disc pl-5 space-y-1.5 text-[var(--color-ink-muted)]">
				<li>
					<strong class="text-[var(--color-ink)]">Eigene Verantwortung:</strong>
					Jedes Mitglied ist für seine verfassten Kommentare selbst verantwortlich und kann
					eigene Kommentare jederzeit bearbeiten oder löschen.
				</li>
				<li>
					<strong class="text-[var(--color-ink)]">Moderationsrecht:</strong>
					Die Vereinsleitung (Vorstand &amp; Chorleitung) sowie Administratoren sind berechtigt,
					Kommentare bei Verstößen gegen diese Regeln auszublenden (mit entsprechendem Hinweis)
					oder endgültig zu löschen. Moderationsaktionen werden zur Nachvollziehbarkeit intern
					protokolliert.
				</li>
			</ul>
		</section>

		<section class="space-y-2">
			<h2 class="text-lg font-bold">5. Datenschutz &amp; Kontakt</h2>
			<p class="text-[var(--color-ink-muted)]">
				Informationen zur Verarbeitung personenbezogener Daten findest du in unserer
				<a href="/datenschutz" class="font-semibold underline">Datenschutzerklärung</a>.
				Bei Fragen oder Hinweisen zu einem Beitrag wende dich jederzeit an
				<a href="mailto:{IMPRINT_INFO.email}" class="font-semibold underline">{IMPRINT_INFO.email}</a>.
			</p>
		</section>
	</div>
</article>
