<script lang="ts">
	import { fetchBoardSummary, type BoardSummary } from '$lib/api/board';
	import { sessionStore } from '$lib/state/session.svelte';

	let summary = $state<BoardSummary | null>(null);
	let error = $state<string | null>(null);
	let loading = $state(true);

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
						: 'Kein Zugriff auf den Vorstandsbereich.';
			})
			.finally(() => {
				loading = false;
			});
	});
</script>

<svelte:head>
	<title>Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-5">
	<div class="border-l-4 border-[var(--chorisma-purple)] pl-4">
		<h1 class="text-2xl font-bold">Vorstandsbereich</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Überblick über Mitglieder, Schnupperer und geplante Donnerstagsproben.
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
		<div class="grid gap-4 grid-cols-2 md:grid-cols-4">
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
		</div>
	{/if}
</div>
