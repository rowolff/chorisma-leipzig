<script lang="ts">
	import { formatIsoDateDe } from '@chorisma/shared';
	import {
		fetchBoardBirthdays,
		updateBirthdayGift,
		type BoardBirthdaysResponse,
	} from '#lib/api/board.ts';

	let year = $state(new Date().getFullYear());
	let data = $state<BoardBirthdaysResponse | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let busyId = $state<string | null>(null);
	let hideHandedOver = $state(true);

	const handedOverCount = $derived(
		data ? data.entries.filter((e) => e.handedOver).length : 0,
	);
	const visibleEntries = $derived(
		data
			? hideHandedOver
				? data.entries.filter((e) => !e.handedOver)
				: data.entries
			: [],
	);

	async function loadBirthdays() {
		loading = true;
		error = null;
		try {
			data = await fetchBoardBirthdays(year);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadBirthdays();
	});

	async function toggleGift(
		memberId: string,
		bought: boolean,
		handedOver: boolean,
	) {
		busyId = memberId;
		error = null;
		try {
			const res = await updateBirthdayGift(memberId, {
				year,
				bought,
				handedOver,
			});
			if (data) {
				data = {
					...data,
					entries: data.entries.map((entry) =>
						entry.memberId === memberId
							? {
									...entry,
									bought: res.bought,
									boughtAt: res.boughtAt,
									handedOver: res.handedOver,
									handedOverAt: res.handedOverAt,
								}
							: entry,
					),
				};
			}
		} catch (err) {
			error = err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.';
		} finally {
			busyId = null;
		}
	}
</script>

<svelte:head>
	<title>Geburtstagsliste – Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-5">
	<div class="border-l-4 border-[var(--chorisma-purple)] pl-4 flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-bold">Geburtstagsliste</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Chronologische Übersicht mit Schokoladenwunsch und Status (besorgt / überreicht).
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<label class="min-h-[42px] px-3 inline-flex items-center gap-2 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-xs font-semibold cursor-pointer select-none">
				<input
					type="checkbox"
					bind:checked={hideHandedOver}
					class="w-4 h-4 accent-[var(--color-primary)]"
				/>
				<span>
					Überreichte ausblenden{#if handedOverCount > 0} ({handedOverCount}){/if}
				</span>
			</label>
			<select
				aria-label="Jahr"
				bind:value={year}
				class="min-h-[42px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm font-semibold"
			>
				<option value={new Date().getFullYear() - 1}>{new Date().getFullYear() - 1}</option>
				<option value={new Date().getFullYear()}>{new Date().getFullYear()}</option>
				<option value={new Date().getFullYear() + 1}>{new Date().getFullYear() + 1}</option>
			</select>
		</div>
	</div>

	{#if error}
		<div role="alert" class="p-3 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm">
			{error}
		</div>
	{/if}

	{#if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Geburtstagsliste …</p>
	{:else if !data || data.entries.length === 0}
		<p class="text-sm text-[var(--color-ink-muted)]">Keine Geburtstage eingetragen.</p>
	{:else if visibleEntries.length === 0}
		<div class="p-5 border border-[var(--color-border)] bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm flex flex-wrap items-center justify-between gap-3">
			<span>Alle {handedOverCount} Geburtstage für {year} wurden bereits überreicht!</span>
			<button
				type="button"
				onclick={() => (hideHandedOver = false)}
				class="min-h-[36px] px-3 bg-white text-[var(--color-ink)] border border-[var(--color-border-strong)] text-xs font-semibold cursor-pointer"
			>
				Alle anzeigen
			</button>
		</div>
	{:else}
		<div class="border border-[var(--color-border)] divide-y divide-[var(--color-border)] bg-[var(--color-canvas)]">
			{#each visibleEntries as entry (entry.memberId)}
				<div class="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
					<div>
						<div class="flex flex-wrap items-center gap-2">
							<strong class="text-sm">
								{formatIsoDateDe(entry.birthday).slice(0, 6)}
							</strong>
							<span class="font-semibold text-sm">
								{entry.firstName} {entry.lastName}
							</span>
							<span class="text-xs text-[var(--color-ink-muted)]">
								({entry.voiceGroup ?? '–'})
							</span>
							{#if entry.daysUntilNext <= 14}
								<span class="px-2 py-0.5 text-xs font-bold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
									{entry.daysUntilNext === 0
										? 'Heute!'
										: `in ${entry.daysUntilNext} Tagen`}
								</span>
							{/if}
						</div>
						<div class="text-xs text-[var(--color-ink-muted)] mt-0.5">
							Schokolade:
							<strong class="text-[var(--color-ink)]">
								{entry.chocolateWish || 'Kein Wunsch angegeben'}
							</strong>
						</div>
					</div>

					<div class="flex items-center gap-4 text-xs">
						<label class="flex items-center gap-2 min-h-[38px] cursor-pointer">
							<input
								type="checkbox"
								aria-label="Geburtstagsgeschenk für {entry.firstName} {entry.lastName} besorgt"
								disabled={busyId === entry.memberId}
								checked={entry.bought}
								onchange={(e) =>
									toggleGift(
										entry.memberId,
										(e.currentTarget as HTMLInputElement).checked,
										entry.handedOver,
									)}
								class="w-4 h-4 accent-[var(--color-primary)]"
							/>
							<span>Besorgt</span>
						</label>
						<label class="flex items-center gap-2 min-h-[38px] cursor-pointer">
							<input
								type="checkbox"
								aria-label="Geburtstagsgeschenk für {entry.firstName} {entry.lastName} überreicht"
								disabled={busyId === entry.memberId}
								checked={entry.handedOver}
								onchange={(e) => {
									const checked = (e.currentTarget as HTMLInputElement).checked;
									toggleGift(
										entry.memberId,
										checked ? true : entry.bought,
										checked,
									);
								}}
								class="w-4 h-4 accent-[var(--color-success)]"
							/>
							<span>Überreicht</span>
						</label>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>
