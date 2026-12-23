<script lang="ts">
	import {
		formatCentsEur,
		formatIsoDateDe,
		getPaymentDueDateInfo,
		type UpcomingRehearsal,
	} from '@chorisma/shared';
	import {
		fetchUpcomingRehearsals,
		submitRehearsalRsvp,
	} from '$lib/api/rehearsals';
	import { sessionStore } from '$lib/state/session.svelte';

	let rehearsals = $state<UpcomingRehearsal[]>([]);
	let loadingRehearsals = $state(true);
	let rsvpBusy = $state(false);
	let rsvpFeedback = $state<string | null>(null);
	let excuseNote = $state('');
	let showBankDetails = $state(false);
	let copiedIban = $state(false);

	const CLUB_BANK_DETAILS = {
		bank: 'Commerzbank',
		holder: 'CHORisma Leipzig e.V.',
		iban: 'DE42 8604 0000 0251 1483 00',
		bic: 'COBADEFFXXX',
	} as const;

	async function copyIban() {
		await navigator.clipboard.writeText(CLUB_BANK_DETAILS.iban.replace(/\s+/g, ''));
		copiedIban = true;
		setTimeout(() => {
			copiedIban = false;
		}, 2000);
	}

	const nextRehearsal = $derived(rehearsals[0] ?? null);
	const member = $derived(sessionStore.profile?.member ?? null);
	const dues = $derived(sessionStore.profile?.dues ?? null);
	const paymentDueInfo = $derived(
		member && member.tariff !== 'exempt' && member.paymentInterval !== 'none'
			? getPaymentDueDateInfo(member.paymentInterval)
			: null,
	);

	$effect(() => {
		if (!sessionStore.isAuthenticated) return;
		loadingRehearsals = true;
		fetchUpcomingRehearsals()
			.then((rows) => {
				rehearsals = rows;
				excuseNote = rows[0]?.myRsvpNote ?? '';
			})
			.catch(() => {
				rehearsals = [];
			})
			.finally(() => {
				loadingRehearsals = false;
			});
	});

	async function updateRsvp(status: 'attending' | 'excused') {
		if (!nextRehearsal) return;
		rsvpBusy = true;
		rsvpFeedback = null;
		try {
			await submitRehearsalRsvp(nextRehearsal.id, {
				status,
				note: status === 'excused' ? excuseNote.trim() || undefined : undefined,
			});
			rehearsals = rehearsals.map((r, idx) =>
				idx === 0
					? {
							...r,
							myRsvpStatus: status,
							myRsvpNote: status === 'excused' ? excuseNote.trim() || null : null,
						}
					: r,
			);
			rsvpFeedback =
				status === 'attending'
					? 'Deine Zusage wurde gespeichert.'
					: 'Deine Abmeldung wurde gespeichert.';
		} catch (err) {
			rsvpFeedback =
				err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
		} finally {
			rsvpBusy = false;
		}
	}
</script>

<svelte:head>
	<title>Start – CHORisma Leipzig</title>
</svelte:head>

