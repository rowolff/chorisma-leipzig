<script lang="ts">
	import { page } from '$app/state';
	import { isBoardOrAdmin } from '@chorisma/shared';
	import { sessionStore } from '$lib/state/session.svelte';

	let { children } = $props();

	const currentPath = $derived(page.url.pathname);
	const allowed = $derived(
		sessionStore.user ? isBoardOrAdmin(sessionStore.user.role) : false,
	);
	const isAdmin = $derived(sessionStore.user?.role === 'admin');

	const baseNavItems = [
		{ href: '/board', label: 'Übersicht', exact: true },
		{ href: '/board/rehearsals', label: 'Proben & QR', exact: false },
		{ href: '/board/absences', label: 'Fehlzeiten', exact: false },
		{ href: '/board/trials', label: 'Schnupperer', exact: false },
		{ href: '/board/members', label: 'Mitglieder', exact: false },
		{ href: '/board/dues', label: 'Beiträge', exact: false },
		{ href: '/board/birthdays', label: 'Geburtstage', exact: false },
	];

	const navItems = $derived(
		isAdmin
			? [...baseNavItems, { href: '/board/errors', label: 'Fehlerlogs', exact: false }]
			: baseNavItems,
	);

	function isActive(href: string, exact: boolean): boolean {
		return exact ? currentPath === href : currentPath.startsWith(href);
	}
</script>

{#if sessionStore.user && !allowed}
	<div
		role="alert"
		class="p-4 bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger)]/30 text-sm"
	>
		Dieser Bereich ist ausschließlich für Vorstand und Admins zugänglich.
	</div>
{:else}
	<div class="space-y-6">
		<nav
			aria-label="Vorstands-Navigation"
			class="flex gap-1.5 overflow-x-auto pb-2 border-b border-[var(--color-border)]"
		>
			{#each navItems as item}
				<a
					href={item.href}
					class="min-h-[40px] px-3.5 inline-flex items-center text-sm font-medium whitespace-nowrap no-underline transition-colors {isActive(item.href, item.exact)
						? 'bg-[var(--chorisma-purple)] text-white'
						: 'bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-surface-hover)]'}"
				>
					{item.label}
				</a>
			{/each}
		</nav>

		{@render children()}
	</div>
{/if}
