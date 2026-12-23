<script lang="ts">
	import {
		formatIsoDateDe,
		MEMBER_STATUS_LABELS,
		ROLE_LABELS,
		TARIFF_LABELS,
		VOICE_GROUPS,
		type MemberStatus,
		type PaymentInterval,
		type Tariff,
		type UserRole,
		type VoiceGroup,
	} from '@chorisma/shared';
	import {
		changeBoardMemberStatus,
		createBoardInvitation,
		createBoardMember,
		fetchBoardMemberDetail,
		fetchBoardMembers,
		revokeBoardInvitation,
		updateBoardMember,
		updateBoardMemberRole,
		type BoardMemberDetail,
		type BoardMemberItem,
	} from '$lib/api/board';
	import { sessionStore } from '$lib/state/session.svelte';

	let members = $state<BoardMemberItem[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let feedback = $state<string | null>(null);

	let statusFilter = $state('');
	let voiceFilter = $state('');
	let searchQuery = $state('');

	// Detail / Bearbeitungs-Panel
	let selectedId = $state<string | null>(null);
	let detail = $state<BoardMemberDetail | null>(null);
	let loadingDetail = $state(false);
	let createdInviteUrl = $state<string | null>(null);
	let inviteRole = $state<UserRole>('member');
	let inviting = $state(false);
	let copiedInvite = $state(false);

	// Formular: Statuswechsel
	let nextStatus = $state<MemberStatus>('active');
	let statusReason = $state('');
	let scarfReturnedAt = $state('');
	let folderReturnedAt = $state('');

	// Formular: Stammdaten bearbeiten
	let editVoiceGroup = $state<VoiceGroup | ''>('');
	let editTariff = $state<Tariff>('full');
	let editInterval = $state<PaymentInterval>('yearly');
	let editEmail = $state('');
	let editPhone = $state('');
	let editAddress = $state('');
	let editBirthday = $state('');
	let editScarfIssued = $state(false);
	let editFolderIssued = $state(false);
	let editNotes = $state('');

	// Formular: Neues Mitglied anlegen
	let showCreateForm = $state(false);
	let newFirstName = $state('');
	let newLastName = $state('');
	let newVoiceGroup = $state<VoiceGroup | ''>('Sopran 1');
	let newEmail = $state('');
	let newTariff = $state<Tariff>('full');

	const isAdmin = $derived(sessionStore.user?.role === 'admin');

	async function loadMembers() {
		loading = true;
		error = null;
		try {
			members = await fetchBoardMembers({
				status: statusFilter || undefined,
				voiceGroup: voiceFilter || undefined,
				q: searchQuery || undefined,
			});
		} catch (err) {
			error = err instanceof Error ? err.message : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadMembers();
	});

	async function openDetail(id: string, preserveFeedback = false) {
		selectedId = id;
		loadingDetail = true;
		if (!preserveFeedback) {
			createdInviteUrl = null;
			feedback = null;
			inviteRole = 'member';
			copiedInvite = false;
		}
		try {
			const data = await fetchBoardMemberDetail(id);
			detail = data;
			nextStatus = data.member.status;
			statusReason = '';
			scarfReturnedAt = data.member.scarfReturnedAt ?? '';
			folderReturnedAt = data.member.folderReturnedAt ?? '';

			editVoiceGroup = data.member.voiceGroup ?? '';
			editTariff = data.member.tariff;
			editInterval = data.member.paymentInterval;
			editEmail = data.member.email ?? '';
			editPhone = data.member.phone ?? '';
			editAddress = data.member.address ?? '';
			editBirthday = data.member.birthday ?? '';
			editScarfIssued = data.member.scarfIssued;
			editFolderIssued = data.member.folderIssued;
			editNotes = data.member.notes ?? '';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Detail konnte nicht geladen werden.';
		} finally {
			loadingDetail = false;
		}
	}

	async function handleCreateMember(event: SubmitEvent) {
		event.preventDefault();
		error = null;
		try {
			const res = await createBoardMember({
				firstName: newFirstName,
				lastName: newLastName,
				status: 'active',
				voiceGroup: newVoiceGroup || null,
				email: newEmail,
				tariff: newTariff,
				paymentInterval: 'yearly',
				photoConsent: false,
				scarfIssued: false,
				folderIssued: false,
			});
			newFirstName = '';
			newLastName = '';
			newEmail = '';
			showCreateForm = false;
			feedback = `Mitglied ${res.memberNumber ?? ''} wurde angelegt.`;
			await loadMembers();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Anlegen fehlgeschlagen.';
		}
	}

	async function handleSaveMasterData(event: SubmitEvent) {
		event.preventDefault();
		if (!selectedId) return;
		error = null;
		feedback = null;
		try {
			await updateBoardMember(selectedId, {
				voiceGroup: editVoiceGroup || null,
				tariff: editTariff,
				paymentInterval: editInterval,
				email: editEmail,
				phone: editPhone,
				address: editAddress,
				birthday: editBirthday,
				scarfIssued: editScarfIssued,
				folderIssued: editFolderIssued,
				notes: editNotes,
			});
			feedback = 'Stammdaten gespeichert.';
			await Promise.all([loadMembers(), openDetail(selectedId, true)]);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
		}
	}

	async function handleChangeStatus(event: SubmitEvent) {
		event.preventDefault();
		if (!selectedId) return;
		error = null;
		feedback = null;
		try {
			await changeBoardMemberStatus(selectedId, {
				toStatus: nextStatus,
				reason: statusReason || undefined,
				scarfReturnedAt: nextStatus === 'left' ? scarfReturnedAt : undefined,
				folderReturnedAt: nextStatus === 'left' ? folderReturnedAt : undefined,
			});
			feedback =
				nextStatus === 'left'
					? 'Austritt gespeichert und verknüpfter Account gesperrt.'
					: `Status auf "${MEMBER_STATUS_LABELS[nextStatus]}" aktualisiert.`;
			await Promise.all([loadMembers(), openDetail(selectedId, true)]);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Statuswechsel fehlgeschlagen.';
		}
	}

	async function handleInvite() {
		if (!selectedId) return;
		error = null;
		createdInviteUrl = null;
		copiedInvite = false;
		inviting = true;
		try {
			const res = await createBoardInvitation({
				memberId: selectedId,
				role: inviteRole,
				expiresInDays: 14,
			});
			createdInviteUrl = res.invitation.inviteUrl;
			feedback = 'Einladungslink erfolgreich erstellt!';
			await openDetail(selectedId, true);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Einladung fehlgeschlagen.';
		} finally {
			inviting = false;
		}
	}

	async function handleCopyInvite() {
		if (!createdInviteUrl) return;
		await navigator.clipboard.writeText(createdInviteUrl);
		copiedInvite = true;
		setTimeout(() => {
			copiedInvite = false;
		}, 2000);
	}

	async function handleRevokeInvite(inviteId: string) {
		if (!selectedId) return;
		error = null;
		try {
			await revokeBoardInvitation(inviteId);
			feedback = 'Einladung widerrufen.';
			await openDetail(selectedId, true);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Widerrufen fehlgeschlagen.';
		}
	}

	async function handleRoleChange(role: UserRole) {
		if (!selectedId) return;
		error = null;
		try {
			await updateBoardMemberRole(selectedId, role);
			feedback = `Benutzerrolle auf "${ROLE_LABELS[role]}" geändert.`;
			await Promise.all([loadMembers(), openDetail(selectedId, true)]);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Rollenänderung fehlgeschlagen.';
		}
	}
</script>

<svelte:head>
	<title>Mitglieder & Archiv – Vorstand – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-5">
	<div class="border-l-4 border-[var(--chorisma-amber)] pl-4 flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-bold">Mitglieder, Status-Historie & Archiv</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Vollständige Mitgliederverwaltung inkl. Pausieren, Austritt (Tuch/Mappe) und Einladungen.
			</p>
		</div>
		<button
			type="button"
			onclick={() => (showCreateForm = !showCreateForm)}
			class="min-h-[42px] px-4 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer"
		>
			{showCreateForm ? 'Schließen' : '+ Neues Mitglied'}
		</button>
	</div>

	{#if showCreateForm}
		<form
			onsubmit={handleCreateMember}
			class="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
		>
			<input
				type="text"
				required
				bind:value={newFirstName}
				placeholder="Vorname *"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			/>
			<input
				type="text"
				required
				bind:value={newLastName}
				placeholder="Nachname *"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			/>
			<select
				bind:value={newVoiceGroup}
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			>
				{#each VOICE_GROUPS as vg}
					<option value={vg}>{vg}</option>
				{/each}
			</select>
			<input
				type="email"
				bind:value={newEmail}
				placeholder="E-Mail"
				class="min-h-[42px] px-3 bg-white border border-[var(--color-border-strong)] text-sm"
			/>
			<button
				type="submit"
				class="min-h-[42px] px-4 bg-[var(--color-success)] text-white text-sm font-semibold cursor-pointer"
			>
				Anlegen
			</button>
		</form>
	{/if}

	<div class="grid gap-3 sm:grid-cols-3">
		<input
			type="search"
			bind:value={searchQuery}
			placeholder="Name, Nr. oder E-Mail suchen …"
			class="min-h-[42px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm"
		/>
		<select
			bind:value={statusFilter}
			aria-label="Status filtern"
			class="min-h-[42px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm"
		>
			<option value="">Alle Status</option>
			<option value="active">Aktiv</option>
			<option value="passive">Passiv</option>
			<option value="paused">Pausiert</option>
			<option value="left">Ausgetreten (Archiv)</option>
			<option value="trial">Schnupperer</option>
		</select>
		<select
			bind:value={voiceFilter}
			aria-label="Stimmgruppe filtern"
			class="min-h-[42px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm"
		>
			<option value="">Alle Stimmgruppen</option>
			{#each VOICE_GROUPS as vg}
				<option value={vg}>{vg}</option>
			{/each}
		</select>
	</div>

	{#if feedback}
		<div class="p-3 bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm space-y-1">
			<p class="font-medium">{feedback}</p>
			{#if createdInviteUrl}
				<p class="text-xs break-all">
					Einladungslink: <code class="bg-white/70 px-1.5 py-0.5">{createdInviteUrl}</code>
				</p>
			{/if}
		</div>
	{/if}
	{#if error}
		<div class="p-3 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm">
			{error}
		</div>
	{/if}

	<div class="grid gap-5 lg:grid-cols-[1fr_400px]">
		<!-- Mitgliederliste -->
		<div class="border border-[var(--color-border)] divide-y divide-[var(--color-border)] bg-[var(--color-canvas)] self-start">
			{#if loading}
				<p class="p-4 text-sm text-[var(--color-ink-muted)]">Lade Mitglieder …</p>
			{:else if members.length === 0}
				<p class="p-4 text-sm text-[var(--color-ink-muted)]">Keine Treffer.</p>
			{:else}
				{#each members as m (m.id)}
					<button
						type="button"
						onclick={() => openDetail(m.id)}
						class="w-full text-left p-3.5 flex items-center justify-between gap-3 hover:bg-[var(--color-surface)] cursor-pointer {selectedId === m.id
							? 'bg-[var(--color-primary-soft)]'
							: ''}"
					>
						<div>
							<div class="font-semibold text-sm">
								{m.firstName} {m.lastName}
								{#if m.memberNumber}
									<span class="text-xs font-normal text-[var(--color-ink-muted)]">
										({m.memberNumber})
									</span>
								{/if}
							</div>
							<div class="text-xs text-[var(--color-ink-muted)]">
								{m.voiceGroup ?? '–'} · {TARIFF_LABELS[m.tariff]}
								{#if m.hasAccount && m.accountRole}
									· Zugang: {ROLE_LABELS[m.accountRole]}
								{/if}
							</div>
						</div>
						<span class="px-2 py-0.5 text-xs font-semibold bg-[var(--color-surface)] border border-[var(--color-border)]">
							{MEMBER_STATUS_LABELS[m.status]}
						</span>
					</button>
				{/each}
			{/if}
		</div>

		<!-- Detail- & Bearbeitungs-Panel -->
		<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 self-start space-y-5">
			{#if !selectedId}
				<p class="text-sm text-[var(--color-ink-muted)]">
					Wähle links ein Mitglied aus, um Stammdaten, Status-Historie, Austritt oder
					Einladungen zu verwalten.
				</p>
			{:else if loadingDetail || !detail}
				<p class="text-sm text-[var(--color-ink-muted)]">Lade Details …</p>
			{:else}
				<div>
					<h2 class="text-lg font-bold">
						{detail.member.firstName} {detail.member.lastName}
					</h2>
					<p class="text-xs text-[var(--color-ink-muted)]">
						{detail.member.memberNumber ?? 'Ohne Mitglieds-Nr.'} · Eintritt:
						{formatIsoDateDe(detail.member.joinedAt)}
						{#if detail.member.leftAt}· Austritt: {formatIsoDateDe(detail.member.leftAt)}{/if}
					</p>
				</div>

				<!-- Account & Einladung -->
				<div class="p-3.5 bg-[var(--color-surface)] border border-[var(--color-border)] space-y-2 text-xs">
					<div class="font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
						App-Zugang
					</div>
					{#if detail.account}
						<p>
							Aktiv als <strong>{detail.account.email}</strong> ({ROLE_LABELS[detail.account.role]})
							{#if detail.account.banned}
								<span class="ml-1 px-1.5 py-0.5 bg-[var(--color-danger-bg)] text-[var(--color-danger)] font-semibold">
									Gesperrt
								</span>
							{/if}
						</p>
						{#if isAdmin}
							<div class="flex items-center gap-2 pt-1">
								<label for="role-sel">Rolle:</label>
								<select
									id="role-sel"
									value={detail.account.role}
									onchange={(e) =>
										handleRoleChange(
											(e.currentTarget as HTMLSelectElement).value as UserRole,
										)}
									class="min-h-[34px] px-2 bg-white border border-[var(--color-border-strong)]"
								>
									<option value="member">Mitglied</option>
									<option value="board">Vorstand</option>
									<option value="admin">Admin</option>
								</select>
							</div>
						{/if}
					{:else}
						<p class="text-[var(--color-ink-muted)]">Noch kein App-Account verknüpft.</p>
						{#if !detail.member.email}
							<p class="text-[var(--color-warning)]">
								Bitte zuerst unten eine E-Mail-Adresse speichern.
							</p>
						{:else if detail.member.status === 'left'}
							<p class="text-[var(--color-ink-muted)]">
								Ausgetretene Mitglieder können nicht eingeladen werden.
							</p>
						{:else}
							<div class="flex flex-wrap items-center gap-2 pt-1">
								<select
									aria-label="Rolle für Einladung"
									bind:value={inviteRole}
									class="min-h-[36px] px-2 bg-white border border-[var(--color-border-strong)]"
								>
									<option value="member">Mitglied</option>
									<option value="board">Vorstand</option>
									{#if isAdmin}
										<option value="admin">Admin</option>
									{/if}
								</select>
								<button
									type="button"
									disabled={inviting}
									onclick={handleInvite}
									class="min-h-[36px] px-3 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold cursor-pointer disabled:opacity-50"
								>
									{inviting ? 'Erstelle …' : 'Einladungslink erstellen'}
								</button>
							</div>
						{/if}

						{#if createdInviteUrl}
							<div class="mt-2 p-2.5 bg-[var(--color-success-bg)] border border-[var(--color-success)]/30 text-[var(--color-success)] space-y-2">
								<p class="font-semibold">Persönlicher Einladungslink (einmalig sichtbar):</p>
								<input
									type="text"
									readonly
									value={createdInviteUrl}
									class="w-full px-2 py-1.5 bg-white text-[var(--color-ink)] border border-[var(--color-border-strong)] font-mono text-[11px]"
								/>
								<button
									type="button"
									onclick={handleCopyInvite}
									class="min-h-[34px] px-3 bg-[var(--color-success)] text-white font-semibold cursor-pointer"
								>
									{copiedInvite ? 'Link kopiert!' : 'Einladungslink kopieren'}
								</button>
							</div>
						{/if}

						{#if detail.invitations.some((inv) => !inv.acceptedAt && !inv.revokedAt && inv.expiresAt > Date.now())}
							<div class="pt-2 border-t border-[var(--color-border)] space-y-1.5">
								<p class="font-semibold text-[var(--color-ink-muted)]">Offene Einladungen:</p>
								{#each detail.invitations.filter((inv) => !inv.acceptedAt && !inv.revokedAt && inv.expiresAt > Date.now()) as inv (inv.id)}
									<div class="flex items-center justify-between gap-2 bg-white px-2 py-1.5 border border-[var(--color-border)]">
										<span>
											{ROLE_LABELS[inv.role]} · gültig bis
											{new Date(inv.expiresAt).toLocaleDateString('de-DE')}
										</span>
										<button
											type="button"
											onclick={() => handleRevokeInvite(inv.id)}
											class="text-[var(--color-danger)] font-semibold hover:underline cursor-pointer bg-transparent border-0"
										>
											Widerrufen
										</button>
									</div>
								{/each}
							</div>
						{/if}
					{/if}
				</div>

				<!-- Stammdaten -->
				<form onsubmit={handleSaveMasterData} class="space-y-3 text-xs">
					<h3 class="font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
						Stammdaten & Ausstattung
					</h3>
					<div class="grid grid-cols-2 gap-2">
						<div>
							<label for="m-vg" class="block font-semibold mb-0.5">Stimmgruppe</label>
							<select
								id="m-vg"
								bind:value={editVoiceGroup}
								class="w-full min-h-[38px] px-2 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
							>
								<option value="">–</option>
								{#each VOICE_GROUPS as vg}
									<option value={vg}>{vg}</option>
								{/each}
							</select>
						</div>
						<div>
							<label for="m-tar" class="block font-semibold mb-0.5">Tarif</label>
							<select
								id="m-tar"
								bind:value={editTariff}
								class="w-full min-h-[38px] px-2 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
							>
								<option value="full">Vollzahler</option>
								<option value="reduced">Ermäßigt</option>
								<option value="exempt">Befreit</option>
							</select>
						</div>
					</div>
					<div>
						<label for="m-email" class="block font-semibold mb-0.5">E-Mail</label>
						<input
							id="m-email"
							type="email"
							bind:value={editEmail}
							class="w-full min-h-[38px] px-2.5 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
						/>
					</div>
					<div class="grid grid-cols-2 gap-2">
						<div>
							<label for="m-phone" class="block font-semibold mb-0.5">Telefon</label>
							<input
								id="m-phone"
								type="tel"
								bind:value={editPhone}
								class="w-full min-h-[38px] px-2.5 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
							/>
						</div>
						<div>
							<label for="m-bday" class="block font-semibold mb-0.5">Geburtstag</label>
							<input
								id="m-bday"
								type="date"
								bind:value={editBirthday}
								class="w-full min-h-[38px] px-2 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
							/>
						</div>
					</div>
					<div>
						<label for="m-addr" class="block font-semibold mb-0.5">Adresse</label>
						<input
							id="m-addr"
							type="text"
							bind:value={editAddress}
							class="w-full min-h-[38px] px-2.5 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
						/>
					</div>
					<div class="flex gap-4">
						<label class="flex items-center gap-1.5 cursor-pointer">
							<input type="checkbox" bind:checked={editScarfIssued} />
							<span>Chortuch ausgegeben</span>
						</label>
						<label class="flex items-center gap-1.5 cursor-pointer">
							<input type="checkbox" bind:checked={editFolderIssued} />
							<span>Notenmappe ausgegeben</span>
						</label>
					</div>
					<button
						type="submit"
						class="w-full min-h-[40px] bg-[var(--color-primary)] text-white font-semibold cursor-pointer"
					>
						Stammdaten speichern
					</button>
				</form>

				<!-- Statuswechsel / Austritt -->
				<form
					onsubmit={handleChangeStatus}
					class="pt-4 border-t border-[var(--color-border)] space-y-2.5 text-xs"
				>
					<h3 class="font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
						Statuswechsel / Pausieren / Austritt
					</h3>
					<select
						bind:value={nextStatus}
						class="w-full min-h-[38px] px-2 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
					>
						<option value="active">Aktiv</option>
						<option value="passive">Passiv</option>
						<option value="paused">Pausiert</option>
						<option value="left">Ausgetreten (Archiv & Account sperren)</option>
					</select>
					<input
						type="text"
						bind:value={statusReason}
						placeholder="Grund / Notiz (optional)"
						class="w-full min-h-[38px] px-2.5 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
					/>
					{#if nextStatus === 'left'}
						<div class="grid grid-cols-2 gap-2">
							<div>
								<label for="ret-scarf" class="block mb-0.5">Tuch zurück am</label>
								<input
									id="ret-scarf"
									type="date"
									bind:value={scarfReturnedAt}
									class="w-full min-h-[36px] px-2 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
								/>
							</div>
							<div>
								<label for="ret-folder" class="block mb-0.5">Mappe zurück am</label>
								<input
									id="ret-folder"
									type="date"
									bind:value={folderReturnedAt}
									class="w-full min-h-[36px] px-2 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
								/>
							</div>
						</div>
					{/if}
					<button
						type="submit"
						class="w-full min-h-[40px] font-semibold cursor-pointer {nextStatus === 'left'
							? 'bg-[var(--color-danger)] text-white'
							: 'border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)]'}"
					>
						Statuswechsel durchführen
					</button>
				</form>

				<!-- Status-Historie -->
				<div class="pt-4 border-t border-[var(--color-border)] space-y-1.5 text-xs">
					<h3 class="font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
						Status-Historie
					</h3>
					{#each detail.statusHistory as h (h.id)}
						<div class="py-1 border-b border-[var(--color-border)]/60">
							<strong>{formatIsoDateDe(h.effectiveDate)}</strong>:
							{h.fromStatus ? `${h.fromStatus} → ` : ''}{h.toStatus}
							{#if h.reason}
								<span class="text-[var(--color-ink-muted)]">({h.reason})</span>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>
