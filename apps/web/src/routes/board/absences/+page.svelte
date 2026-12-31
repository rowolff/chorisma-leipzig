<script lang="ts">
	import { formatIsoDateDe } from '@chorisma/shared';
	import {
		changeBoardMemberStatus,
		fetchAbsenceRadar,
		saveOutreachNote,
		type AbsenceRadarResponse,
	} from '#lib/api/board.ts';

	let minStreak = $state(2);
	let radar = $state<AbsenceRadarResponse | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let draftNotes = $state<Record<string, string>>({});
	let savingId = $state<string | null>(null);
	let feedback = $state<string | null>(null);

	async function loadRadar() {
		loading = true;
		error = null;
		try {
			const data = await fetchAbsenceRadar(minStreak);
			radar = data;
			const nextNotes: Record<string, string> = {};
			for (const entry of data.entries) {
				nextNotes[entry.memberId] = entry.lastOutreachNote ?? '';
			}
			draftNotes = nextNotes;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadRadar();
	});

	async function handleSaveNote(memberId: string) {
		savingId = memberId;
		feedback = null;
		try {
			await saveOutreachNote(memberId, draftNotes[memberId] ?? '');
			feedback = 'Kontakt-Notiz gespeichert.';
			await loadRadar();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
		} finally {
			savingId = null;
		}
	}

	async function handleQuickStatus(memberId: string, toStatus: 'passive' | 'left') {
		savingId = memberId;
		feedback = null;
		try {
			await changeBoardMemberStatus(memberId, {
				toStatus,
				reason: 'Statuswechsel aus Fehlzeiten-Radar',
			});
			feedback =
				toStatus === 'passive'
					? 'Mitglied auf passiv gesetzt.'
					: 'Mitglied ausgetragen und Zugang gesperrt.';
			await loadRadar();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Statuswechsel fehlgeschlagen.';
		} finally {
			savingId = null;
		}
	}
</script>

<svelte:head>
	<title>Fehlzeiten-Radar – Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-5">
	<div class="border-l-4 border-[var(--chorisma-orange)] pl-4 flex flex-wrap items-end justify-between gap-4">
		<div>
			<h1 class="text-2xl font-bold">Fehlzeiten-Radar</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Aktive Mitglieder mit mehreren verpassten abgeschlossenen Proben in Folge.
			</p>
		</div>
		<div class="flex items-center gap-2 text-sm">
			<label for="min-streak" class="text-xs font-semibold text-[var(--color-ink-muted)]">
				Mind. fehlend in Folge:
			</label>
			<select
				id="min-streak"
				bind:value={minStreak}
				class="min-h-[40px] px-2.5 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
			>
				<option value={1}>ab 1 Probe</option>
				<option value={2}>ab 2 Proben</option>
				<option value={3}>ab 3 Proben</option>
				<option value={4}>ab 4 Proben</option>
			</select>
		</div>
	</div>

	<div
		role="status"
		aria-live="polite"
		class={feedback ? 'p-3 bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm' : 'sr-only'}
	>
		{feedback ?? ''}
	</div>
	{#if error}
		<div role="alert" class="p-3 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm">
			{error}
		</div>
	{/if}

	{#if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Werte Proben aus …</p>
	{:else if !radar || radar.entries.length === 0}
		<div class="p-6 border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-ink-muted)]">
			Keine aktiven Mitglieder mit mindestens {minStreak} verpassten Proben in Folge gefunden.
		</div>
	{:else}
		<p class="text-xs text-[var(--color-ink-muted)]">
			Ausgewertet: {radar.evaluatedRehearsalsCount} abgeschlossene Proben
			{#if radar.latestRehearsalDate}
				(letzte am {formatIsoDateDe(radar.latestRehearsalDate)})
			{/if}
		</p>

		<div class="space-y-3">
			{#each radar.entries as item (item.memberId)}
				<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-4 space-y-3">
					<div class="flex flex-wrap items-start justify-between gap-2">
						<div>
							<div class="font-bold text-base">
								{item.firstName} {item.lastName}
								<span class="text-xs font-normal text-[var(--color-ink-muted)]">
									· {item.voiceGroup ?? '–'} · {item.memberNumber ?? '–'}
								</span>
							</div>
							<div class="text-xs text-[var(--color-ink-muted)] mt-0.5">
								Letzte Anwesenheit: <strong>{formatIsoDateDe(item.lastAttendedDate)}</strong>
								{#if item.email}· {item.email}{/if}
								{#if item.phone}· {item.phone}{/if}
							</div>
						</div>
						<div class="flex gap-1.5">
							<span class="px-2.5 py-1 text-xs font-bold bg-[var(--color-danger-bg)] text-[var(--color-danger)]">
								{item.consecutiveMissed}× gefehlt
							</span>
							{#if item.consecutiveUnexcused > 0}
								<span class="px-2.5 py-1 text-xs font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
									davon {item.consecutiveUnexcused}× unentschuldigt
								</span>
							{/if}
						</div>
					</div>

					<div class="flex flex-col sm:flex-row gap-2">
						<input
							type="text"
							aria-label="Vorstands-Notiz für {item.firstName} {item.lastName}"
							bind:value={draftNotes[item.memberId]}
							placeholder="Vorstands-Notiz (z. B. am TT.MM. angeschrieben, Rückmeldung offen)"
							class="flex-1 min-h-[42px] px-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
						/>
						<button
							type="button"
							disabled={savingId === item.memberId}
							aria-label="Notiz speichern für {item.firstName} {item.lastName}"
							onclick={() => handleSaveNote(item.memberId)}
							class="min-h-[42px] px-4 text-xs font-semibold bg-[var(--color-primary)] text-white cursor-pointer"
						>
							Notiz speichern
						</button>
					</div>

					<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-muted)]">
						<span>
							{#if item.lastOutreachAt}
								Letzter Kontakt: {new Date(item.lastOutreachAt).toLocaleDateString('de-DE')}
							{:else}
								Noch keine Kontakt-Notiz erfasst
							{/if}
						</span>
						<div class="flex gap-2">
							<button
								type="button"
								disabled={savingId === item.memberId}
								aria-label="Auf Passiv setzen: {item.firstName} {item.lastName}"
								onclick={() => handleQuickStatus(item.memberId, 'passive')}
								class="min-h-[34px] px-3 border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-ink)] font-medium cursor-pointer"
							>
								Auf Passiv setzen
							</button>
							<button
								type="button"
								disabled={savingId === item.memberId}
								aria-label="Austritt verbuchen für {item.firstName} {item.lastName}"
								onclick={() => handleQuickStatus(item.memberId, 'left')}
								class="min-h-[34px] px-3 border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)] font-medium cursor-pointer"
							>
								Austritt verbuchen
							</button>
						</div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>