{#if sessionStore.user}
	<div class="space-y-6">
		<section class="border-l-4 border-[var(--chorisma-steel)] pl-4 py-1">
			<h1 class="text-2xl md:text-3xl font-bold tracking-tight">
				Hallo {member?.nameTag || member?.firstName || sessionStore.user.name}!
			</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				{#if member?.voiceGroup}
					Stimmgruppe: <strong class="text-[var(--color-ink)]">{member.voiceGroup}</strong>
					{#if member.memberNumber}
						· Mitglieds-Nr. {member.memberNumber}
					{/if}
				{:else}
					Willkommen in der CHORisma-Vereins-App.
				{/if}
			</p>
		</section>

		<div class="grid gap-5 md:grid-cols-2">
			<!-- Nächste Donnerstagsprobe -->
			<section class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 flex flex-col justify-between">
				<div>
					<div class="flex items-center justify-between gap-2 mb-3">
						<span class="text-xs font-bold uppercase tracking-wider text-[var(--chorisma-steel)]">
							Nächste Probe
						</span>
						{#if nextRehearsal}
							{#if nextRehearsal.checkedInAt}
								<span class="px-2.5 py-0.5 text-xs font-semibold bg-[var(--color-success-bg)] text-[var(--color-success)]">
									Eingecheckt
								</span>
							{:else if nextRehearsal.myRsvpStatus === 'attending'}
								<span class="px-2.5 py-0.5 text-xs font-semibold bg-[var(--color-success-bg)] text-[var(--color-success)]">
									Zugesagt
								</span>
							{:else if nextRehearsal.myRsvpStatus === 'excused'}
								<span class="px-2.5 py-0.5 text-xs font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
									Abgemeldet
								</span>
							{:else}
								<span class="px-2.5 py-0.5 text-xs font-semibold bg-[var(--color-surface)] text-[var(--color-ink-muted)]">
									Offen
								</span>
							{/if}
						{/if}
					</div>

					{#if loadingRehearsals}
						<p class="text-sm text-[var(--color-ink-muted)]">Lade nächste Probe …</p>
					{:else if nextRehearsal}
						<h2 class="text-xl font-bold">{nextRehearsal.title}</h2>
						<p class="text-sm text-[var(--color-ink-muted)] mt-1">
							Donnerstag, <strong class="text-[var(--color-ink)]">{formatIsoDateDe(nextRehearsal.rehearsalDate)}</strong>
							· {nextRehearsal.startTime}–{nextRehearsal.endTime} Uhr
						</p>
						{#if nextRehearsal.location}
							<p class="text-sm text-[var(--color-ink-muted)] mt-0.5">
								Ort: {nextRehearsal.location}
							</p>
						{/if}

						<div class="mt-4">
							<label for="rsvp-note" class="block text-xs font-medium text-[var(--color-ink-muted)] mb-1">
								Optionale Notiz bei Abmeldung
							</label>
							<input
								id="rsvp-note"
								type="text"
								bind:value={excuseNote}
								placeholder="z. B. Dienstreise oder erkältet"
								class="w-full min-h-[42px] px-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
							/>
						</div>
					{:else}
						<p class="text-sm text-[var(--color-ink-muted)]">
							Aktuell ist keine kommende Probe geplant.
						</p>
					{/if}
				</div>

				{#if nextRehearsal}
					<div class="mt-4 space-y-2">
						<div class="grid grid-cols-2 gap-2.5">
							<button
								type="button"
								disabled={rsvpBusy}
								onclick={() => updateRsvp('attending')}
								class="min-h-[44px] px-3 text-sm font-semibold cursor-pointer transition-colors {nextRehearsal.myRsvpStatus === 'attending'
									? 'bg-[var(--color-success)] text-white'
									: 'bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white'}"
							>
								Ich komme
							</button>
							<button
								type="button"
								disabled={rsvpBusy}
								onclick={() => updateRsvp('excused')}
								class="min-h-[44px] px-3 text-sm font-semibold cursor-pointer border transition-colors {nextRehearsal.myRsvpStatus === 'excused'
									? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)] border-[var(--color-warning)]'
									: 'bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-ink)] border-[var(--color-border-strong)]'}"
							>
								Abmelden
							</button>
						</div>
						{#if rsvpFeedback}
							<p class="text-xs text-[var(--color-info)] font-medium">{rsvpFeedback}</p>
						{/if}
					</div>
				{/if}
			</section>

			<!-- Persönlicher Beitragsstatus -->
			<section class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 flex flex-col justify-between">
				<div>
					<div class="flex items-center justify-between gap-2 mb-3">
						<span class="text-xs font-bold uppercase tracking-wider text-[var(--chorisma-amber)]">
							Mein Beitrag
						</span>
						{#if dues}
							{#if dues.balanceCents <= 0}
								<span class="px-2.5 py-0.5 text-xs font-semibold bg-[var(--color-success-bg)] text-[var(--color-success)]">
									Ausgeglichen
								</span>
							{:else}
								<span class="px-2.5 py-0.5 text-xs font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
									Offen: {formatCentsEur(dues.balanceCents)}
								</span>
							{/if}
						{/if}
					</div>

					{#if dues}
						<h2 class="text-xl font-bold">Beitragsjahr {dues.year}</h2>
						<dl class="mt-4 space-y-2 text-sm">
							<div class="flex justify-between py-1.5 border-b border-[var(--color-border)]">
								<dt class="text-[var(--color-ink-muted)]">Jahresbeitrag (Soll)</dt>
								<dd class="font-semibold">{formatCentsEur(dues.amountDueCents)}</dd>
							</div>
							<div class="flex justify-between py-1.5 border-b border-[var(--color-border)]">
								<dt class="text-[var(--color-ink-muted)]">Bereits bezahlt</dt>
								<dd class="font-semibold text-[var(--color-success)]">
									{formatCentsEur(dues.amountPaidCents)}
								</dd>
							</div>
							<div class="flex justify-between py-1.5">
								<dt class="text-[var(--color-ink-muted)]">Offener Saldo</dt>
								<dd class="font-bold">
									{formatCentsEur(Math.max(0, dues.balanceCents))}
								</dd>
							</div>
						</dl>
					{:else}
						<p class="text-sm text-[var(--color-ink-muted)]">
							Für dein Profil liegt aktuell kein offenes Beitragsjahr vor.
						</p>
					{/if}

					{#if paymentDueInfo}
						<div class="mt-3 p-3 bg-[var(--color-info-bg)] border border-[var(--color-info)]/20 text-xs space-y-0.5">
							<div class="flex justify-between gap-2">
								<span class="text-[var(--color-ink-muted)]">Zahlungsweise</span>
								<strong class="text-[var(--color-ink)]">{paymentDueInfo.intervalLabel}</strong>
							</div>
							{#if paymentDueInfo.nextDueDateDe}
								<div class="flex justify-between gap-2">
									<span class="text-[var(--color-ink-muted)]">Nächster Stichtag</span>
									<strong class="text-[var(--color-info)]">
										bis {paymentDueInfo.nextDueDateDe}
									</strong>
								</div>
							{/if}
							{#if paymentDueInfo.scheduleSummary}
								<p class="text-[11px] text-[var(--color-ink-muted)] pt-0.5">
									Fälligkeit: {paymentDueInfo.scheduleSummary}
								</p>
							{/if}
						</div>
					{/if}

					<div class="mt-4">
						<button
							type="button"
							aria-expanded={showBankDetails}
							onclick={() => (showBankDetails = !showBankDetails)}
							class="min-h-[40px] px-3 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-ink)] cursor-pointer"
						>
							{showBankDetails ? 'Kontoverbindung ausblenden' : 'Kontoverbindung anzeigen'}
						</button>

						{#if showBankDetails}
							<div class="mt-3 p-3.5 bg-[var(--color-surface)] border border-[var(--color-border)] text-xs space-y-1.5">
								<div class="flex justify-between gap-2">
									<span class="text-[var(--color-ink-muted)]">Konto</span>
									<strong class="text-right">{CLUB_BANK_DETAILS.bank}</strong>
								</div>
								<div class="flex justify-between gap-2">
									<span class="text-[var(--color-ink-muted)]">Kontoinhaber</span>
									<strong class="text-right">{CLUB_BANK_DETAILS.holder}</strong>
								</div>
								<div class="flex justify-between gap-2">
									<span class="text-[var(--color-ink-muted)]">IBAN</span>
									<strong class="text-right font-mono">{CLUB_BANK_DETAILS.iban}</strong>
								</div>
								<div class="flex justify-between gap-2">
									<span class="text-[var(--color-ink-muted)]">BIC</span>
									<strong class="text-right font-mono">{CLUB_BANK_DETAILS.bic}</strong>
								</div>
								<div class="pt-2 flex justify-end">
									<button
										type="button"
										onclick={copyIban}
										class="min-h-[34px] px-3 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold cursor-pointer"
									>
										{copiedIban ? 'IBAN kopiert!' : 'IBAN kopieren'}
									</button>
								</div>
							</div>
						{/if}
					</div>
				</div>

				<div class="mt-4 pt-3 border-t border-[var(--color-border)] flex justify-between items-center text-xs text-[var(--color-ink-muted)]">
					<span>Fragen zum Beitrag? Vorstand kontaktieren.</span>
					<a href="/me" class="font-semibold">Mein Profil →</a>
				</div>
			</section>
		</div>

		<!-- Vorbereiteter Newsfeed-Platzhalter (Phase 2) -->
		<section class="border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface)] p-5">
			<div class="flex items-center gap-2 mb-2">
				<span
					class="inline-block w-2.5 h-2.5"
					style="background: var(--chorisma-purple)"
					aria-hidden="true"
				></span>
				<span class="text-xs font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
					Chor-Newsfeed · Vorschau (Phase 2)
				</span>
			</div>
			<h2 class="text-lg font-bold">Neuigkeiten, Konzertprogramme & PDFs</h2>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1 leading-relaxed">
				Hier erscheinen künftig alle aktuellen Beiträge von Vorstand und Chorleitung
				inklusive Noten-, Proben- und Konzertinfos als PDF-Anhang.
			</p>
		</section>
	</div>
{/if}
