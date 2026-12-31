<script lang="ts">
	import { fetchAuditLogs, type AuditLogEntry } from '#lib/api/audit.ts';

	let logs = $state<AuditLogEntry[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let query = $state('');

	const filteredLogs = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (!q) return logs;
		return logs.filter((entry) =>
			[
				entry.action,
				entry.summary,
				entry.actorEmail ?? '',
				entry.targetType,
			]
				.join(' ')
				.toLowerCase()
				.includes(q),
		);
	});

	async function load() {
		loading = true;
		error = null;
		try {
			logs = await fetchAuditLogs(150);
		} catch (err) {
			error =
				err instanceof Error
					? err.message
					: 'Audit-Log konnte nicht geladen werden.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		load();
	});

	function formatTimestamp(ms: number): string {
		return new Date(ms).toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
		});
	}
</script>

<svelte:head>
	<title>Audit-Log (Admin) – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-5">
	<div class="border-l-4 border-[var(--color-danger)] pl-4">
		<h1 class="text-2xl font-bold">Security Audit Log (Admin)</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Unveränderliches Protokoll sicherheitsrelevanter Aktionen (Rollenwechsel, Einladungen,
			Austritte, Beitragsbuchungen, News-Veröffentlichungen, Passwortänderungen).
		</p>
	</div>

	<div class="flex flex-wrap items-center justify-between gap-3">
		<label for="audit-search" class="sr-only">Audit-Log filtern</label>
		<input
			id="audit-search"
			type="search"
			bind:value={query}
			placeholder="Filtern nach Aktion, Nutzer oder Beschreibung …"
			class="w-full sm:w-80 min-h-[40px] px-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
		/>
		<button
			type="button"
			onclick={load}
			class="min-h-[40px] px-3.5 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
		>
			Aktualisieren
		</button>
	</div>

	{#if error}
		<div
			role="alert"
			class="p-4 bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger)]/30 text-sm"
		>
			{error}
		</div>
	{:else if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Audit-Log …</p>
	{:else if filteredLogs.length === 0}
		<p class="text-sm text-[var(--color-ink-muted)]">Keine Einträge gefunden.</p>
	{:else}
		<div class="overflow-x-auto border border-[var(--color-border)] bg-[var(--color-canvas)]">
			<table class="w-full text-left border-collapse text-xs">
				<thead>
					<tr class="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-[var(--color-ink-muted)]">
						<th scope="col" class="py-2.5 px-3 font-semibold">Zeitpunkt</th>
						<th scope="col" class="py-2.5 px-3 font-semibold">Aktion</th>
						<th scope="col" class="py-2.5 px-3 font-semibold">Akteur</th>
						<th scope="col" class="py-2.5 px-3 font-semibold">Beschreibung</th>
					</tr>
				</thead>
				<tbody>
					{#each filteredLogs as entry (entry.id)}
						<tr class="border-b border-[var(--color-border)] last:border-b-0">
							<td class="py-2.5 px-3 whitespace-nowrap text-[var(--color-ink-muted)]">
								{formatTimestamp(entry.createdAt)}
							</td>
							<td class="py-2.5 px-3 whitespace-nowrap">
								<code class="px-1.5 py-0.5 bg-[var(--color-surface)] border border-[var(--color-border)] font-mono">
									{entry.action}
								</code>
							</td>
							<td class="py-2.5 px-3 whitespace-nowrap">
								{entry.actorEmail ?? 'System'}
								{#if entry.actorRole}
									<span class="text-[var(--color-ink-muted)]">({entry.actorRole})</span>
								{/if}
							</td>
							<td class="py-2.5 px-3">{entry.summary}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>
