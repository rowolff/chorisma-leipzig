<script lang="ts">
	import { tick } from 'svelte';
	import {
		CHOIR_RESOURCES,
		formatCentsEur,
		formatIsoDateDe,
		getPaymentDueDateInfo,
		hasPermission,
		NEWS_CATEGORY_LABELS,
		type NewsCategory,
		type UpcomingRehearsal,
	} from '@chorisma/shared';
	import {
		fetchNewsFeed,
		type NewsPostItem,
	} from '#lib/api/news.ts';
	import {
		fetchUpcomingRehearsals,
		submitRehearsalRsvp,
	} from '#lib/api/rehearsals.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import { sessionStore } from '#lib/state/session.svelte.ts';

	let rehearsals = $state<UpcomingRehearsal[]>([]);
	let loadingRehearsals = $state(true);
	let newsPosts = $state<NewsPostItem[]>([]);
	let loadingNews = $state(true);
	let rsvpBusy = $state(false);
	let rsvpFeedback = $state<string | null>(null);
	let excuseNote = $state('');
	let showNoteInput = $state(false);
	let noteToggleBtn = $state<HTMLButtonElement | null>(null);
	let noteEditorEl = $state<HTMLDivElement | null>(null);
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
	const canManageNews = $derived(
		sessionStore.user
			? hasPermission(sessionStore.user.role, 'news:manage')
			: false,
	);
	const paymentDueInfo = $derived(
		member && member.tariff !== 'exempt' && member.paymentInterval !== 'none'
			? getPaymentDueDateInfo(member.paymentInterval)
			: null,
	);

	function formatNewsDate(ts: number): string {
		return new Date(ts).toLocaleDateString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
		});
	}

	function categoryAccent(cat: NewsCategory): string {
		switch (cat) {
			case 'concert':
				return 'var(--chorisma-purple)';
			case 'rehearsal':
				return 'var(--chorisma-steel)';
			case 'event':
				return 'var(--chorisma-orange)';
			default:
				return 'var(--chorisma-sky)';
		}
	}

	function categoryBadgeTextClass(cat: NewsCategory): string {
		if (cat === 'rehearsal') return 'text-white';
		if (cat === 'concert') return 'text-black';
		return 'text-[var(--color-ink)]';
	}

	$effect(() => {
		if (!sessionStore.isAuthenticated) return;
		loadingRehearsals = true;
		loadingNews = true;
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

		fetchNewsFeed(undefined, 5, 'latest')
			.then((posts) => {
				newsPosts = posts;
			})
			.catch(() => {
				newsPosts = [];
			})
			.finally(() => {
				loadingNews = false;
			});
	});

	async function updateRsvp(status: 'attending' | 'excused'): Promise<boolean> {
		if (!nextRehearsal) return false;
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
			return true;
		} catch (err) {
			rsvpFeedback =
				err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
			return false;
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
		<section class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-l-4 border-[var(--chorisma-steel)] pl-4 py-1">
			<div class="flex items-center gap-3.5 min-w-0">
				<Avatar
					name={member ? `${member.firstName} ${member.lastName}` : sessionStore.user.name}
					avatarUrl={member?.avatarUrl ?? null}
					size="lg"
				/>
				<div class="min-w-0">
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
				</div>
			</div>

			<a
				href={CHOIR_RESOURCES.sheetMusicAndLearningFiles.url}
				target="_blank"
				rel="noopener noreferrer"
				class="min-h-[46px] px-4 inline-flex items-center justify-center gap-2 bg-[var(--chorisma-steel)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold no-underline shrink-0 transition-colors"
			>
				<span>{CHOIR_RESOURCES.sheetMusicAndLearningFiles.label}</span>
				<span aria-hidden="true">↗</span>
				<span class="sr-only"> (öffnet in neuem Tab)</span>
			</a>
		</section>

		<!-- Kompakte Proben-Leiste: 1-Klick-Zusage/Abmeldung direkt erreichbar -->
		<section
			aria-labelledby="next-rehearsal-heading"
			class="border border-[var(--color-border)] border-l-4 border-l-[var(--chorisma-steel)] bg-[var(--color-canvas)] px-4 py-3.5"
		>
			{#if loadingRehearsals}
				<p class="text-sm text-[var(--color-ink-muted)]">Lade nächste Probe …</p>
			{:else if nextRehearsal}
				<div class="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
					<div class="min-w-0 space-y-0.5">
						<div class="flex flex-wrap items-center gap-2">
							<h2
								id="next-rehearsal-heading"
								class="text-xs font-bold uppercase tracking-wider text-[var(--chorisma-steel)]"
							>
								Nächste Probe
							</h2>
							{#if nextRehearsal.checkedInAt}
								<span class="px-2 py-0.5 text-xs font-semibold bg-[var(--color-success-bg)] text-[var(--color-success)]">
									Eingecheckt
								</span>
							{:else if nextRehearsal.myRsvpStatus === 'attending'}
								<span class="px-2 py-0.5 text-xs font-semibold bg-[var(--color-success-bg)] text-[var(--color-success)]">
									Zugesagt
								</span>
							{:else if nextRehearsal.myRsvpStatus === 'excused'}
								<span class="px-2 py-0.5 text-xs font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
									Abgemeldet
								</span>
							{:else}
								<span class="px-2 py-0.5 text-xs font-semibold bg-[var(--color-surface)] text-[var(--color-ink-muted)]">
									Offen
								</span>
							{/if}
						</div>
						<p class="text-sm font-semibold text-[var(--color-ink)]">
							Do, {formatIsoDateDe(nextRehearsal.rehearsalDate)} · {nextRehearsal.startTime}–{nextRehearsal.endTime} Uhr
							<span class="font-normal text-[var(--color-ink-muted)]">
								– {nextRehearsal.title}{#if nextRehearsal.location} ({nextRehearsal.location}){/if}
							</span>
						</p>
						{#if nextRehearsal.myRsvpStatus === 'excused' && nextRehearsal.myRsvpNote && !showNoteInput}
							<p class="text-xs text-[var(--color-ink-muted)]">
								Notiz: {nextRehearsal.myRsvpNote}
							</p>
						{/if}
					</div>

					<div class="flex flex-wrap items-center gap-2 shrink-0">
						<button
							type="button"
							disabled={rsvpBusy}
							aria-pressed={nextRehearsal.myRsvpStatus === 'attending'}
							onclick={async () => {
								const ok = await updateRsvp('attending');
								if (ok) showNoteInput = false;
							}}
							class="min-h-[40px] px-3.5 text-xs sm:text-sm font-semibold cursor-pointer transition-colors {nextRehearsal.myRsvpStatus === 'attending'
								? 'bg-[var(--color-success)] text-white'
								: 'bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white'}"
						>
							Ich komme
						</button>
						<button
							type="button"
							disabled={rsvpBusy}
							aria-pressed={nextRehearsal.myRsvpStatus === 'excused'}
							onclick={() => updateRsvp('excused')}
							class="min-h-[40px] px-3.5 text-xs sm:text-sm font-semibold cursor-pointer border transition-colors {nextRehearsal.myRsvpStatus === 'excused'
								? 'bg-[var(--color-warning-bg)] text-[var(--color-warning)] border-[var(--color-warning)]'
								: 'bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-ink)] border-[var(--color-border-strong)]'}"
						>
							Abmelden
						</button>
						<button
							type="button"
							bind:this={noteToggleBtn}
							aria-expanded={showNoteInput}
							aria-controls="rsvp-note-panel"
							onclick={() => (showNoteInput = !showNoteInput)}
							class="min-h-[40px] px-3 text-xs font-medium border border-[var(--color-border)] bg-[var(--color-canvas)] hover:bg-[var(--color-surface)] text-[var(--color-ink-muted)] cursor-pointer"
						>
							{showNoteInput ? 'Notiz schließen' : excuseNote.trim() ? 'Notiz bearbeiten' : '+ Notiz'}
						</button>
					</div>
				</div>

				{#if showNoteInput}
					<div
						id="rsvp-note-panel"
						bind:this={noteEditorEl}
						class="mt-3 pt-3 border-t border-[var(--color-border)] flex flex-col sm:flex-row gap-2 sm:items-end"
					>
						<div class="flex-1">
							<label for="rsvp-note" class="block text-xs font-medium text-[var(--color-ink-muted)] mb-1">
								Optionale Notiz bei Abmeldung
							</label>
							<input
								id="rsvp-note"
								type="text"
								bind:value={excuseNote}
								placeholder="z. B. Dienstreise oder erkältet"
								class="w-full min-h-[40px] px-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
							/>
						</div>
						<button
							type="button"
							disabled={rsvpBusy}
							onclick={async () => {
								const startedInEditor =
									noteEditorEl?.contains(document.activeElement) ?? false;
								const ok = await updateRsvp('excused');
								if (!ok) return;
								const focusUnmoved =
									startedInEditor &&
									(!document.activeElement ||
										document.activeElement === document.body ||
										(noteEditorEl?.contains(document.activeElement) ?? false));
								showNoteInput = false;
								if (focusUnmoved) {
									await tick();
									noteToggleBtn?.focus();
								}
							}}
							class="min-h-[40px] px-4 text-xs font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)] border border-[var(--color-warning)] cursor-pointer shrink-0"
						>
							Mit Notiz abmelden
						</button>
					</div>
				{/if}

				{#if rsvpFeedback}
					<p role="status" class="mt-2 text-xs text-[var(--color-info)] font-medium">
						{rsvpFeedback}
					</p>
				{/if}
			{:else}
				<div class="flex items-center gap-2">
					<h2
						id="next-rehearsal-heading"
						class="text-xs font-bold uppercase tracking-wider text-[var(--chorisma-steel)]"
					>
						Nächste Probe
					</h2>
					<span class="text-sm text-[var(--color-ink-muted)]">
						Aktuell ist keine kommende Probe geplant.
					</span>
				</div>
			{/if}
		</section>

		<!-- Aktuelle News (kompakt: die neuesten 5 Beiträge, ohne Filter) -->
		<section class="space-y-4" aria-labelledby="newsfeed-heading">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div class="flex items-center gap-2">
					<span
						class="inline-block w-2.5 h-2.5"
						style="background: var(--chorisma-orange)"
						aria-hidden="true"
					></span>
					<h2 id="newsfeed-heading" class="text-xl font-bold">
						Aktuelle News
					</h2>
				</div>
				<div class="flex flex-wrap items-center gap-2">
					{#if canManageNews}
						<a
							href="/board/news"
							class="min-h-[38px] px-3.5 inline-flex items-center text-xs font-semibold bg-[var(--chorisma-purple)] text-black no-underline hover:opacity-90"
						>
							+ Beitrag verwalten
						</a>
					{/if}
					<a
						href="/news"
						class="min-h-[38px] px-3.5 inline-flex items-center text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-ink)] no-underline"
					>
						Alle News &amp; Diskussionen →
					</a>
				</div>
			</div>

			{#if loadingNews}
				<p class="text-sm text-[var(--color-ink-muted)] py-4">
					Lade aktuelle Chor-News …
				</p>
			{:else if newsPosts.length === 0}
				<div class="border border-[var(--color-border)] bg-[var(--color-surface)] p-5 text-sm text-[var(--color-ink-muted)]">
					Aktuell gibt es noch keine News-Beiträge.
				</div>
			{:else}
				<ul
					role="list"
					class="divide-y divide-[var(--color-border)] border border-[var(--color-border)] bg-[var(--color-canvas)] list-none m-0 p-0"
				>
					{#each newsPosts as post (post.id)}
						<li>
							<a
								href="/news/{post.id}"
								class="block p-4 hover:bg-[var(--color-surface)] no-underline transition-colors"
								style="border-left: 4px solid {categoryAccent(post.category)}"
							>
								<div class="flex flex-wrap items-center justify-between gap-2">
									<div class="flex flex-wrap items-center gap-2 text-xs">
										<span
											class="px-2 py-0.5 font-semibold {categoryBadgeTextClass(post.category)}"
											style="background: {categoryAccent(post.category)}"
										>
											{NEWS_CATEGORY_LABELS[post.category]}
										</span>
										{#if post.pinned}
											<span class="px-2 py-0.5 font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
												Angepinnt
											</span>
										{/if}
										<span class="text-[var(--color-ink-muted)]">
											{formatNewsDate(post.publishedAt)} · {post.authorName}
										</span>
									</div>
									<div class="flex items-center gap-2 text-xs text-[var(--color-ink-muted)]">
										{#if post.attachments.length > 0}
											<span class="px-1.5 py-0.5 bg-[var(--color-danger-bg)] text-[var(--color-danger)] font-semibold text-[11px]">
												{post.attachments.length} PDF
											</span>
										{/if}
										<span class="px-2 py-0.5 bg-[var(--color-surface)] border border-[var(--color-border)] font-medium text-[var(--color-ink)]">
											{post.commentCount} {post.commentCount === 1 ? 'Kommentar' : 'Kommentare'}
										</span>
									</div>
								</div>
								<h3 class="text-base font-bold text-[var(--color-ink)] mt-1.5">
									{post.title}
								</h3>
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<!-- Persönlicher Beitragsstatus (ganz unten, kompakt 2-spaltig auf Desktop) -->
		<section
			aria-labelledby="dues-heading"
			class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5"
		>
			<div class="flex flex-wrap items-center justify-between gap-2 mb-4">
				<div class="flex items-center gap-2">
					<span
						class="inline-block w-2.5 h-2.5"
						style="background: var(--chorisma-amber)"
						aria-hidden="true"
					></span>
					<h2 id="dues-heading" class="text-lg font-bold">
						Mein Beitrag{#if dues} · {dues.year}{/if}
					</h2>
				</div>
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

			<div class="grid gap-5 md:grid-cols-2">
				<div>
					{#if dues}
						<dl class="space-y-2 text-sm">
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
				</div>

				<div class="space-y-3">
					{#if paymentDueInfo}
						<div class="p-3 bg-[var(--color-info-bg)] border border-[var(--color-info)]/20 text-xs space-y-0.5">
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

					<div>
						<button
							type="button"
							aria-expanded={showBankDetails}
							aria-controls="club-bank-details"
							onclick={() => (showBankDetails = !showBankDetails)}
							class="min-h-[40px] px-3 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-ink)] cursor-pointer"
						>
							{showBankDetails ? 'Kontoverbindung ausblenden' : 'Kontoverbindung anzeigen'}
						</button>

						{#if showBankDetails}
							<div
								id="club-bank-details"
								class="mt-3 p-3.5 bg-[var(--color-surface)] border border-[var(--color-border)] text-xs space-y-1.5"
							>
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
								<div class="pt-2 flex items-center justify-end gap-2">
									<span class="sr-only" role="status" aria-live="polite">
										{copiedIban ? 'IBAN wurde in die Zwischenablage kopiert.' : ''}
									</span>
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
			</div>

			<div class="mt-4 pt-3 border-t border-[var(--color-border)] flex justify-between items-center text-xs text-[var(--color-ink-muted)]">
				<span>Fragen zum Beitrag? Vorstand kontaktieren.</span>
				<a href="/me" class="font-semibold">Mein Profil →</a>
			</div>
		</section>
	</div>
{/if}
