<script lang="ts">
	import {
		formatCentsEur,
		formatIsoDateDe,
		MEMBER_STATUS_LABELS,
		VOICE_GROUPS,
		type PaymentInterval,
		type Tariff,
		type VoiceGroup,
	} from '@chorisma/shared';
	import {
		createBoardTrial,
		fetchBoardTrials,
		promoteBoardTrial,
		updateBoardTrial,
		type BoardTrialItem,
	} from '#lib/api/board.ts';

	let trials = $state<BoardTrialItem[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let feedback = $state<string | null>(null);
	let createdInviteUrl = $state<string | null>(null);

	// Neuen Schnupperer anlegen
	let newFirstName = $state('');
	let newLastName = $state('');
	let newVoiceGroup = $state<VoiceGroup | ''>('');
	let newEmail = $state('');
	let newPhone = $state('');
	let creating = $state(false);

	// Vollaufnahme-Optionen
	let promotingId = $state<string | null>(null);
	let promoteTariff = $state<Tariff>('full');
	let promoteInterval = $state<PaymentInterval>('yearly');
	let promoteCreateInvite = $state(true);
	let promoteBusy = $state(false);

	async function loadTrials() {
		loading = true;
		error = null;
		try {
			trials = await fetchBoardTrials();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadTrials();
	});

	async function handleCreate(event: SubmitEvent) {
		event.preventDefault();
		creating = true;
		error = null;
		feedback = null;
		try {
			await createBoardTrial({
				firstName: newFirstName,
				lastName: newLastName,
				voiceGroup: newVoiceGroup || null,
				email: newEmail,
				phone: newPhone,
			});
			newFirstName = '';
			newLastName = '';
			newVoiceGroup = '';
			newEmail = '';
			newPhone = '';
			feedback = 'Schnupperer angelegt.';
			await loadTrials();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Anlegen fehlgeschlagen.';
		} finally {
			creating = false;
		}
	}

	async function handleStatusChange(
		id: string,
		status: 'trial' | 'trial_form_open' | 'trial_declined',
	) {
		try {
			await updateBoardTrial(id, { status });
			await loadTrials();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Update fehlgeschlagen.';
		}
	}

	async function handlePromote(id: string) {
		promoteBusy = true;
		error = null;
		feedback = null;
		createdInviteUrl = null;
		try {
			const res = await promoteBoardTrial(id, {
				tariff: promoteTariff,
				paymentInterval: promoteInterval,
				createInvite: promoteCreateInvite,
				inviteRole: 'member',
			});
			feedback = `Vollaufnahme erfolgreich! Neue Mitglieds-Nr.: ${res.memberNumber}, Beitrag ${res.year}: ${formatCentsEur(res.amountDueCents)}.`;
			createdInviteUrl = res.invitation?.inviteUrl ?? null;
			promotingId = null;
			await loadTrials();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Vollaufnahme fehlgeschlagen.';
		} finally {
			promoteBusy = false;
		}
	}
</script>

<svelte:head>
	<title>Schnupperer – Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-6">
	<div class="border-l-4 border-[var(--chorisma-yellow)] pl-4">
		<h1 class="text-2xl font-bold">Schnupperer</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Automatische Zählung der 1.–4. Probe über die Proben-Anwesenheit und 1-Klick-Vollaufnahme.
		</p>
	</div>

	<form
		onsubmit={handleCreate}
		class="border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3"
	>
		<h2 class="text-base font-bold">Neuen Schnupperer erfassen</h2>
		<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
			<input
				type="text"
				required
				aria-label="Vorname"
				bind:value={newFirstName}
				placeholder="Vorname *"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			/>
			<input
				type="text"
				required
				aria-label="Nachname"
				bind:value={newLastName}
				placeholder="Nachname *"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			/>
			<select
				bind:value={newVoiceGroup}
				aria-label="Stimmgruppe"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			>
				<option value="">Stimmgruppe offen</option>
				{#each VOICE_GROUPS as vg}
					<option value={vg}>{vg}</option>
				{/each}
			</select>
			<input
				type="email"
				aria-label="E-Mail-Adresse (optional)"
				bind:value={newEmail}
				placeholder="E-Mail (für späteren Invite)"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			/>
			<input
				type="tel"
				aria-label="Telefonnummer (optional)"
				bind:value={newPhone}
				placeholder="Telefon"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			/>
		</div>
		<button
			type="submit"
			disabled={creating}
			class="min-h-[42px] px-5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer"
		>
			{creating ? 'Speichere …' : 'Schnupperer anlegen'}
		</button>
	</form>

	<div
		role="status"
		aria-live="polite"
		class={feedback
			? 'p-4 bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm space-y-2'
			: 'sr-only'}
	>
		{#if feedback}
			<p class="font-semibold">{feedback}</p>
			{#if createdInviteUrl}
				<p class="text-xs break-all">
					Einladungslink: <code class="bg-white/70 px-1.5 py-0.5">{createdInviteUrl}</code>
				</p>
			{/if}
		{/if}
	</div>
	{#if error}
		<div role="alert" class="p-3 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm">
			{error}
		</div>
	{/if}

	{#if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Schnupperer …</p>
	{:else if trials.length === 0}
		<p class="text-sm text-[var(--color-ink-muted)]">Aktuell keine Schnupperer eingetragen.</p>
	{:else}
		<div class="space-y-3">
			{#each trials as t (t.id)}
				<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-4 space-y-3">
					<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
						<div>
							<div class="flex flex-wrap items-center gap-2">
								<strong class="text-base">{t.firstName} {t.lastName}</strong>
								<span
									class="px-2.5 py-0.5 text-xs font-bold {t.attendedCount >= 3
										? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
										: 'bg-[var(--color-info-bg)] text-[var(--color-info)]'}"
								>
									{t.attendedCount} / 4 Proben
								</span>
								<span class="px-2 py-0.5 text-xs bg-[var(--color-surface)] border border-[var(--color-border)]">
									{MEMBER_STATUS_LABELS[t.status]}
								</span>
							</div>
							<div class="text-xs text-[var(--color-ink-muted)] mt-1">
								{t.voiceGroup ?? 'Stimmgruppe offen'}
								{#if t.email}· {t.email}{/if}
								{#if t.phone}· {t.phone}{/if}
							</div>
							{#if t.attendedDates.length > 0}
								<div class="text-xs text-[var(--color-ink-muted)] mt-0.5">
									Besuchte Proben: {t.attendedDates.map(formatIsoDateDe).join(', ')}
								</div>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-2">
							<select
								aria-label="Schnupper-Status für {t.firstName} {t.lastName}"
								value={t.status}
								onchange={(e) =>
									handleStatusChange(
										t.id,
										(e.currentTarget as HTMLSelectElement).value as
											| 'trial'
											| 'trial_form_open'
											| 'trial_declined',
									)}
								class="min-h-[40px] px-2.5 text-xs bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
							>
								<option value="trial">Schnupperphase</option>
								<option value="trial_form_open">Formular ausgehändigt</option>
								<option value="trial_declined">Kein Beitritt</option>
							</select>
							<button
								type="button"
								aria-expanded={promotingId === t.id}
								aria-label="Vollaufnahme für {t.firstName} {t.lastName} vorbereiten"
								onclick={() =>
									(promotingId = promotingId === t.id ? null : t.id)}
								class="min-h-[40px] px-3.5 text-xs font-semibold bg-[var(--color-success)] text-white cursor-pointer"
							>
								Vollaufnahme
							</button>
						</div>
					</div>

					{#if promotingId === t.id}
						<div class="pt-3 border-t border-[var(--color-border)] bg-[var(--color-surface)] p-3.5 space-y-3">
							<p class="text-xs font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
								1-Klick-Vollaufnahme (vergibt nächste M-XXX-ID + legt Beitragsjahr an)
							</p>
							<div class="grid gap-3 sm:grid-cols-3">
								<div>
									<label for="tar-{t.id}" class="block text-xs font-semibold mb-1">Beitragstarif</label>
									<select
										id="tar-{t.id}"
										bind:value={promoteTariff}
										class="w-full min-h-[40px] px-2.5 bg-white border border-[var(--color-border-strong)] text-xs"
									>
										<option value="full">Vollzahler</option>
										<option value="reduced">Ermäßigt</option>
										<option value="exempt">Befreit</option>
									</select>
								</div>
								<div>
									<label for="int-{t.id}" class="block text-xs font-semibold mb-1">Zahlweise</label>
									<select
										id="int-{t.id}"
										bind:value={promoteInterval}
										class="w-full min-h-[40px] px-2.5 bg-white border border-[var(--color-border-strong)] text-xs"
									>
										<option value="yearly">Jährlich</option>
										<option value="half_yearly">Halbjährlich</option>
										<option value="quarterly">Vierteljährlich</option>
										<option value="monthly">Monatlich</option>
										<option value="none">Keine</option>
									</select>
								</div>
								<label class="flex items-center gap-2 text-xs pt-5 cursor-pointer">
									<input
										type="checkbox"
										bind:checked={promoteCreateInvite}
										disabled={!t.email}
										class="w-4 h-4 accent-[var(--color-primary)]"
									/>
									<span>
										{t.email ? 'Direkt Einladungslink erstellen' : 'Kein Invite (E-Mail fehlt)'}
									</span>
								</label>
							</div>
							<div class="flex gap-2">
								<button
									type="button"
									disabled={promoteBusy}
									onclick={() => handlePromote(t.id)}
									class="min-h-[40px] px-4 bg-[var(--color-success)] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
								>
									{promoteBusy ? 'Nehme auf …' : 'Jetzt als Mitglied aufnehmen'}
								</button>
								<button
									type="button"
									onclick={() => (promotingId = null)}
									class="min-h-[40px] px-4 border border-[var(--color-border-strong)] bg-white text-xs font-medium cursor-pointer"
								>
									Abbrechen
								</button>
							</div>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>
