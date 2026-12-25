<script lang="ts">
	import { page } from '$app/state';
	import {
		hasManagementAccess,
		hasPermission,
		type Permission,
	} from '@chorisma/shared';
	import { sessionStore } from '$lib/state/session.svelte';

	let { children } = $props();

	const currentPath = $derived(page.url.pathname);
	const userRole = $derived(sessionStore.user?.role ?? null);
	const allowed = $derived(userRole ? hasManagementAccess(userRole) : false);

	const allNavItems: Array<{
		href: string;
		label: string;
		exact: boolean;
		permission: Permission;
	}> = [
		{ href: '/board', label: 'Übersicht', exact: true, permission: 'rehearsal:manage' },
		{ href: '/board/news', label: 'Newsfeed', exact: false, permission: 'news:manage' },
		{ href: '/board/rehearsals', label: 'Proben & QR', exact: false, permission: 'rehearsal:manage' },
		{ href: '/board/absences', label: 'Fehlzeiten', exact: false, permission: 'rehearsal:manage' },
		{ href: '/board/trials', label: 'Schnupperer', exact: false, permission: 'members:manage' },
		{ href: '/board/members', label: 'Mitglieder', exact: false, permission: 'members:manage' },
		{ href: '/board/dues', label: 'Beiträge', exact: false, permission: 'dues:manage' },
		{ href: '/board/birthdays', label: 'Geburtstage', exact: false, permission: 'birthdays:manage' },
		{ href: '/board/audit', label: 'Audit-Log', exact: false, permission: 'audit:read' },
		{ href: '/board/errors', label: 'Fehlerlogs', exact: false, permission: 'admin:manage_roles' },
	];

	const navItems = $derived(
		userRole
			? allNavItems.filter((item) => hasPermission(userRole, item.permission))
			: [],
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
		Dieser Bereich ist ausschließlich für die Vereinsleitung (Vorstand &amp; Chorleitung) und Admins zugänglich.
	</div>
{:else}
	<div class="space-y-6">
		<nav
			aria-label="Verwaltungs-Navigation"
			class="flex gap-1.5 overflow-x-auto pb-2 border-b border-[var(--color-border)]"
		>
			{#each navItems as item}
				<a
					href={item.href}
					aria-current={isActive(item.href, item.exact) ? 'page' : undefined}
					class="min-h-[40px] px-3.5 inline-flex items-center text-sm font-medium whitespace-nowrap no-underline transition-colors {isActive(item.href, item.exact)
						? 'bg-[var(--chorisma-purple)] text-[var(--color-ink)] font-semibold'
						: 'bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-surface-hover)]'}"
				>
					{item.label}
				</a>
			{/each}
		</nav>

		{@render children()}
	</div>
{/if}
