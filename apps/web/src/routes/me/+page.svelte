<script lang="ts">
	import { formatIsoDateDe } from '@chorisma/shared';
	import {
		changeMyPassword,
		deleteMyAvatar,
		updateMyProfile,
		uploadMyAvatar,
	} from '#lib/api/auth.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import PasswordInput from '#lib/components/PasswordInput.svelte';
	import { prepareAvatarImage } from '#lib/image-pipeline.ts';
	import { formatFileSize } from '#lib/markdown.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';

	let address = $state('');
	let phone = $state('');
	let chocolateWish = $state('');
	let nameTag = $state('');
	let photoConsent = $state(false);
	let saving = $state(false);
	let statusMessage = $state<string | null>(null);
	let statusError = $state<string | null>(null);
	let initialized = $state(false);

	// Profilbild (Phase 2.5)
	let avatarBusy = $state(false);
	let avatarMessage = $state<string | null>(null);
	let avatarError = $state<string | null>(null);

	// Passwort ändern (Phase 2 Security P1)
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');
	let revokeOtherSessions = $state(false);
	let changingPassword = $state(false);
	let passwordMessage = $state<string | null>(null);
	let passwordError = $state<string | null>(null);

	const member = $derived(sessionStore.profile?.member ?? null);

	$effect(() => {
		if (member && !initialized) {
			address = member.address ?? '';
			phone = member.phone ?? '';
			chocolateWish = member.chocolateWish ?? '';
			nameTag = member.nameTag ?? '';
			photoConsent = member.photoConsent;
			initialized = true;
		}
	});

	async function handleSave(event: SubmitEvent) {
		event.preventDefault();
		saving = true;
		statusMessage = null;
		statusError = null;
		try {
			await updateMyProfile({
				address,
				phone,
				chocolateWish,
				nameTag,
				photoConsent,
			});
			await sessionStore.refresh({ silent: true });
			statusMessage = 'Deine Änderungen wurden gespeichert.';
		} catch (err) {
			statusError =
				err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
		} finally {
			saving = false;
		}
	}

	async function handleAvatarSelect(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		avatarBusy = true;
		avatarMessage = null;
		avatarError = null;
		try {
			const prepared = await prepareAvatarImage(file);
			const res = await uploadMyAvatar(prepared);
			sessionStore.setMemberAvatarUrl(res.avatarUrl);
			avatarMessage = `Profilbild gespeichert (${formatFileSize(res.sizeBytes)}).`;
		} catch (err) {
			avatarError =
				err instanceof Error
					? err.message
					: 'Profilbild konnte nicht hochgeladen werden.';
		} finally {
			avatarBusy = false;
			input.value = '';
		}
	}

	async function handleAvatarDelete() {
		if (!confirm('Möchtest du dein Profilbild wirklich entfernen?')) return;
		avatarBusy = true;
		avatarMessage = null;
		avatarError = null;
		try {
			await deleteMyAvatar();
			sessionStore.setMemberAvatarUrl(null);
			avatarMessage = 'Profilbild wurde entfernt.';
		} catch (err) {
			avatarError =
				err instanceof Error
					? err.message
					: 'Profilbild konnte nicht entfernt werden.';
		} finally {
			avatarBusy = false;
		}
	}

	async function handlePasswordChange(event: SubmitEvent) {
		event.preventDefault();
		passwordMessage = null;
		passwordError = null;

		if (newPassword.length < 10) {
			passwordError = 'Das neue Passwort muss mindestens 10 Zeichen lang sein.';
			return;
		}
		if (newPassword !== confirmPassword) {
			passwordError = 'Die beiden neuen Passwörter stimmen nicht überein.';
			return;
		}

		changingPassword = true;
		try {
			await changeMyPassword({
				currentPassword,
				newPassword,
				revokeOtherSessions,
			});
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
			revokeOtherSessions = false;
			passwordMessage = 'Dein Passwort wurde erfolgreich geändert.';
		} catch (err) {
			passwordError =
				err instanceof Error
					? err.message
					: 'Passwortänderung fehlgeschlagen.';
		} finally {
			changingPassword = false;
		}
	}
