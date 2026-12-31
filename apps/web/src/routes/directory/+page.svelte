<script lang="ts">
	import {
		VOICE_GROUPS,
		type DirectoryMember,
		type VoiceGroup,
	} from '@chorisma/shared';
	import { fetchDirectory } from '#lib/api/directory.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import { sessionStore } from '#lib/state/session.svelte.ts';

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

	<div class="grid gap-3 sm:grid-cols-2" role="search" aria-label="Mitglieder filtern">
		<div>
			<label for="directory-search" class="sr-only">Nach Name oder Namensschild suchen</label>
			<input
				id="directory-search"
				type="search"
				bind:value={searchQuery}
				placeholder="Nach Name suchen …"
				class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm"
			/>
		</div>
		<div>
			<label for="directory-voice" class="sr-only">Nach Stimmgruppe filtern</label>
			<select
				id="directory-voice"
				bind:value={voiceFilter}
				class="w-full min-h-[44px] px-3 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm"
			>
				<option value="">Alle Stimmgruppen</option>
				{#each VOICE_GROUPS as vg}
					<option value={vg}>{vg}</option>
				{/each}
			</select>
		</div>
	</div>

	<p
		role="status"
		aria-live="polite"
		class={loading || members.length === 0
			? 'text-sm text-[var(--color-ink-muted)]'
			: 'text-xs text-[var(--color-ink-muted)]'}
	>
		{#if loading}
			Lade Mitglieder …
		{:else if members.length === 0}
			Keine passenden Mitglieder gefunden.
		{:else}
			{members.length} {members.length === 1 ? 'Mitglied' : 'Mitglieder'} angezeigt
			{#if voiceFilter} in {voiceFilter}{/if}
			{#if searchQuery.trim()} für „{searchQuery.trim()}“{/if}.
		{/if}
	</p>

	{#if !loading && members.length > 0}
		<ul
			role="list"
			class="border border-[var(--color-border)] divide-y divide-[var(--color-border)] list-none m-0 p-0"
		>
			{#each members as item (item.id)}
				<li class="p-3.5 flex items-center justify-between gap-3 bg-[var(--color-canvas)]">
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
						<span class="sr-only">Stimmgruppe: </span>{item.voiceGroup ?? 'Keine Angabe'}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
</div>
