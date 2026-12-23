<script lang="ts">
	import { formatIsoDateDe } from '@chorisma/shared';
	import { updateMyProfile } from '$lib/api/auth';
	import { sessionStore } from '$lib/state/session.svelte';

	let address = $state('');
	let phone = $state('');
	let chocolateWish = $state('');
	let nameTag = $state('');
	let photoConsent = $state(false);
	let saving = $state(false);
	let statusMessage = $state<string | null>(null);
	let initialized = $state(false);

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
		try {
			await updateMyProfile({
				address,
				phone,
				chocolateWish,
				nameTag,
				photoConsent,
			});
			await sessionStore.refresh();
			statusMessage = 'Deine Änderungen wurden gespeichert.';
		} catch (err) {
			statusMessage =
				err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
		} finally {
			saving = false;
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

			{#if statusMessage}
				<p class="text-sm font-medium text-[var(--color-info)]">{statusMessage}</p>
			{/if}

			<button
				type="submit"
				disabled={saving}
				class="min-h-[46px] px-6 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white font-semibold cursor-pointer disabled:opacity-60"
			>
				{saving ? 'Speichere …' : 'Änderungen speichern'}
			</button>
		</form>
	</div>
{/if}
