<script lang="ts">
	import { requestPasswordReset } from '#lib/api/auth.ts';

	let email = $state('');
	let submitting = $state(false);
	let sent = $state(false);
	let errorMessage = $state<string | null>(null);

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		submitting = true;
		errorMessage = null;
		try {
			const redirectTo = `${window.location.origin}/reset-password`;
			await requestPasswordReset(email, redirectTo);
			sent = true;
		} catch (err) {
			errorMessage =
				err instanceof Error ? err.message : 'Anfrage fehlgeschlagen.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Passwort vergessen – CHORisma Leipzig</title>
</svelte:head>

<div class="max-w-md mx-auto mt-6 md:mt-12">
	<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-6 md:p-8">
		<h1 class="text-2xl font-bold mb-2">Passwort zurücksetzen</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mb-5">
			Gib deine hinterlegte E-Mail-Adresse ein. Falls ein Zugang existiert, senden
			wir dir einen Link zum Zurücksetzen.
		</p>

		<div
			role="status"
			aria-live="polite"
			class={sent ? 'p-4 bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm' : 'sr-only'}
		>
			{#if sent}
				Falls ein Konto für <strong>{email}</strong> existiert, wurde ein
				Reset-Link versendet (im lokalen Modus in der API-Konsole sichtbar).
			{/if}
		</div>

		{#if !sent}
			{#if errorMessage}
				<div
					role="alert"
					class="mb-4 p-3 text-sm bg-[var(--color-danger-bg)] text-[var(--color-danger)]"
				>
					{errorMessage}
				</div>
			{/if}

			<form onsubmit={handleSubmit} class="space-y-4">
				<div>
					<label for="reset-email" class="block text-sm font-semibold mb-1">
						E-Mail-Adresse
					</label>
					<input
						id="reset-email"
						type="email"
						required
						autocomplete="email"
						bind:value={email}
						class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
					/>
				</div>
				<button
					type="submit"
					disabled={submitting}
					class="w-full min-h-[46px] bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold cursor-pointer disabled:opacity-60"
				>
					{submitting ? 'Sende …' : 'Reset-Link anfordern'}
				</button>
			</form>
		{/if}

		<a href="/login" class="inline-block mt-5 text-sm font-medium">
			← Zurück zur Anmeldung
		</a>
	</div>
</div>
