<script lang="ts">
	import {
		clearAdminErrorLogs,
		deleteAdminErrorLog,
		fetchAdminErrorLogs,
		type AdminErrorLogsResponse,
	} from '#lib/api/telemetry.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';

	let data = $state<AdminErrorLogsResponse | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let expandedId = $state<string | null>(null);
	let busy = $state(false);

	const isAdmin = $derived(sessionStore.user?.role === 'admin');

	async function loadErrors() {
		loading = true;
		error = null;
		try {
			data = await fetchAdminErrorLogs();
		} catch (err) {
			error =
				err instanceof Error
					? err.message
					: 'Fehlerlogs konnten nicht geladen werden.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (isAdmin) {
			void loadErrors();
		} else {
			loading = false;
		}
	});

	async function handleDelete(id: string) {
		busy = true;
		try {
			await deleteAdminErrorLog(id);
			await loadErrors();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Löschen fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}

	async function handleClearAll() {
		busy = true;
		try {
			await clearAdminErrorLogs();
			await loadErrors();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Leeren fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Fehlerlogs (Admin) – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-5">
	<div class="border-l-4 border-[var(--color-danger)] pl-4 flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-bold">Anonymisierte App-Fehlerlogs</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Datensparsame Fehlertelemetrie ohne PII (keine IP, keine User-IDs, automatische Löschung nach 30 Tagen).
			</p>
		</div>
		{#if isAdmin}
			<div class="flex gap-2">
				<button
					type="button"
					disabled={loading}
					onclick={loadErrors}
					class="min-h-[40px] px-3.5 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
				>
					Aktualisieren
				</button>
				{#if data && data.errors.length > 0}
					<button
						type="button"
						disabled={busy}
						onclick={handleClearAll}
						class="min-h-[40px] px-3.5 text-xs font-semibold bg-[var(--color-danger)] text-white cursor-pointer"
					>
						Alle leeren
					</button>
				{/if}
			</div>
		{/if}
	</div>

	{#if !isAdmin}
		<div
			role="alert"
			class="p-4 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm"
		>
			Die technische Fehlerübersicht ist ausschließlich für Admins freigegeben.
		</div>
	{:else if error}
		<div role="alert" class="p-3 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm">
			{error}
		</div>
	{:else if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Fehlerprotokolle …</p>
	{:else if data}
		<div class="grid gap-4 grid-cols-3">
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Letzte 24 Std.</span>
				<strong class="text-xl font-bold">{data.summary.last24h}</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Letzte 7 Tage</span>
				<strong class="text-xl font-bold">{data.summary.last7d}</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Gesamt (max. {data.retentionDays} Tage)</span>
				<strong class="text-xl font-bold">{data.summary.total}</strong>
			</div>
		</div>

		{#if data.errors.length === 0}
			<div class="p-6 border border-[var(--color-border)] bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm">
				Keine Fehlerprotokolle vorhanden – alles läuft sauber!
			</div>
		{:else}
			<div class="border border-[var(--color-border)] divide-y divide-[var(--color-border)] bg-[var(--color-canvas)]">
				{#each data.errors as entry (entry.id)}
					<div class="p-4 space-y-2">
						<div class="flex flex-wrap items-start justify-between gap-2">
							<div class="space-y-0.5">
								<div class="flex flex-wrap items-center gap-2 text-xs">
									<span class="px-2 py-0.5 font-semibold bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
										{entry.source}
									</span>
									<code class="px-1.5 py-0.5 bg-[var(--color-surface)] border border-[var(--color-border)]">
										{entry.route}
									</code>
									{#if entry.statusCode}
										<span class="font-semibold">HTTP {entry.statusCode}</span>
									{/if}
									{#if entry.browserFamily || entry.osFamily}
										<span class="text-[var(--color-ink-muted)]">
											{entry.browserFamily ?? '?'} / {entry.osFamily ?? '?'}
										</span>
									{/if}
								</div>
								<p class="font-semibold text-sm break-words">{entry.message}</p>
								<p class="text-xs text-[var(--color-ink-muted)]">
									{new Date(entry.createdAt).toLocaleString('de-DE')}
								</p>
							</div>
							<div class="flex gap-2">
								{#if entry.stack}
									<button
										type="button"
										aria-expanded={expandedId === entry.id}
										onclick={() =>
											(expandedId = expandedId === entry.id ? null : entry.id)}
										class="min-h-[34px] px-2.5 text-xs border border-[var(--color-border-strong)] bg-[var(--color-surface)] cursor-pointer"
									>
										{expandedId === entry.id ? 'Stack ausblenden' : 'Stacktrace'}
									</button>
								{/if}
								<button
									type="button"
									disabled={busy}
									aria-label="Fehlerlog vom {new Date(entry.createdAt).toLocaleString('de-DE')} löschen"
									onclick={() => handleDelete(entry.id)}
									class="min-h-[34px] px-2.5 text-xs text-[var(--color-danger)] border border-[var(--color-danger)]/30 bg-[var(--color-danger-bg)] cursor-pointer"
								>
									Löschen
								</button>
							</div>
						</div>

						{#if expandedId === entry.id && entry.stack}
							<pre class="p-3 bg-[var(--color-surface)] border border-[var(--color-border)] text-xs overflow-x-auto whitespace-pre-wrap">{entry.stack}</pre>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>
