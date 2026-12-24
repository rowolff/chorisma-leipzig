<script lang="ts">
	import { hasPermission, type Permission } from '@chorisma/shared';
	import { fetchBoardSummary, type BoardSummary } from '$lib/api/board';
	import { sessionStore } from '$lib/state/session.svelte';

	let summary = $state<BoardSummary | null>(null);
	let error = $state<string | null>(null);
	let loading = $state(true);

	const userRole = $derived(sessionStore.user?.role ?? null);

	$effect(() => {
		if (!sessionStore.isAuthenticated) return;
		loading = true;
		error = null;
		fetchBoardSummary()
			.then((data) => {
				summary = data;
			})
			.catch((err) => {
				error =
					err instanceof Error
						? err.message
						: 'Kein Zugriff auf den Verwaltungsbereich.';
			})
			.finally(() => {
				loading = false;
			});
	});

	const allModules: Array<{
		href: string;
		title: string;
		desc: string;
		accent: string;
		permission: Permission;
	}> = [
		{
			href: '/board/news',
			title: 'Newsfeed & PDFs',
			desc: 'Beiträge in Markdown veröffentlichen, PDF-Anhänge in R2 ablegen und optional per E-Mail versenden.',
			accent: 'var(--chorisma-purple)',
			permission: 'news:manage',
		},
		{
			href: '/board/rehearsals',
			title: 'Proben & QR-Check-in',
			desc: 'Donnerstagsproben generieren, QR-Codes anzeigen, Anwesenheiten und manuellen Check-in verwalten.',
			accent: 'var(--chorisma-steel)',
			permission: 'rehearsal:manage',
		},
		{
			href: '/board/absences',
			title: 'Fehlzeiten-Radar',
			desc: 'Längere Fehlzeiten in Folge erkennen, Notizen erfassen und bei Bedarf Rückmeldung anstoßen.',
			accent: 'var(--chorisma-orange)',
			permission: 'rehearsal:manage',
		},
		{
			href: '/board/trials',
			title: 'Schnupperer',
			desc: 'Automatische Zählung der 1.–4. Probe und 1-Klick-Vollaufnahme mit M-XXX-Nummer, Beitrag und Invite.',
			accent: 'var(--chorisma-yellow)',
			permission: 'members:manage',
		},
		{
			href: '/board/members',
			title: 'Mitglieder & Archiv',
			desc: 'Stammdaten, Status-Historie, Pausieren, Austritt (inkl. Account-Sperre) und Einladungen.',
			accent: 'var(--chorisma-amber)',
			permission: 'members:manage',
		},
		{
			href: '/board/dues',
			title: 'Beiträge & Jahreswechsel',
			desc: 'Jahressätze pflegen, Ratenzahlungen verbuchen, Salden prüfen und neues Beitragsjahr anlegen.',
			accent: 'var(--chorisma-sky)',
			permission: 'dues:manage',
		},
		{
			href: '/board/birthdays',
			title: 'Geburtstagsliste',
			desc: 'Chronologische Übersicht mit Schokoladenwunsch und Checkboxen für besorgt & überreicht.',
			accent: 'var(--chorisma-purple)',
			permission: 'birthdays:manage',
		},
		{
			href: '/board/audit',
			title: 'Audit-Log (Admin)',
			desc: 'Unveränderliches Protokoll sicherheitsrelevanter Aktionen (Rollen, Einladungen, Finanzen, News).',
			accent: 'var(--color-danger)',
			permission: 'audit:read',
		},
		{
			href: '/board/errors',
			title: 'Fehlerlogs (Admin)',
			desc: 'Anonymisierte Client- & Server-Fehlerprotokolle (ohne PII, max. 30 Tage Aufbewahrung).',
			accent: 'var(--color-danger)',
			permission: 'admin:manage_roles',
		},
	];

	const visibleModules = $derived(
		userRole
			? allModules.filter((mod) => hasPermission(userRole, mod.permission))
			: [],
	);
</script>

<svelte:head>
	<title>Verwaltung – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-6">
	<div class="border-l-4 border-[var(--chorisma-purple)] pl-4">
		<h1 class="text-2xl font-bold">
			{userRole === 'choir_director' ? 'Chorleitung' : 'Vorstandsbereich'}
		</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			{userRole === 'choir_director'
				? 'Newsfeed, Probenplanung und Anwesenheiten für CHORisma Leipzig e.V.'
				: 'Zentrale Vereinsverwaltung für CHORisma Leipzig e.V.'}
		</p>
	</div>

	{#if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Vereinsübersicht …</p>
	{:else if error}
		<div
			role="alert"
			class="p-4 bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger)]/30 text-sm"
		>
			{error}
		</div>
	{:else if summary}
		<div class="grid gap-4 grid-cols-2 md:grid-cols-5">
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Aktive Mitglieder</span>
				<strong class="text-2xl font-bold text-[var(--color-primary)]">
					{summary.members.active}
				</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Passiv</span>
				<strong class="text-2xl font-bold">{summary.members.passive}</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Schnupperer</span>
				<strong class="text-2xl font-bold text-[var(--chorisma-orange)]">
					{summary.members.trials}
				</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Geplante Proben</span>
				<strong class="text-2xl font-bold text-[var(--chorisma-sky)]">
					{summary.scheduledRehearsals}
				</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)] col-span-2 md:col-span-1">
				<span class="text-xs text-[var(--color-ink-muted)] block">News-Beiträge</span>
				<strong class="text-2xl font-bold text-[var(--chorisma-purple)]">
					{summary.newsPosts}
				</strong>
			</div>
		</div>
	{/if}

	<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
		{#each visibleModules as mod}
			<a
				href={mod.href}
				class="block border border-[var(--color-border)] bg-[var(--color-canvas)] hover:bg-[var(--color-surface)] p-5 no-underline transition-colors"
				style="border-top: 3px solid {mod.accent}"
			>
				<h2 class="text-lg font-bold text-[var(--color-ink)]">{mod.title}</h2>
				<p class="text-sm text-[var(--color-ink-muted)] mt-1.5 leading-relaxed">
					{mod.desc}
				</p>
			</a>
		{/each}
	</div>
</div>
