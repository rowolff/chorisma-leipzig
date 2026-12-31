<script lang="ts">
	import {
		formatIsoDateDe,
		REHEARSAL_STATUS_LABELS,
		type RehearsalStatus,
	} from '@chorisma/shared';
	import {
		fetchBoardRehearsals,
		generateRehearsals,
		updateBoardRehearsal,
		type BoardRehearsalListItem,
	} from '#lib/api/board.ts';

	let rehearsals = $state<BoardRehearsalListItem[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);

	// Serien-Generator Felder
	const todayIso = new Date().toISOString().slice(0, 10);
	const inThreeMonths = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
		.toISOString()
		.slice(0, 10);

	let fromDate = $state(todayIso);
	let toDate = $state(inThreeMonths);
	let startTime = $state('19:00');
	let endTime = $state('21:00');
	let location = $state('Gemeindesaal Leipzig-Zentrum');
	let generating = $state(false);
	let generatorMessage = $state<string | null>(null);

	async function loadRehearsals() {
		loading = true;
		error = null;
		try {
			rehearsals = await fetchBoardRehearsals();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadRehearsals();
	});

	async function handleGenerate(event: SubmitEvent) {
		event.preventDefault();
		generating = true;
		generatorMessage = null;
		try {
			const res = await generateRehearsals({
				fromDate,
				toDate,
				startTime,
				endTime,
				location: location.trim() || undefined,
			});
			generatorMessage = `${res.createdCount} Donnerstagsprobe(n) angelegt, ${res.skippedCount} bereits vorhanden.`;
			await loadRehearsals();
		} catch (err) {
			generatorMessage =
				err instanceof Error ? err.message : 'Generierung fehlgeschlagen.';
		} finally {
			generating = false;
		}
	}

	async function handleStatusChange(id: string, status: RehearsalStatus) {
		try {
			await updateBoardRehearsal(id, { status });
			rehearsals = rehearsals.map((r) =>
				r.id === id ? { ...r, status } : r,
			);
		} catch (err) {
			error =
				err instanceof Error ? err.message : 'Statuswechsel fehlgeschlagen.';
		}
	}
</script>

<svelte:head>
	<title>Proben & QR-Check-in – Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-6">
	<div class="border-l-4 border-[var(--chorisma-steel)] pl-4">
		<h1 class="text-2xl font-bold">Proben & QR-Check-in</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Donnerstagsproben als Serie anlegen, Status steuern und Anwesenheiten/QR-Code öffnen.
		</p>
	</div>

	<!-- Serien-Generator -->
	<form
		onsubmit={handleGenerate}
		class="border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4"
	>
		<h2 class="text-base font-bold">Donnerstags-Serien-Generator</h2>
		<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
			<div>
				<label for="gen-from" class="block text-xs font-semibold mb-1">Von</label>
				<input
					id="gen-from"
					type="date"
					required
					bind:value={fromDate}
					class="w-full min-h-[42px] px-2.5 bg-white border border-[var(--color-border-strong)] text-sm"
				/>
			</div>
			<div>
				<label for="gen-to" class="block text-xs font-semibold mb-1">Bis</label>
				<input
					id="gen-to"
					type="date"
					required
					bind:value={toDate}
					class="w-full min-h-[42px] px-2.5 bg-white border border-[var(--color-border-strong)] text-sm"
				/>
			</div>
			<div>
				<label for="gen-start" class="block text-xs font-semibold mb-1">Beginn</label>
				<input
					id="gen-start"
					type="time"
					required
					bind:value={startTime}
					class="w-full min-h-[42px] px-2.5 bg-white border border-[var(--color-border-strong)] text-sm"
				/>
			</div>
			<div>
				<label for="gen-end" class="block text-xs font-semibold mb-1">Ende</label>
				<input
					id="gen-end"
					type="time"
					required
					bind:value={endTime}
					class="w-full min-h-[42px] px-2.5 bg-white border border-[var(--color-border-strong)] text-sm"
				/>
			</div>
			<div>
				<label for="gen-loc" class="block text-xs font-semibold mb-1">Ort</label>
				<input
					id="gen-loc"
					type="text"
					bind:value={location}
					class="w-full min-h-[42px] px-2.5 bg-white border border-[var(--color-border-strong)] text-sm"
				/>
			</div>
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<button
				type="submit"
				disabled={generating}
				class="min-h-[44px] px-5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
			>
				{generating ? 'Erstelle Termine …' : 'Donnerstage generieren'}
			</button>
			<span
				role="status"
				aria-live="polite"
				class={generatorMessage ? 'text-sm text-[var(--color-info)] font-medium' : 'sr-only'}
			>
				{generatorMessage ?? ''}
			</span>
		</div>
	</form>

	{#if error}
		<div role="alert" class="p-3 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm">
			{error}
		</div>
	{/if}

	{#if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Proben …</p>
	{:else if rehearsals.length === 0}
		<p class="text-sm text-[var(--color-ink-muted)]">Noch keine Proben vorhanden.</p>
	{:else}
		<div class="border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
			{#each rehearsals as r (r.id)}
				<div class="p-4 bg-[var(--color-canvas)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
					<div class="space-y-1">
						<div class="flex flex-wrap items-center gap-2">
							<a
								href="/board/rehearsals/{r.id}"
								class="font-bold text-base text-[var(--color-ink)] hover:text-[var(--color-primary)]"
							>
								Donnerstag, {formatIsoDateDe(r.rehearsalDate)}
							</a>
							<span
								class="px-2 py-0.5 text-xs font-semibold {r.status === 'completed'
									? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
									: r.status === 'cancelled'
										? 'bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
										: 'bg-[var(--color-info-bg)] text-[var(--color-info)]'}"
							>
								{REHEARSAL_STATUS_LABELS[r.status]}
							</span>
						</div>
						<p class="text-xs text-[var(--color-ink-muted)]">
							{r.title} · {r.startTime}–{r.endTime} Uhr
							{#if r.location}· {r.location}{/if}
						</p>
						<p class="text-xs text-[var(--color-ink-muted)]">
							Anwesend: <strong class="text-[var(--color-ink)]">{r.stats.present}</strong> ·
							Entschuldigt: <strong class="text-[var(--color-ink)]">{r.stats.excused}</strong> ·
							Zusagen: <strong class="text-[var(--color-ink)]">{r.stats.attendingRsvp}</strong>
						</p>
					</div>

					<div class="flex flex-wrap items-center gap-2">
						<select
							aria-label="Status für {r.rehearsalDate}"
							value={r.status}
							onchange={(e) =>
								handleStatusChange(
									r.id,
									(e.currentTarget as HTMLSelectElement).value as RehearsalStatus,
								)}
							class="min-h-[40px] px-2.5 text-xs bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
						>
							<option value="scheduled">Geplant</option>
							<option value="completed">Abgeschlossen</option>
							<option value="cancelled">Abgesagt</option>
						</select>
						<a
							href="/board/rehearsals/{r.id}"
							class="min-h-[40px] px-3.5 inline-flex items-center bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-xs font-semibold no-underline"
						>
							Anwesenheit & QR →
						</a>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>
