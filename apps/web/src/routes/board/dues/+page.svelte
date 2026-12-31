<script lang="ts">
	import {
		formatCentsEur,
		formatIsoDateDe,
		TARIFF_LABELS,
	} from '@chorisma/shared';
	import {
		deleteDuesPayment,
		fetchBoardDues,
		recordDuesPayment,
		runDuesRollover,
		type BoardDuesResponse,
	} from '#lib/api/board.ts';

	const currentYear = new Date().getFullYear();
	let selectedYear = $state(currentYear);
	let data = $state<BoardDuesResponse | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let feedback = $state<string | null>(null);

	// Ratenzahlung erfassen
	let activeAssessmentId = $state<string | null>(null);
	let payEuro = $state('');
	let payDate = $state(new Date().toISOString().slice(0, 10));
	let payRef = $state('');
	let payBusy = $state(false);

	// Jahreswechsel-Assistent
	let showRollover = $state(false);
	let rolloverYear = $state(currentYear + 1);
	let rolloverFullEur = $state('200');
	let rolloverReducedEur = $state('130');
	let rolloverPassiveEur = $state('60');
	let rolloverBusy = $state(false);

	async function loadDues() {
		loading = true;
		error = null;
		try {
			data = await fetchBoardDues(selectedYear);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadDues();
	});

	async function handleRecordPayment(event: SubmitEvent) {
		event.preventDefault();
		if (!activeAssessmentId) return;
		const parsedEur = Number.parseFloat(payEuro.replace(',', '.'));
		if (Number.isNaN(parsedEur) || parsedEur <= 0) {
			error = 'Bitte gültigen Euro-Betrag eingeben.';
			return;
		}
		payBusy = true;
		error = null;
		feedback = null;
		try {
			await recordDuesPayment({
				assessmentId: activeAssessmentId,
				amountCents: Math.round(parsedEur * 100),
				paidAt: payDate,
				method: 'bank_transfer',
				reference: payRef.trim() || undefined,
			});
			activeAssessmentId = null;
			payEuro = '';
			payRef = '';
			feedback = 'Zahlung verbucht.';
			await loadDues();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Buchung fehlgeschlagen.';
		} finally {
			payBusy = false;
		}
	}

	async function handleDeletePayment(paymentId: string) {
		try {
			await deleteDuesPayment(paymentId);
			feedback = 'Zahlung storniert.';
			await loadDues();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Storno fehlgeschlagen.';
		}
	}

	async function handleRollover(event: SubmitEvent) {
		event.preventDefault();
		rolloverBusy = true;
		error = null;
		feedback = null;
		try {
			const res = await runDuesRollover({
				targetYear: rolloverYear,
				fullAmountCents: Math.round(
					Number.parseFloat(rolloverFullEur.replace(',', '.')) * 100,
				),
				reducedAmountCents: Math.round(
					Number.parseFloat(rolloverReducedEur.replace(',', '.')) * 100,
				),
				passiveAmountCents: Math.round(
					Number.parseFloat(rolloverPassiveEur.replace(',', '.')) * 100,
				),
			});
			feedback = `Jahreswechsel ${res.targetYear} abgeschlossen: ${res.createdCount} Beitragskonten neu angelegt (${res.skippedCount} bereits vorhanden).`;
			selectedYear = res.targetYear;
			showRollover = false;
			await loadDues();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Jahreswechsel fehlgeschlagen.';
		} finally {
			rolloverBusy = false;
		}
	}
</script>

