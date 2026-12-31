<script lang="ts">
	import { page } from '$app/state';
	import QRCode from 'qrcode';
	import {
		formatIsoDateDe,
		REHEARSAL_STATUS_LABELS,
		type RehearsalStatus,
	} from '@chorisma/shared';
	import {
		fetchBoardRehearsalDetail,
		setManualCheckin,
		updateBoardRehearsal,
		type BoardRehearsalDetail,
	} from '#lib/api/board.ts';

	const rehearsalId = $derived(page.params.id ?? '');

	let detail = $state<BoardRehearsalDetail | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let qrDataUrl = $state<string | null>(null);
	let copied = $state(false);
	let busyMemberId = $state<string | null>(null);
	const TAB_ORDER = ['present', 'excused', 'unexcused', 'trials'] as const;
	type RehearsalTab = (typeof TAB_ORDER)[number];
	let activeTab = $state<RehearsalTab>('unexcused');
	let searchQuery = $state('');

	const normalizedSearch = $derived(searchQuery.trim().toLowerCase());
	const hasSearch = $derived(normalizedSearch.length > 0);

	function matchesSearch(
		member: {
			firstName: string;
			lastName: string;
			voiceGroup?: string | null;
			memberNumber?: string | null;
		},
		query: string,
	): boolean {
		if (!query) return true;
		const fullName = `${member.firstName} ${member.lastName}`.toLowerCase();
		const reverseName = `${member.lastName} ${member.firstName}`.toLowerCase();
		const voice = (member.voiceGroup ?? '').toLowerCase();
		const memberNo = (member.memberNumber ?? '').toLowerCase();
		return (
			fullName.includes(query) ||
			reverseName.includes(query) ||
			voice.includes(query) ||
			memberNo.includes(query)
		);
	}

	const filteredPresent = $derived(
		detail
			? detail.present.filter((m) => matchesSearch(m, normalizedSearch))
			: [],
	);
	const filteredExcused = $derived(
		detail
			? detail.excused.filter((m) => matchesSearch(m, normalizedSearch))
			: [],
	);
	const filteredUnexcused = $derived(
		detail
			? detail.unexcused.filter((m) => matchesSearch(m, normalizedSearch))
			: [],
	);
	const filteredTrials = $derived(
		detail
			? detail.trials.filter((m) => matchesSearch(m, normalizedSearch))
			: [],
	);
	const totalSearchMatches = $derived(
		filteredPresent.length +
			filteredExcused.length +
			filteredUnexcused.length +
			filteredTrials.length,
	);

	function handleTabKeydown(event: KeyboardEvent, current: RehearsalTab) {
		const idx = TAB_ORDER.indexOf(current);
		let nextIdx: number | null = null;
		if (event.key === 'ArrowRight') {
			nextIdx = (idx + 1) % TAB_ORDER.length;
		} else if (event.key === 'ArrowLeft') {
			nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
		} else if (event.key === 'Home') {
			nextIdx = 0;
		} else if (event.key === 'End') {
			nextIdx = TAB_ORDER.length - 1;
		}
		if (nextIdx === null) return;
		event.preventDefault();
		const nextTab = TAB_ORDER[nextIdx]!;
		activeTab = nextTab;
		document.getElementById(`tab-${nextTab}`)?.focus();
	}

	async function loadDetail() {
		if (!rehearsalId) return;
		loading = true;
		error = null;
		try {
			const data = await fetchBoardRehearsalDetail(rehearsalId);
			detail = data;
			qrDataUrl = await QRCode.toDataURL(data.rehearsal.checkinUrl, {
				width: 280,
				margin: 2,
				color: { dark: '#1e2529', light: '#ffffff' },
			});
		} catch (err) {
			error = err instanceof Error ? err.message : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadDetail();
	});

	async function toggleCheckin(memberId: string, checkedIn: boolean) {
		if (!rehearsalId) return;
		busyMemberId = memberId;
		try {
			await setManualCheckin(rehearsalId, memberId, checkedIn);
			await loadDetail();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Check-in fehlgeschlagen.';
		} finally {
			busyMemberId = null;
		}
	}

	async function openWindowNow() {
		if (!detail) return;
		const now = Date.now();
		await updateBoardRehearsal(detail.rehearsal.id, {
			checkinOpensAt: now - 5 * 60 * 1000,
			checkinClosesAt: now + 3 * 60 * 60 * 1000,
			status: 'scheduled',
		});
		await loadDetail();
	}

	async function setStatus(status: RehearsalStatus) {
		if (!detail) return;
		await updateBoardRehearsal(detail.rehearsal.id, { status });
		await loadDetail();
	}

	async function copyUrl() {
		if (!detail) return;
		await navigator.clipboard.writeText(detail.rehearsal.checkinUrl);
		copied = true;
		setTimeout(() => {
			copied = false;
		}, 2000);
	}
