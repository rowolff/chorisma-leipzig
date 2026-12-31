<script lang="ts">
	import { page } from '$app/state';
	import { formatIsoDateDe } from '@chorisma/shared';
	import { submitQrCheckin, type QrCheckinResult } from '#lib/api/rehearsals.ts';
	import { sessionStore } from '#lib/state/session.svelte.ts';

	const token = $derived(page.url.searchParams.get('token') ?? '');

	let checking = $state(false);
	let attempted = $state(false);
	let result = $state<QrCheckinResult | null>(null);
	let errorMessage = $state<string | null>(null);

	async function runCheckin() {
		if (!token) {
			errorMessage = 'Kein QR-Token in der URL gefunden.';
			return;
		}
		checking = true;
		errorMessage = null;
		try {
			result = await submitQrCheckin(token);
		} catch (err) {
			errorMessage =
				err instanceof Error ? err.message : 'Check-in fehlgeschlagen.';
		} finally {
			checking = false;
		}
	}

	$effect(() => {
		if (sessionStore.isAuthenticated && token && !attempted) {
			attempted = true;
			runCheckin();
		}
	});
</script>

<svelte:head>
	<title>Proben-Check-in – CHORisma Leipzig</title>
</svelte:head>

<div class="max-w-md mx-auto mt-6">
	<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-6 text-center space-y-4">
		<p class="text-xs uppercase tracking-wider font-bold text-[var(--chorisma-steel)]">
			QR-Proben-Check-in
		</p>

		<div role="status" aria-live="polite" class="sr-only">
			{#if checking}
				Check-in läuft. Deine Anwesenheit wird gerade eingetragen.
			{:else if result}
				Eingecheckt für {result.title} am {formatIsoDateDe(result.rehearsalDate)}.
			{/if}
		</div>

		{#if checking}
			<div>
				<h1 class="text-2xl font-bold">Check-in läuft …</h1>
				<p class="text-sm text-[var(--color-ink-muted)] mt-2">
					Deine Anwesenheit wird gerade eingetragen.
				</p>
			</div>
		{:else if result}
			<div class="p-4 bg-[var(--color-success-bg)] text-[var(--color-success)]">
				<h1 class="text-2xl font-bold">Eingecheckt!</h1>
				<p class="text-sm mt-1">
					Schön, dass du da bist, <strong>{sessionStore.user?.name}</strong>!
				</p>
			</div>
			<div class="text-sm text-[var(--color-ink-muted)] space-y-1">
				<p class="font-semibold text-[var(--color-ink)]">{result.title}</p>
				<p>Donnerstag, {formatIsoDateDe(result.rehearsalDate)}</p>
				<p>
					Zeitpunkt:
					{new Date(result.checkedInAt).toLocaleTimeString('de-DE', {
						hour: '2-digit',
						minute: '2-digit',
					})} Uhr
				</p>
			</div>
			<a
				href="/"
				class="inline-flex items-center justify-center w-full min-h-[46px] bg-[var(--color-primary)] text-white font-semibold no-underline"
			>
				Zur Startseite
			</a>
		{:else if errorMessage}
			<div
				role="alert"
				class="p-4 bg-[var(--color-danger-bg)] text-[var(--color-danger)] text-sm"
			>
				<h1 class="font-bold text-lg text-[var(--color-danger)] mb-1">Check-in nicht möglich</h1>
				<p>{errorMessage}</p>
			</div>
			<div class="flex flex-col gap-2">
				{#if token}
					<button
						type="button"
						onclick={runCheckin}
						class="w-full min-h-[44px] bg-[var(--color-primary)] text-white font-semibold cursor-pointer"
					>
						Erneut versuchen
					</button>
				{/if}
				<a href="/" class="text-sm font-medium py-2">Zur Startseite</a>
			</div>
		{:else if !token}
			<h1 class="text-xl font-bold">Kein QR-Code erkannt</h1>
			<p class="text-sm text-[var(--color-ink-muted)]">
				Scanne den ausgehängten QR-Code bei der Donnerstagsprobe direkt mit deiner
				Smartphone-Kamera.
			</p>
		{/if}
	</div>
</div>
