<script lang="ts">
	import { IMPRINT_INFO } from '@chorisma/shared';
</script>

<svelte:head>
	<title>Impressum – CHORisma Leipzig</title>
</svelte:head>

<article class="max-w-3xl space-y-6">
	<div class="border-l-4 border-[var(--chorisma-steel)] pl-4">
		<p class="text-xs uppercase tracking-wider font-semibold text-[var(--color-ink-muted)]">
			Angaben gemäß § 5 DDG
		</p>
		<h1 class="text-2xl md:text-3xl font-bold mt-0.5">Impressum</h1>
	</div>

	<section class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 sm:p-6 space-y-4 text-sm leading-relaxed">
		<div>
			<h2 class="text-base font-bold mb-1">Verantwortlicher Verein</h2>
			<p>
				{#each IMPRINT_INFO.addressLines as line}
					{line}<br />
				{/each}
			</p>
		</div>

		<div>
			<h2 class="text-base font-bold mb-1">Vertretungsberechtigter Vorstand</h2>
			<p>
				{IMPRINT_INFO.boardMembers.join(', ')} ({IMPRINT_INFO.boardRepresentationNote})
			</p>
		</div>

		<div>
			<h2 class="text-base font-bold mb-1">Registereintrag</h2>
			<p>
				Eingetragen im Vereinsregister.<br />
				Registergericht: {IMPRINT_INFO.registerCourt}<br />
				Registernummer: <strong>{IMPRINT_INFO.registerNumber}</strong>
			</p>
		</div>

		<div>
			<h2 class="text-base font-bold mb-1">Kontakt</h2>
			<p>
				E-Mail:
				<a href="mailto:{IMPRINT_INFO.email}" class="font-semibold">
					{IMPRINT_INFO.email}
				</a><br />
				Website:
				<a href={IMPRINT_INFO.website} target="_blank" rel="noopener noreferrer">
					{IMPRINT_INFO.website}
				</a>
			</p>
		</div>

		<div>
			<h2 class="text-base font-bold mb-1">
				Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV
			</h2>
			<p>
				Der Vorstand des {IMPRINT_INFO.organizationName} (Anschrift wie oben).
			</p>
		</div>

		<div>
			<h2 class="text-base font-bold mb-1">Hinweis zur Nutzung dieser Anwendung</h2>
			<p class="text-[var(--color-ink-muted)]">
				Diese Web-App ist ein geschlossener, einladungsgebundener Mitgliederbereich des
				{IMPRINT_INFO.organizationName}. Informationen zur Verarbeitung personenbezogener
				Daten findest du in unserer
				<a href="/datenschutz" class="font-semibold">Datenschutzerklärung</a>.
			</p>
		</div>
	</section>
</article>
