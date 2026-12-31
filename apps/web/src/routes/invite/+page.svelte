<script lang="ts">
	import { page } from '$app/state';
	import {
		CURRENT_PRIVACY_POLICY_VERSION,
		ROLE_LABELS,
	} from '@chorisma/shared';
	import {
		acceptInvitation,
		verifyInvitation,
		type VerifiedInvitation,
	} from '#lib/api/auth.ts';
	import PasswordInput from '#lib/components/PasswordInput.svelte';

	const token = $derived(page.url.searchParams.get('token') ?? '');

	let invite = $state<VerifiedInvitation | null>(null);
	let loading = $state(true);
	let loadError = $state<string | null>(null);

	let password = $state('');
	let passwordRepeat = $state('');
	let privacyChecked = $state(false);
	let submitting = $state(false);
	let submitError = $state<string | null>(null);
	let activatedEmail = $state<string | null>(null);

	$effect(() => {
		if (!token) {
			loading = false;
			loadError = 'Kein Einladungs-Token in der URL vorhanden.';
			return;
		}
		loading = true;
		loadError = null;
		verifyInvitation(token)
			.then((data) => {
				invite = data;
			})
			.catch((err) => {
				loadError =
					err instanceof Error
						? err.message
						: 'Einladungslink konnte nicht geprüft werden.';
			})
			.finally(() => {
				loading = false;
			});
	});

	async function handleAccept(event: SubmitEvent) {
		event.preventDefault();
		submitError = null;
		if (password.length < 10) {
			submitError = 'Bitte wähle ein Passwort mit mindestens 10 Zeichen.';
			return;
		}
		if (password !== passwordRepeat) {
			submitError = 'Die beiden Passwörter stimmen nicht überein.';
			return;
		}
		if (!privacyChecked) {
			submitError = 'Bitte bestätige die Kenntnisnahme der Datenschutzerklärung.';
			return;
		}
		submitting = true;
		try {
			const res = await acceptInvitation(
				token,
				password,
				CURRENT_PRIVACY_POLICY_VERSION,
			);
			try {
				localStorage.setItem(
					'chorisma_privacy_notice_version',
					CURRENT_PRIVACY_POLICY_VERSION,
				);
			} catch {
				// localStorage evtl. deaktiviert
			}
			activatedEmail = res.email;
		} catch (err) {
			submitError =
				err instanceof Error
					? err.message
					: 'Aktivierung fehlgeschlagen.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Einladung annehmen – CHORisma Leipzig</title>
</svelte:head>

<div class="max-w-md mx-auto mt-6 md:mt-12">
	<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-6 md:p-8">
		<p class="text-xs uppercase tracking-wider font-semibold text-[var(--color-primary)] mb-1">
			Persönliche Einladung
		</p>
		<h1 class="text-2xl font-bold mb-4">Zugang aktivieren</h1>

		<div role="status" aria-live="polite" class="sr-only">
			{#if loading}
				Prüfe Einladungslink …
			{:else if activatedEmail}
				Dein Zugang für {activatedEmail} wurde erfolgreich aktiviert.
			{/if}
		</div>

		{#if loading}
			<p class="text-sm text-[var(--color-ink-muted)]">Prüfe Einladungslink …</p>
		{:else if activatedEmail}
			<div class="p-4 bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm space-y-2">
				<p class="font-semibold">Dein Zugang wurde erfolgreich aktiviert!</p>
				<p>
					Du kannst dich jetzt mit <strong>{activatedEmail}</strong> anmelden.
				</p>
			</div>
			<a
				href="/login"
				class="mt-5 inline-flex items-center justify-center w-full min-h-[46px] bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold no-underline"
			>
				Zur Anmeldung
			</a>
		{:else if loadError || !invite}
			<div
				role="alert"
				class="p-4 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm"
			>
				{loadError ?? 'Ungültige Einladung.'}
			</div>
			<a href="/login" class="inline-block mt-4 text-sm font-medium">
				Zurück zur Anmeldung
			</a>
		{:else}
			<div class="p-3.5 bg-[var(--color-surface)] border border-[var(--color-border)] text-sm mb-5 space-y-1">
				<div>
					<span class="text-[var(--color-ink-muted)]">Mitglied:</span>
					<strong>{invite.firstName} {invite.lastName}</strong>
				</div>
				<div>
					<span class="text-[var(--color-ink-muted)]">E-Mail:</span>
					<strong>{invite.email}</strong>
				</div>
				<div>
					<span class="text-[var(--color-ink-muted)]">Rolle:</span>
					<strong>{ROLE_LABELS[invite.role]}</strong>
				</div>
			</div>

			{#if submitError}
				<div
					role="alert"
					class="mb-4 p-3 text-sm bg-[var(--color-danger-bg)] text-[var(--color-danger)]"
				>
					{submitError}
				</div>
			{/if}

			<form onsubmit={handleAccept} class="space-y-4">
				<div>
					<label for="pw" class="block text-sm font-semibold mb-1">
						Neues Passwort (mind. 10 Zeichen)
					</label>
					<PasswordInput
						id="pw"
						required
						minlength={10}
						autocomplete="new-password"
						bind:value={password}
					/>
				</div>
				<div>
					<label for="pw2" class="block text-sm font-semibold mb-1">
						Passwort wiederholen
					</label>
					<PasswordInput
						id="pw2"
						required
						minlength={10}
						autocomplete="new-password"
						bind:value={passwordRepeat}
					/>
				</div>
				<label class="flex items-start gap-2.5 text-xs text-[var(--color-ink-muted)] cursor-pointer">
					<input
						type="checkbox"
						required
						bind:checked={privacyChecked}
						class="mt-0.5 w-4 h-4 accent-[var(--color-primary)] shrink-0"
					/>
					<span>
						Ich habe die
						<a
							href="/datenschutz"
							target="_blank"
							rel="noopener noreferrer"
							class="font-semibold underline"
						>
							Datenschutzerklärung<span class="sr-only"> (öffnet in neuem Tab)</span>
						</a>
						zur Kenntnis genommen.
					</span>
				</label>
				<button
					type="submit"
					disabled={submitting}
					class="w-full min-h-[48px] bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold cursor-pointer disabled:opacity-60"
				>
					{submitting ? 'Aktiviere Zugang …' : 'Zugang jetzt aktivieren'}
				</button>
			</form>
		{/if}
	</div>
</div>