<svelte:head>
	<title>Beiträge & Jahreswechsel – Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-6">
	<div class="border-l-4 border-[var(--chorisma-sky)] pl-4 flex flex-wrap items-end justify-between gap-3">
		<div>
			<h1 class="text-2xl font-bold">Beiträge & Jahreswechsel</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Jahressätze, Ratenzahlungen, Salden und automatischer Jahreswechsel-Assistent.
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<select
				aria-label="Beitragsjahr wählen"
				bind:value={selectedYear}
				class="min-h-[42px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm font-semibold"
			>
				{#each Array.from(new Set([...(data?.availableYears ?? []), currentYear, currentYear + 1])).sort((a, b) => b - a) as y}
					<option value={y}>Beitragsjahr {y}</option>
				{/each}
			</select>
			<button
				type="button"
				aria-expanded={showRollover}
				onclick={() => (showRollover = !showRollover)}
				class="min-h-[42px] px-4 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer"
			>
				Jahreswechsel-Assistent
			</button>
		</div>
	</div>

	{#if showRollover}
		<form
			onsubmit={handleRollover}
			class="border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4"
		>
			<h2 class="text-base font-bold">Neues Beitragsjahr anlegen (Jahreswechsel)</h2>
			<p class="text-xs text-[var(--color-ink-muted)]">
				Speichert die Sätze für das Zieljahr und legt automatisch für alle aktiven und
				passiven Mitglieder das Beitragssoll an (bestehende Einträge bleiben unberührt).
			</p>
			<div class="grid gap-3 sm:grid-cols-4">
				<div>
					<label for="ro-year" class="block text-xs font-semibold mb-1">Zieljahr</label>
					<input
						id="ro-year"
						type="number"
						min="2020"
						max="2100"
						required
						bind:value={rolloverYear}
						class="w-full min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
					/>
				</div>
				<div>
					<label for="ro-full" class="block text-xs font-semibold mb-1">Vollzahler (€)</label>
					<input
						id="ro-full"
						type="text"
						required
						bind:value={rolloverFullEur}
						class="w-full min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
					/>
				</div>
				<div>
					<label for="ro-red" class="block text-xs font-semibold mb-1">Ermäßigt (€)</label>
					<input
						id="ro-red"
						type="text"
						required
						bind:value={rolloverReducedEur}
						class="w-full min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
					/>
				</div>
				<div>
					<label for="ro-pas" class="block text-xs font-semibold mb-1">Passiv (€)</label>
					<input
						id="ro-pas"
						type="text"
						required
						bind:value={rolloverPassiveEur}
						class="w-full min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
					/>
				</div>
			</div>
			<button
				type="submit"
				disabled={rolloverBusy}
				class="min-h-[44px] px-5 bg-[var(--color-success)] text-white text-sm font-semibold cursor-pointer"
			>
				{rolloverBusy ? 'Erstelle Beitragsjahr …' : `Jahreswechsel ${rolloverYear} ausführen`}
			</button>
		</form>
	{/if}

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
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Beitragsübersicht …</p>
	{:else if data}
		<div class="grid gap-4 grid-cols-3">
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Soll {data.year}</span>
				<strong class="text-xl font-bold">{formatCentsEur(data.totals.totalDueCents)}</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Bezahlt</span>
				<strong class="text-xl font-bold text-[var(--color-success)]">
					{formatCentsEur(data.totals.totalPaidCents)}
				</strong>
			</div>
			<div class="border border-[var(--color-border)] p-4 bg-[var(--color-canvas)]">
				<span class="text-xs text-[var(--color-ink-muted)] block">Offen</span>
				<strong class="text-xl font-bold text-[var(--color-warning)]">
					{formatCentsEur(data.totals.totalOpenCents)}
				</strong>
			</div>
		</div>

		{#if data.items.length === 0}
			<div class="p-5 border border-[var(--color-border)] bg-[var(--color-surface)] text-sm text-[var(--color-ink-muted)]">
				Für {data.year} wurden noch keine Beitragskonten angelegt. Nutze oben den
				<strong>Jahreswechsel-Assistenten</strong>.
			</div>
		{:else}
			<div class="border border-[var(--color-border)] divide-y divide-[var(--color-border)] bg-[var(--color-canvas)]">
				{#each data.items as item (item.assessmentId)}
					<div class="p-4 space-y-2.5">
						<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
							<div>
								<div class="font-semibold text-sm">
									{item.firstName} {item.lastName}
									<span class="text-xs font-normal text-[var(--color-ink-muted)]">
										· {item.memberNumber ?? '–'} · {TARIFF_LABELS[item.tariff]}
									</span>
								</div>
								<div class="text-xs text-[var(--color-ink-muted)]">
									Soll: <strong>{formatCentsEur(item.amountDueCents)}</strong> · Bezahlt:
									<strong class="text-[var(--color-success)]">{formatCentsEur(item.amountPaidCents)}</strong>
								</div>
							</div>

							<div class="flex items-center gap-2">
								{#if item.balanceCents <= 0}
									<span class="px-2.5 py-1 text-xs font-semibold bg-[var(--color-success-bg)] text-[var(--color-success)]">
										Ausgeglichen
									</span>
								{:else}
									<span class="px-2.5 py-1 text-xs font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
										Offen: {formatCentsEur(item.balanceCents)}
									</span>
								{/if}
								<button
									type="button"
									aria-expanded={activeAssessmentId === item.assessmentId}
									aria-label="Zahlung für {item.firstName} {item.lastName} erfassen"
									onclick={() => {
										activeAssessmentId =
											activeAssessmentId === item.assessmentId
												? null
												: item.assessmentId;
										payEuro =
											item.balanceCents > 0
												? (item.balanceCents / 100).toFixed(2)
												: '';
									}}
									class="min-h-[36px] px-3 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
								>
									+ Zahlung
								</button>
							</div>
						</div>

						{#if item.payments.length > 0}
							<div class="flex flex-wrap gap-2 text-xs">
								{#each item.payments as p (p.id)}
									<span class="inline-flex items-center gap-1.5 px-2 py-1 bg-[var(--color-surface)] border border-[var(--color-border)]">
										{formatIsoDateDe(p.paidAt)}: <strong>{formatCentsEur(p.amountCents)}</strong>
										{#if p.reference}({p.reference}){/if}
										<button
											type="button"
											title="Zahlung stornieren"
											aria-label="Zahlung vom {formatIsoDateDe(p.paidAt)} über {formatCentsEur(p.amountCents)} für {item.firstName} {item.lastName} stornieren"
											onclick={() => handleDeletePayment(p.id)}
											class="text-[var(--color-danger)] font-bold ml-1 cursor-pointer"
										>
											<span aria-hidden="true">×</span>
										</button>
									</span>
								{/each}
							</div>
						{/if}

						{#if activeAssessmentId === item.assessmentId}
							<form
								onsubmit={handleRecordPayment}
								aria-label="Zahlung für {item.firstName} {item.lastName} verbuchen"
								class="p-3 bg-[var(--color-surface)] border border-[var(--color-border)] grid gap-2 sm:grid-cols-4"
							>
								<input
									type="text"
									required
									aria-label="Betrag in Euro"
									bind:value={payEuro}
									placeholder="Betrag in € (z. B. 100.00)"
									class="min-h-[38px] px-2.5 bg-white border border-[var(--color-border-strong)] text-xs"
								/>
								<input
									type="date"
									required
									aria-label="Zahlungsdatum"
									bind:value={payDate}
									class="min-h-[38px] px-2.5 bg-white border border-[var(--color-border-strong)] text-xs"
								/>
								<input
									type="text"
									aria-label="Verwendungszweck (optional)"
									bind:value={payRef}
									placeholder="Verwendungszweck (optional)"
									class="min-h-[38px] px-2.5 bg-white border border-[var(--color-border-strong)] text-xs"
								/>
								<button
									type="submit"
									disabled={payBusy}
									class="min-h-[38px] px-3 bg-[var(--color-primary)] text-white text-xs font-semibold cursor-pointer"
								>
									Verbuchen
								</button>
							</form>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
	{/if}
</div>
