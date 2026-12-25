<script lang="ts">
	interface Props {
		name: string;
		avatarUrl?: string | null;
		size?: 'sm' | 'md' | 'lg' | 'xl';
		/** Standardmäßig true, wenn der Name direkt daneben steht (verhindert doppeltes Vorlesen im Screenreader). */
		decorative?: boolean;
	}

	let {
		name,
		avatarUrl = null,
		size = 'md',
		decorative = true,
	}: Props = $props();

	let imgFailed = $state(false);

	$effect(() => {
		// Bei neuer Avatar-URL Fehlerstatus zurücksetzen
		void avatarUrl;
		imgFailed = false;
	});

	const initials = $derived.by(() => {
		const parts = name
			.trim()
			.split(/\s+/)
			.filter(Boolean);
		if (parts.length === 0) return '?';
		if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
		return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
	});

	const sizeClasses = $derived.by(() => {
		switch (size) {
			case 'sm':
				return 'w-8 h-8 text-xs';
			case 'lg':
				return 'w-14 h-14 text-base';
			case 'xl':
				return 'w-20 h-20 text-xl';
			default:
				return 'w-10 h-10 text-xs';
		}
	});
</script>

{#if avatarUrl && !imgFailed}
	<img
		src={avatarUrl}
		alt={decorative ? '' : `Profilbild von ${name}`}
		aria-hidden={decorative ? 'true' : undefined}
		loading="lazy"
		decoding="async"
		onerror={() => (imgFailed = true)}
		class="{sizeClasses} rounded-full object-cover border border-[var(--color-border-strong)] bg-[var(--color-surface)] shrink-0"
	/>
{:else}
	<span
		role={decorative ? undefined : 'img'}
		aria-hidden={decorative ? 'true' : undefined}
		aria-label={decorative ? undefined : `Kein Profilbild für ${name}`}
		class="{sizeClasses} rounded-full inline-flex items-center justify-center font-bold bg-[var(--color-surface)] text-[var(--chorisma-steel)] border border-[var(--color-border-strong)] shrink-0 select-none"
	>
		{initials}
	</span>
{/if}