</script>

<svelte:head>
	<title>Mein Profil – CHORisma Leipzig</title>
</svelte:head>

{#if member}
	<div class="max-w-2xl space-y-6">
		<div class="border-l-4 border-[var(--chorisma-sky)] pl-4">
			<h1 class="text-2xl font-bold">Mein Profil</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Stammdaten einsehen und freigegebene Felder selbst aktualisieren.
			</p>
		</div>

		<section class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 flex flex-col sm:flex-row sm:items-center gap-5">
			<Avatar
				name="{member.firstName} {member.lastName}"
				avatarUrl={member.avatarUrl}
				size="xl"
				decorative={false}
			/>
			<div class="space-y-2.5 flex-1">
				<div>
					<h2 class="text-lg font-bold">Profilbild</h2>
					<p id="avatar-help" class="text-xs text-[var(--color-ink-muted)] mt-0.5 leading-relaxed">
						Wird vor dem Upload automatisch quadratisch auf 256×256 px verkleinert
						(EXIF-/GPS-Daten werden entfernt). Nur für eingeloggte Chormitglieder sichtbar.
					</p>
				</div>
				<div class="flex flex-wrap items-center gap-2.5">
					<label
						class="min-h-[40px] px-4 inline-flex items-center text-xs font-semibold bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-primary)] cursor-pointer {avatarBusy ? 'opacity-60 pointer-events-none' : ''}"
					>
						<span>
							{avatarBusy
								? 'Verarbeite …'
								: member.avatarUrl
									? 'Neues Bild wählen'
									: 'Profilbild hochladen'}
						</span>
						<input
							type="file"
							accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
							aria-describedby="avatar-help"
							disabled={avatarBusy}
							onchange={handleAvatarSelect}
							class="sr-only"
						/>
					</label>
					{#if member.avatarUrl}
						<button
							type="button"
							disabled={avatarBusy}
							onclick={handleAvatarDelete}
							class="min-h-[40px] px-3.5 text-xs font-semibold border border-[var(--color-danger)]/40 bg-[var(--color-danger-bg)] text-[var(--color-danger)] cursor-pointer disabled:opacity-50"
						>
							Profilbild entfernen
						</button>
					{/if}
				</div>
				{#if avatarError}
					<p role="alert" class="text-xs font-medium text-[var(--color-danger)]">
						{avatarError}
					</p>
				{/if}
				<p
					role="status"
					aria-live="polite"
					class={avatarMessage ? 'text-xs font-medium text-[var(--color-success)]' : 'sr-only'}
				>
					{avatarMessage ?? ''}
				</p>
			</div>
		</section>

		<section class="border border-[var(--color-border)] bg-[var(--color-surface)] p-4 grid gap-3 sm:grid-cols-2 text-sm">
			<div>
				<span class="text-xs text-[var(--color-ink-muted)] block">Name</span>
				<strong>{member.firstName} {member.lastName}</strong>
			</div>
			<div>
				<span class="text-xs text-[var(--color-ink-muted)] block">Stimmgruppe</span>
				<strong>{member.voiceGroup ?? '–'}</strong>
			</div>
			<div>
				<span class="text-xs text-[var(--color-ink-muted)] block">Mitgliedsnummer</span>
				<strong>{member.memberNumber ?? 'Schnupperphase'}</strong>
			</div>
			<div>
				<span class="text-xs text-[var(--color-ink-muted)] block">Geburtstag / Eintritt</span>
				<strong>{formatIsoDateDe(member.birthday)} · seit {formatIsoDateDe(member.joinedAt)}</strong>
			</div>
		</section>

		<form
			onsubmit={handleSave}
			class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 space-y-4"
		>
			<h2 class="text-lg font-bold">Bearbeitbare Angaben</h2>

			<div>
				<label for="nameTag" class="block text-sm font-semibold mb-1">Namensschild</label>
				<input
					id="nameTag"
					type="text"
					bind:value={nameTag}
					class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
				/>
			</div>

			<div>
				<label for="phone" class="block text-sm font-semibold mb-1">Handynummer</label>
				<input
					id="phone"
					type="tel"
					bind:value={phone}
					class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
				/>
			</div>

			<div>
				<label for="address" class="block text-sm font-semibold mb-1">Adresse</label>
				<input
					id="address"
					type="text"
					bind:value={address}
					class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
				/>
			</div>

			<div>
				<label for="chocolateWish" class="block text-sm font-semibold mb-1">
					Schokoladenwunsch (Geburtstag)
				</label>
				<input
					id="chocolateWish"
					type="text"
					bind:value={chocolateWish}
					class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
				/>
			</div>

			<label class="flex items-center gap-3 min-h-[44px] cursor-pointer">
				<input
					type="checkbox"
					bind:checked={photoConsent}
					class="w-5 h-5 accent-[var(--color-primary)]"
				/>
				<span class="text-sm">Fotoerlaubnis für Vereinswebsite & Öffentlichkeitsarbeit</span>
			</label>

			{#if statusError}
				<p role="alert" class="text-sm font-medium text-[var(--color-danger)]">
					{statusError}
				</p>
			{/if}
			<p
				role="status"
				aria-live="polite"
				class={statusMessage ? 'text-sm font-medium text-[var(--color-success)]' : 'sr-only'}
			>
				{statusMessage ?? ''}
			</p>

			<button
				type="submit"
				disabled={saving}
				class="min-h-[46px] px-6 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold cursor-pointer disabled:opacity-60"
			>
				{saving ? 'Speichere …' : 'Änderungen speichern'}
			</button>
		</form>

		<form
			onsubmit={handlePasswordChange}
			class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 space-y-4"
		>
			<div>
				<h2 class="text-lg font-bold">Passwort ändern</h2>
				<p id="pw-change-hint" class="text-xs text-[var(--color-ink-muted)] mt-0.5">
					Mindestens 10 Zeichen. Aus Sicherheitsgründen wird dein aktuelles Passwort geprüft.
				</p>
			</div>

			<div>
				<label for="cur-pw" class="block text-sm font-semibold mb-1">
					Aktuelles Passwort
				</label>
				<PasswordInput
					id="cur-pw"
					required
					autocomplete="current-password"
					bind:value={currentPassword}
				/>
			</div>

			<div class="grid gap-4 sm:grid-cols-2">
				<div>
					<label for="new-pw" class="block text-sm font-semibold mb-1">
						Neues Passwort
					</label>
					<PasswordInput
						id="new-pw"
						required
						minlength={10}
						autocomplete="new-password"
						ariaDescribedby="pw-change-hint"
						bind:value={newPassword}
					/>
				</div>
				<div>
					<label for="confirm-pw" class="block text-sm font-semibold mb-1">
						Neues Passwort wiederholen
					</label>
					<PasswordInput
						id="confirm-pw"
						required
						minlength={10}
						autocomplete="new-password"
						bind:value={confirmPassword}
					/>
				</div>
			</div>

			<label class="flex items-center gap-3 min-h-[40px] cursor-pointer">
				<input
					type="checkbox"
					bind:checked={revokeOtherSessions}
					class="w-4 h-4 accent-[var(--color-primary)]"
				/>
				<span class="text-xs text-[var(--color-ink-muted)]">
					Alle anderen angemeldeten Geräte automatisch abmelden
				</span>
			</label>

			{#if passwordError}
				<p role="alert" class="text-sm font-medium text-[var(--color-danger)]">
					{passwordError}
				</p>
			{/if}
			<p
				role="status"
				aria-live="polite"
				class={passwordMessage ? 'text-sm font-medium text-[var(--color-success)]' : 'sr-only'}
			>
				{passwordMessage ?? ''}
			</p>

			<button
				type="submit"
				disabled={changingPassword}
				class="min-h-[44px] px-5 bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] border border-[var(--color-border-strong)] text-[var(--color-ink)] font-semibold text-sm cursor-pointer disabled:opacity-60"
			>
				{changingPassword ? 'Ändere Passwort …' : 'Passwort aktualisieren'}
			</button>
		</form>
	</div>
{/if}