</script>

<svelte:head>
	<title>Proben-Detail & QR-Code – Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-6">
	<div>
		<a href="/board/rehearsals" class="text-xs font-semibold">← Alle Proben</a>
	</div>

	{#if error}
		<div role="alert" class="p-3 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm">
			{error}
		</div>
	{/if}

	{#if loading && !detail}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Probendetails …</p>
	{:else if detail}
		<div class="border-l-4 border-[var(--chorisma-steel)] pl-4 flex flex-wrap items-start justify-between gap-3">
			<div>
				<h1 class="text-2xl font-bold">
					{detail.rehearsal.title} – {formatIsoDateDe(detail.rehearsal.rehearsalDate)}
				</h1>
				<p class="text-sm text-[var(--color-ink-muted)] mt-0.5">
					{detail.rehearsal.startTime}–{detail.rehearsal.endTime} Uhr
					{#if detail.rehearsal.location}· {detail.rehearsal.location}{/if}
					· Status: <strong>{REHEARSAL_STATUS_LABELS[detail.rehearsal.status]}</strong>
				</p>
			</div>
			<div class="flex gap-2">
				{#if detail.rehearsal.status !== 'completed'}
					<button
						type="button"
						onclick={() => setStatus('completed')}
						class="min-h-[38px] px-3 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
					>
						Als abgeschlossen markieren
					</button>
				{/if}
			</div>
		</div>

		<div class="grid gap-6 lg:grid-cols-[1fr_320px] items-start">
			<!-- QR-Code: mobil direkt oben, am Desktop rechts -->
			<aside
				aria-labelledby="qr-code-heading"
				class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 space-y-4 self-start lg:order-2"
			>
				<h2 id="qr-code-heading" class="text-base font-bold">QR-Code für diese Probe</h2>
				{#if qrDataUrl}
					<div class="bg-white p-2 border border-[var(--color-border)] flex justify-center">
						<img
							src={qrDataUrl}
							alt="QR-Code für Proben-Check-in"
							class="w-60 h-60"
						/>
					</div>
				{/if}

				<div class="text-xs text-[var(--color-ink-muted)] space-y-1">
					<div>
						<strong>Zeitfenster:</strong><br />
						{new Date(detail.rehearsal.checkinOpensAt).toLocaleString('de-DE')}
						–
						{new Date(detail.rehearsal.checkinClosesAt).toLocaleTimeString('de-DE', {
							hour: '2-digit',
							minute: '2-digit',
						})} Uhr
					</div>
				</div>

				<div class="space-y-2">
					<span class="sr-only" role="status" aria-live="polite">
						{copied ? 'Check-in-Link wurde in die Zwischenablage kopiert.' : ''}
					</span>
					<button
						type="button"
						onclick={copyUrl}
						class="w-full min-h-[42px] px-3 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
					>
						{copied ? 'Check-in-Link kopiert!' : 'Check-in-Link kopieren'}
					</button>
					<button
						type="button"
						onclick={openWindowNow}
						class="w-full min-h-[42px] px-3 text-xs font-semibold bg-[var(--chorisma-steel)] text-white cursor-pointer"
					>
						Check-in-Fenster ab jetzt 3 Std. öffnen
					</button>
				</div>
			</aside>

			<!-- Listen & Manueller Check-in: mobil unter dem QR-Code, am Desktop links -->
			<section aria-labelledby="attendance-lists-heading" class="space-y-4 lg:order-1">
				<h2 id="attendance-lists-heading" class="sr-only">Anwesenheitslisten</h2>

				<!-- Suchfeld für Namen -->
				<div class="flex flex-wrap items-center gap-2">
					<label for="rehearsal-member-search" class="sr-only">
						Mitglieder nach Name, Mitgliedsnummer oder Stimmgruppe suchen
					</label>
					<input
						id="rehearsal-member-search"
						type="search"
						bind:value={searchQuery}
						placeholder="Name, Nr. oder Stimmgruppe suchen …"
						class="flex-1 min-w-[200px] min-h-[42px] px-3 text-sm bg-[var(--color-canvas)] border border-[var(--color-border-strong)]"
					/>
					{#if hasSearch}
						<button
							type="button"
							onclick={() => (searchQuery = '')}
							class="min-h-[42px] px-3 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
						>
							Zurücksetzen
						</button>
					{/if}
				</div>
				<span class="sr-only" role="status" aria-live="polite">
					{hasSearch
						? `${totalSearchMatches} Treffer für „${searchQuery.trim()}“ über alle Kategorien.`
						: ''}
				</span>

				<!-- Kategorie-Tabs -->
				<div role="tablist" aria-label="Anwesenheitskategorien" class="grid grid-cols-2 sm:grid-cols-4 gap-2">
					<button
						type="button"
						role="tab"
						id="tab-present"
						tabindex={activeTab === 'present' ? 0 : -1}
						aria-selected={activeTab === 'present'}
						aria-controls="rehearsal-tabpanel"
						onclick={() => (activeTab = 'present')}
						onkeydown={(e) => handleTabKeydown(e, 'present')}
						class="min-h-[44px] px-3 text-sm font-semibold cursor-pointer border {activeTab === 'present'
							? 'bg-[var(--color-success)] text-white border-[var(--color-success)]'
							: 'bg-[var(--color-canvas)] border-[var(--color-border)]'}"
					>
						Anwesend ({hasSearch ? `${filteredPresent.length}/${detail.present.length}` : detail.present.length})
					</button>
					<button
						type="button"
						role="tab"
						id="tab-excused"
						tabindex={activeTab === 'excused' ? 0 : -1}
						aria-selected={activeTab === 'excused'}
						aria-controls="rehearsal-tabpanel"
						onclick={() => (activeTab = 'excused')}
						onkeydown={(e) => handleTabKeydown(e, 'excused')}
						class="min-h-[44px] px-3 text-sm font-semibold cursor-pointer border {activeTab === 'excused'
							? 'bg-[var(--chorisma-amber)] text-[var(--color-ink)] border-[var(--chorisma-amber)]'
							: 'bg-[var(--color-canvas)] border-[var(--color-border)]'}"
					>
						Entschuldigt ({hasSearch ? `${filteredExcused.length}/${detail.excused.length}` : detail.excused.length})
					</button>
					<button
						type="button"
						role="tab"
						id="tab-unexcused"
						tabindex={activeTab === 'unexcused' ? 0 : -1}
						aria-selected={activeTab === 'unexcused'}
						aria-controls="rehearsal-tabpanel"
						onclick={() => (activeTab = 'unexcused')}
						onkeydown={(e) => handleTabKeydown(e, 'unexcused')}
						class="min-h-[44px] px-3 text-sm font-semibold cursor-pointer border {activeTab === 'unexcused'
							? 'bg-[var(--color-danger)] text-white border-[var(--color-danger)]'
							: 'bg-[var(--color-canvas)] border-[var(--color-border)]'}"
					>
						Unentschuldigt ({hasSearch ? `${filteredUnexcused.length}/${detail.unexcused.length}` : detail.unexcused.length})
					</button>
					<button
						type="button"
						role="tab"
						id="tab-trials"
						tabindex={activeTab === 'trials' ? 0 : -1}
						aria-selected={activeTab === 'trials'}
						aria-controls="rehearsal-tabpanel"
						onclick={() => (activeTab = 'trials')}
						onkeydown={(e) => handleTabKeydown(e, 'trials')}
						class="min-h-[44px] px-3 text-sm font-semibold cursor-pointer border {activeTab === 'trials'
							? 'bg-[var(--chorisma-purple)] text-black border-[var(--chorisma-purple)]'
							: 'bg-[var(--color-canvas)] border-[var(--color-border)]'}"
					>
						Schnupperer ({hasSearch ? `${filteredTrials.length}/${detail.trials.length}` : detail.trials.length})
					</button>
				</div>

				<!-- Tab-Inhalt -->
				<div
					id="rehearsal-tabpanel"
					role="tabpanel"
					tabindex="0"
					aria-labelledby="tab-{activeTab}"
					class="border border-[var(--color-border)] divide-y divide-[var(--color-border)] bg-[var(--color-canvas)]"
				>
					{#if activeTab === 'present'}
						{#if detail.present.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Noch niemand eingecheckt.
							</p>
						{:else if filteredPresent.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Keine Treffer für „{searchQuery.trim()}“ in dieser Kategorie.
							</p>
						{:else}
							{#each filteredPresent as m (m.memberId)}
								<div class="p-3.5 flex items-center justify-between gap-3">
									<div>
										<div class="font-semibold text-sm">
											{m.firstName} {m.lastName}
											<span class="text-xs font-normal text-[var(--color-ink-muted)]">
												({m.voiceGroup ?? '–'})
											</span>
										</div>
										<div class="text-xs text-[var(--color-ink-muted)]">
											Eingecheckt {new Date(m.checkedInAt).toLocaleTimeString('de-DE', {
												hour: '2-digit',
												minute: '2-digit',
											})} Uhr · {m.checkinMethod === 'qr' ? 'QR-Scan' : 'Manuell'}
										</div>
									</div>
									<button
										type="button"
										disabled={busyMemberId === m.memberId}
										aria-label="Rückgängig: Check-in für {m.firstName} {m.lastName}"
										onclick={() => toggleCheckin(m.memberId, false)}
										class="min-h-[38px] px-3 text-xs font-medium border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
									>
										Rückgängig
									</button>
								</div>
							{/each}
						{/if}
					{:else if activeTab === 'excused'}
						{#if detail.excused.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Keine Abmeldungen vorhanden.
							</p>
						{:else if filteredExcused.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Keine Treffer für „{searchQuery.trim()}“ in dieser Kategorie.
							</p>
						{:else}
							{#each filteredExcused as m (m.memberId)}
								<div class="p-3.5 flex items-center justify-between gap-3">
									<div>
										<div class="font-semibold text-sm">
											{m.firstName} {m.lastName}
											<span class="text-xs font-normal text-[var(--color-ink-muted)]">
												({m.voiceGroup ?? '–'})
											</span>
										</div>
										{#if m.rsvpNote}
											<div class="text-xs text-[var(--color-ink-muted)]">
												Notiz: {m.rsvpNote}
											</div>
										{/if}
									</div>
									<button
										type="button"
										disabled={busyMemberId === m.memberId}
										aria-label="Doch da (Check-in) für {m.firstName} {m.lastName}"
										onclick={() => toggleCheckin(m.memberId, true)}
										class="min-h-[38px] px-3 text-xs font-semibold bg-[var(--color-primary)] text-white cursor-pointer"
									>
										Doch da (Check-in)
									</button>
								</div>
							{/each}
						{/if}
					{:else if activeTab === 'unexcused'}
						{#if detail.unexcused.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Alle aktiven Mitglieder sind anwesend oder entschuldigt.
							</p>
						{:else if filteredUnexcused.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Keine Treffer für „{searchQuery.trim()}“ in dieser Kategorie.
							</p>
						{:else}
							{#each filteredUnexcused as m (m.memberId)}
								<div class="p-3.5 flex items-center justify-between gap-3">
									<div>
										<div class="font-semibold text-sm">
											{m.firstName} {m.lastName}
											<span class="text-xs font-normal text-[var(--color-ink-muted)]">
												({m.voiceGroup ?? '–'})
											</span>
										</div>
										<div class="text-xs text-[var(--color-ink-muted)]">
											{m.memberNumber ?? '–'} · RSVP: {m.rsvpStatus === 'attending' ? 'Zugesagt' : 'Keine Rückmeldung'}
										</div>
									</div>
									<button
										type="button"
										disabled={busyMemberId === m.memberId}
										aria-label="1-Klick-Check-in für {m.firstName} {m.lastName}"
										onclick={() => toggleCheckin(m.memberId, true)}
										class="min-h-[40px] px-3.5 text-xs font-semibold bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white cursor-pointer"
									>
										1-Klick-Check-in
									</button>
								</div>
							{/each}
						{/if}
					{:else}
						{#if detail.trials.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Keine aktiven Schnupperer angelegt.
							</p>
						{:else if filteredTrials.length === 0}
							<p class="p-4 text-sm text-[var(--color-ink-muted)]">
								Keine Treffer für „{searchQuery.trim()}“ in dieser Kategorie.
							</p>
						{:else}
							{#each filteredTrials as t (t.memberId)}
								<div class="p-3.5 flex items-center justify-between gap-3">
									<div>
										<div class="font-semibold text-sm">
											{t.firstName} {t.lastName}
											<span class="ml-1.5 px-2 py-0.5 text-xs bg-[var(--color-surface)] border border-[var(--color-border)]">
												{t.totalAttendedCount}. Probe
											</span>
										</div>
										<div class="text-xs text-[var(--color-ink-muted)]">
											{t.voiceGroup ?? 'Stimmgruppe offen'} · {t.checkedInAt ? 'Heute anwesend' : 'Noch nicht eingecheckt'}
										</div>
									</div>
									<button
										type="button"
										disabled={busyMemberId === t.memberId}
										aria-label="{t.checkedInAt ? 'Austragen' : 'Anwesend setzen'}: {t.firstName} {t.lastName}"
										onclick={() => toggleCheckin(t.memberId, !t.checkedInAt)}
										class="min-h-[40px] px-3.5 text-xs font-semibold cursor-pointer {t.checkedInAt
											? 'border border-[var(--color-border-strong)] bg-[var(--color-surface)]'
											: 'bg-[var(--color-primary)] text-white'}"
									>
										{t.checkedInAt ? 'Austragen' : 'Anwesend setzen'}
									</button>
								</div>
							{/each}
						{/if}
					{/if}
				</div>
			</section>
		</div>
	{/if}
</div>
