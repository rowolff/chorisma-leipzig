<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { signInWithEmail } from '$lib/api/auth';
	import { sessionStore } from '$lib/state/session.svelte';

	let email = $state('');
	let password = $state('');
	let submitting = $state(false);
	let errorMessage = $state<string | null>(null);

	const isDev = import.meta.env.DEV;
	const redirectTarget = $derived.by(() => {
		const raw = page.url.searchParams.get('redirect');
		if (raw && raw.startsWith('/') && !raw.startsWith('//')) {
			return raw;
		}
		return '/';
	});

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = null;
		submitting = true;
		try {
			await signInWithEmail(email, password);
			await sessionStore.refresh();
			goto(redirectTarget);
		} catch (err) {
			errorMessage =
				err instanceof Error
					? err.message
					: 'Anmeldung fehlgeschlagen. Bitte prüfe E-Mail und Passwort.';
		} finally {
			submitting = false;
		}
	}

	function fillDemoAccount(demoEmail: string) {
		email = demoEmail;
		password = 'ChorismaDev2026!';
	}
</script>

<svelte:head>
	<title>Anmelden – CHORisma Leipzig</title>
</svelte:head>

<div class="max-w-md mx-auto mt-6 md:mt-12">
	<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-6 md:p-8">
		<div class="mb-6">
			<p class="text-xs uppercase tracking-wider font-semibold text-[var(--color-primary)] mb-1">
				Mitgliederbereich
			</p>
			<h1 class="text-2xl font-bold tracking-tight">Anmelden</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Zugang ausschließlich für eingeladene Mitglieder von CHORisma Leipzig e.V.
			</p>
		</div>

		{#if errorMessage}
			<div
				role="alert"
				class="mb-4 p-3 text-sm bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger)]/30"
			>
				{errorMessage}
			</div>
		{/if}

		<form onsubmit={handleSubmit} class="space-y-4">
			<div>
				<label for="email" class="block text-sm font-semibold mb-1">
					E-Mail-Adresse
				</label>
				<input
					id="email"
					type="email"
					required
					autocomplete="email"
					bind:value={email}
					placeholder="name@example.test"
					class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-[var(--color-ink)]"
				/>
			</div>

			<div>
				<label for="password" class="block text-sm font-semibold mb-1">
					Passwort
				</label>
				<input
					id="password"
					type="password"
					required
					autocomplete="current-password"
					bind:value={password}
					class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-[var(--color-ink)]"
				/>
			</div>

			<button
				type="submit"
				disabled={submitting}
				class="w-full min-h-[48px] bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold text-base transition-colors disabled:opacity-60 cursor-pointer"
			>
				{submitting ? 'Wird angemeldet …' : 'Anmelden'}
			</button>
		</form>

		<div class="mt-4 flex items-center justify-between text-xs">
			<a href="/forgot-password" class="font-medium">Passwort vergessen?</a>
		</div>

		<p class="text-xs text-[var(--color-ink-subtle)] mt-4 leading-relaxed">
			Noch keinen Zugang? Eine öffentliche Registrierung ist nicht möglich – bitte
			wende dich an den Vorstand für deinen persönlichen Einladungslink.
		</p>

		{#if isDev}
			<div class="mt-6 pt-5 border-t border-[var(--color-border)]">
				<p class="text-xs font-semibold uppercase tracking-wide text-[var(--color-ink-muted)] mb-2">
					Lokale Testkonten (Seed-Fantasiedaten)
				</p>
				<div class="flex flex-wrap gap-2">
					<button
						type="button"
						onclick={() => fillDemoAccount('admin@example.test')}
						class="min-h-[36px] px-2.5 text-xs border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
					>
						Admin
					</button>
					<button
						type="button"
						onclick={() => fillDemoAccount('vorstand@example.test')}
						class="min-h-[36px] px-2.5 text-xs border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
					>
						Vorstand
					</button>
					<button
						type="button"
						onclick={() => fillDemoAccount('chorleitung@example.test')}
						class="min-h-[36px] px-2.5 text-xs border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
					>
						Chorleitung
					</button>
					<button
						type="button"
						onclick={() => fillDemoAccount('mitglied@example.test')}
						class="min-h-[36px] px-2.5 text-xs border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
					>
						Mitglied
					</button>
				</div>
			</div>
		{/if}
	</div>
</div>
