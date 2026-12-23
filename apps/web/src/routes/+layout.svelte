<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { isBoardOrAdmin, ROLE_LABELS } from '@chorisma/shared';
	import { sessionStore } from '$lib/state/session.svelte';

	let { children } = $props();

	const PUBLIC_ROUTES = ['/login', '/invite', '/forgot-password', '/reset-password'];
	const currentPath = $derived(page.url.pathname);
	const isPublicRoute = $derived(
		PUBLIC_ROUTES.some((route) => currentPath.startsWith(route)),
	);
	const showBoardNav = $derived(
		sessionStore.user ? isBoardOrAdmin(sessionStore.user.role) : false,
	);
	const logoAccentColor = $derived.by(() => {
		if (currentPath.startsWith('/directory')) return 'var(--chorisma-amber)';
		if (currentPath.startsWith('/me')) return 'var(--chorisma-sky)';
		if (currentPath.startsWith('/board')) return 'var(--chorisma-purple)';
		if (isPublicRoute) return '#000000';
		return 'var(--chorisma-steel)';
	});

	onMount(async () => {
		const profile = await sessionStore.refresh();
		if (!profile && !isPublicRoute) {
			const target = `${page.url.pathname}${page.url.search}`;
			const redirectParam =
				target && target !== '/'
					? `?redirect=${encodeURIComponent(target)}`
					: '';
			goto(`/login${redirectParam}`);
		}
	});

	async function handleLogout() {
		await sessionStore.logout();
		goto('/login');
	}
</script>

<div class="min-h-dvh flex flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
	<!-- Charakteristische CHORisma 6-Farben-Leiste (angelehnt an chorisma-leipzig.de) -->
	<div class="chorisma-rainbow-bar" aria-hidden="true">
		<div style="background: var(--chorisma-yellow)"></div>
		<div style="background: var(--chorisma-amber)"></div>
		<div style="background: var(--chorisma-orange)"></div>
		<div style="background: var(--chorisma-purple)"></div>
		<div style="background: var(--chorisma-steel)"></div>
		<div style="background: var(--chorisma-sky)"></div>
	</div>

	<header class="border-b border-[var(--color-border)] bg-[var(--color-canvas)] sticky top-0 z-20">
		<div class="chorisma-container flex items-center justify-between gap-4 py-3">
			<a
				href="/"
				class="flex items-center gap-2.5 no-underline hover:opacity-90 shrink-0"
				aria-label="CHORisma Leipzig Startseite"
			>
				<img
					src="/logo.png"
					alt="CHORisma Leipzig"
					width="400"
					height="137"
					class="h-9 sm:h-10 w-auto block transition-colors duration-200"
					style="background-color: {logoAccentColor}"
				/>
			</a>

			{#if sessionStore.user}
				<nav class="hidden md:flex items-center gap-1" aria-label="Hauptnavigation">
					<a
						href="/"
						class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath === '/'
							? 'bg-[var(--chorisma-steel)] text-white'
							: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
					>
						Start
					</a>
					<a
						href="/directory"
						class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath.startsWith('/directory')
							? 'bg-[var(--chorisma-amber)] text-[var(--color-ink)]'
							: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
					>
						Chorliste
					</a>
					<a
						href="/me"
						class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath.startsWith('/me')
							? 'bg-[var(--chorisma-sky)] text-white'
							: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
					>
						Mein Profil
					</a>
					{#if showBoardNav}
						<a
							href="/board"
							class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath.startsWith('/board')
								? 'bg-[var(--chorisma-purple)] text-white'
								: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
						>
							Vorstand
						</a>
					{/if}
				</nav>

				<div class="flex items-center gap-3">
					<span class="hidden sm:inline-flex items-center gap-1.5 text-xs text-[var(--color-ink-muted)]">
						<span class="font-semibold text-[var(--color-ink)]">{sessionStore.user.name}</span>
						<span class="px-2 py-0.5 bg-[var(--color-surface)] border border-[var(--color-border)]">
							{ROLE_LABELS[sessionStore.user.role]}
						</span>
					</span>
					<button
						type="button"
						onclick={handleLogout}
						class="min-h-[40px] px-3 text-sm font-medium border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
					>
						Abmelden
					</button>
				</div>
			{/if}
		</div>
	</header>

	<main class="flex-1 chorisma-container py-6 pb-24 md:pb-10">
		{#if sessionStore.loading && !isPublicRoute}
			<div class="py-12 text-center text-[var(--color-ink-muted)]">
				Lade Mitgliederbereich …
			</div>
		{:else}
			{@render children()}
		{/if}
	</main>

	<!-- Mobile Bottom Navigation -->
	{#if sessionStore.user}
		<nav
			class="md:hidden fixed bottom-0 inset-x-0 bg-[var(--color-canvas)] border-t border-[var(--color-border)] z-20"
			aria-label="Mobile Navigation"
		>
			<div class="grid {showBoardNav ? 'grid-cols-4' : 'grid-cols-3'} text-xs font-medium">
				<a
					href="/"
					class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath === '/'
						? 'text-[var(--color-primary)] border-t-2 border-[var(--color-primary)] font-semibold'
						: 'text-[var(--color-ink-muted)]'}"
				>
					Start
				</a>
				<a
					href="/directory"
					class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath.startsWith('/directory')
						? 'text-[var(--color-primary)] border-t-2 border-[var(--chorisma-amber)] font-semibold'
						: 'text-[var(--color-ink-muted)]'}"
				>
					Chorliste
				</a>
				<a
					href="/me"
					class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath.startsWith('/me')
						? 'text-[var(--color-primary)] border-t-2 border-[var(--chorisma-sky)] font-semibold'
						: 'text-[var(--color-ink-muted)]'}"
				>
					Profil
				</a>
				{#if showBoardNav}
					<a
						href="/board"
						class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath.startsWith('/board')
							? 'text-[var(--color-primary)] border-t-2 border-[var(--chorisma-purple)] font-semibold'
							: 'text-[var(--color-ink-muted)]'}"
					>
						Vorstand
					</a>
				{/if}
			</div>
		</nav>
	{/if}
</div>
