<script lang="ts">
	import { page } from '$app/state';
	import { resetPassword } from '$lib/api/auth';

	const token = $derived(page.url.searchParams.get('token') ?? '');
	let password = $state('');
	let passwordRepeat = $state('');
	let submitting = $state(false);
	let done = $state(false);
	let errorMessage = $state<string | null>(null);

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = null;
		if (!token) {
			errorMessage = 'Ungültiger oder fehlender Reset-Token.';
			return;
		}
		if (password.length < 10) {
			errorMessage = 'Mindestens 10 Zeichen erforderlich.';
			return;
		}
		if (password !== passwordRepeat) {
			errorMessage = 'Passwörter stimmen nicht überein.';
			return;
		}
		submitting = true;
		try {
			await resetPassword(token, password);
			done = true;
		} catch (err) {
			errorMessage =
				err instanceof Error ? err.message : 'Zurücksetzen fehlgeschlagen.';
		} finally {
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>Neues Passwort – CHORisma Leipzig</title>
</svelte:head>

<div class="max-w-md mx-auto mt-6 md:mt-12">
	<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-6 md:p-8">
		<h1 class="text-2xl font-bold mb-4">Neues Passwort festlegen</h1>

		{#if done}
			<div class="p-4 bg-[var(--color-success-bg)] text-[var(--color-success)] text-sm">
				Dein Passwort wurde aktualisiert.
			</div>
			<a
				href="/login"
				class="mt-4 inline-flex items-center justify-center w-full min-h-[46px] bg-[var(--color-primary)] text-white font-semibold no-underline"
			>
				Jetzt anmelden
			</a>
		{:else}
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
					<label for="new-pw" class="block text-sm font-semibold mb-1">
						Neues Passwort (mind. 10 Zeichen)
					</label>
					<input
						id="new-pw"
						type="password"
						required
						minlength="10"
						bind:value={password}
						class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
					/>
				</div>
				<div>
					<label for="new-pw2" class="block text-sm font-semibold mb-1">
						Passwort wiederholen
					</label>
					<input
						id="new-pw2"
						type="password"
						required
						minlength="10"
						bind:value={passwordRepeat}
						class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
					/>
				</div>
				<button
					type="submit"
					disabled={submitting}
					class="w-full min-h-[46px] bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold cursor-pointer disabled:opacity-60"
				>
					{submitting ? 'Speichere …' : 'Passwort speichern'}
				</button>
			</form>
		{/if}
	</div>
</div>
