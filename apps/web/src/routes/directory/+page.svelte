<script lang="ts">
	import {
		VOICE_GROUPS,
		type DirectoryMember,
		type VoiceGroup,
	} from '@chorisma/shared';
	import { fetchDirectory } from '$lib/api/directory';
	import Avatar from '$lib/components/Avatar.svelte';
	import { sessionStore } from '$lib/state/session.svelte';

	let members = $state<DirectoryMember[]>([]);
	let loading = $state(true);
	let voiceFilter = $state<VoiceGroup | ''>('');
	let searchQuery = $state('');

	$effect(() => {
		if (!sessionStore.isAuthenticated) return;
		loading = true;
		fetchDirectory({
			voiceGroup: voiceFilter,
			q: searchQuery,
		})
			.then((rows) => {
				members = rows;
			})
			.catch(() => {
				members = [];
			})
			.finally(() => {
				loading = false;
			});
	});
</script>

<svelte:head>
	<title>Mitglieder – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-5">
	<div class="border-l-4 border-[var(--chorisma-amber)] pl-4">
		<h1 class="text-2xl font-bold">Mitglieder</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Datenschutzkonforme Übersicht (nur Name, Namensschild und Stimmgruppe).
		</p>
	</div>

	<div class="grid gap-3 sm:grid-cols-2">
		<input
			type="search"
			bind:value={searchQuery}
			placeholder="Nach Name suchen …"
			class="min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm"
		/>
		<select
			bind:value={voiceFilter}
			aria-label="Nach Stimmgruppe filtern"
			class="min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm"
		>
			<option value="">Alle Stimmgruppen</option>
			{#each VOICE_GROUPS as vg}
				<option value={vg}>{vg}</option>
			{/each}
		</select>
	</div>

	{#if loading}
		<p class="text-sm text-[var(--color-ink-muted)]">Lade Mitglieder …</p>
	{:else if members.length === 0}
		<p class="text-sm text-[var(--color-ink-muted)]">Keine passenden Mitglieder gefunden.</p>
	{:else}
		<div class="border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
			{#each members as item (item.id)}
				<div class="p-3.5 flex items-center justify-between gap-3 bg-[var(--color-canvas)]">
					<div class="flex items-center gap-3 min-w-0">
						<Avatar
							name="{item.firstName} {item.lastName}"
							avatarUrl={item.avatarUrl}
							size="md"
						/>
						<div class="min-w-0">
							<div class="font-semibold text-sm truncate">
								{item.firstName} {item.lastName}
							</div>
							{#if item.nameTag && item.nameTag !== item.firstName}
								<div class="text-xs text-[var(--color-ink-muted)] truncate">
									Namensschild: {item.nameTag}
								</div>
							{/if}
						</div>
					</div>
					<span class="px-2.5 py-1 text-xs font-semibold bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-ink)] shrink-0">
						{item.voiceGroup ?? '–'}
					</span>
				</div>
			{/each}
		</div>
	{/if}
</div>
