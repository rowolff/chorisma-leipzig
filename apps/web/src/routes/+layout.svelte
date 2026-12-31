<script lang="ts">
	import '../app.css';
	import { onMount, tick } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		CURRENT_PRIVACY_POLICY_VERSION,
		hasManagementAccess,
		ROLE_LABELS,
	} from '@chorisma/shared';
	import { acceptPrivacyPolicy } from '#lib/api/auth.ts';
	import PrivacyNoticeModal from '#lib/components/PrivacyNoticeModal.svelte';
	import { sessionStore } from '#lib/state/session.svelte.ts';
	import { initClientErrorTelemetry } from '#lib/telemetry.ts';

	const PRIVACY_STORAGE_KEY = 'chorisma_privacy_notice_version';

	let { children } = $props();

	const PUBLIC_ROUTES = [
		'/login',
		'/invite',
		'/forgot-password',
		'/reset-password',
		'/impressum',
		'/datenschutz',
		'/nutzungsbedingungen',
	];
	const LEGAL_ROUTES = ['/impressum', '/datenschutz', '/nutzungsbedingungen'];

	const currentPath = $derived(page.url.pathname);
	const isPublicRoute = $derived(
		PUBLIC_ROUTES.some((route) => currentPath.startsWith(route)),
	);
	const isLegalRoute = $derived(
		LEGAL_ROUTES.some((route) => currentPath.startsWith(route)),
	);
	const showBoardNav = $derived(
		sessionStore.user ? hasManagementAccess(sessionStore.user.role) : false,
	);
	const logoAccentColor = $derived.by(() => {
		if (currentPath.startsWith('/news')) return 'var(--chorisma-orange)';
		if (currentPath.startsWith('/directory')) return 'var(--chorisma-amber)';
		if (currentPath.startsWith('/me')) return 'var(--chorisma-sky)';
		if (currentPath.startsWith('/board')) return 'var(--chorisma-purple)';
		if (isPublicRoute) return '#000000';
		return 'var(--chorisma-steel)';
	});

	let devicePrivacyVersion = $state<string | null>(null);
	let privacyCheckedLocally = $state(false);
	let syncingPrivacyToServer = $state(false);
	let mainEl = $state<HTMLElement | null>(null);
	let privacyReturnFocus: HTMLElement | null = null;

	afterNavigate(async (navigation) => {
		// Nur bei echten Client-Navigationen (nicht beim Erstaufruf) Fokus setzen;
		// SvelteKit kündigt document.title bereits über seine eigene Live-Region an.
		if (!navigation.from) return;
		await tick();
		if (!showPrivacyModal && !page.url.hash) {
			mainEl?.focus({ preventScroll: true });
		}
	});

	const showPrivacyModal = $derived(
		privacyCheckedLocally &&
			!isLegalRoute &&
			devicePrivacyVersion !== CURRENT_PRIVACY_POLICY_VERSION,
	);

	async function syncPrivacyToServerIfNeeded() {
		const user = sessionStore.user;
		if (
			!user ||
			syncingPrivacyToServer ||
			devicePrivacyVersion !== CURRENT_PRIVACY_POLICY_VERSION ||
			user.privacyPolicyVersion === CURRENT_PRIVACY_POLICY_VERSION
		) {
			return;
		}
		syncingPrivacyToServer = true;
		try {
			const res = await acceptPrivacyPolicy(CURRENT_PRIVACY_POLICY_VERSION);
			if (sessionStore.profile) {
				sessionStore.profile = {
					...sessionStore.profile,
					user: {
						...sessionStore.profile.user,
						privacyAcceptedAt: res.privacyAcceptedAt,
						privacyPolicyVersion: res.privacyPolicyVersion,
					},
				};
			}
		} catch {
			// Wird beim nächsten Login erneut synchronisiert
		} finally {
			syncingPrivacyToServer = false;
		}
	}

	onMount(async () => {
		initClientErrorTelemetry();
		try {
			devicePrivacyVersion = localStorage.getItem(PRIVACY_STORAGE_KEY);
		} catch {
			devicePrivacyVersion = null;
		}
		privacyCheckedLocally = true;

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

	$effect(() => {
		if (
			sessionStore.user &&
			devicePrivacyVersion === CURRENT_PRIVACY_POLICY_VERSION &&
			sessionStore.user.privacyPolicyVersion !== CURRENT_PRIVACY_POLICY_VERSION
		) {
			void syncPrivacyToServerIfNeeded();
		}
	});

	async function handleAcceptPrivacy() {
		devicePrivacyVersion = CURRENT_PRIVACY_POLICY_VERSION;
		try {
			localStorage.setItem(PRIVACY_STORAGE_KEY, CURRENT_PRIVACY_POLICY_VERSION);
		} catch {
			// localStorage evtl. deaktiviert
		}
		await tick();
		if (privacyReturnFocus && privacyReturnFocus.isConnected) {
			privacyReturnFocus.focus();
		} else {
			mainEl?.focus({ preventScroll: true });
		}
		privacyReturnFocus = null;
		await syncPrivacyToServerIfNeeded();
	}

	function reopenPrivacyNotice() {
		privacyReturnFocus =
			document.activeElement instanceof HTMLElement
				? document.activeElement
				: null;
		devicePrivacyVersion = null;
	}

	async function handleLogout() {
		await sessionStore.logout();
		goto('/login');
	}
</script>

<div class="min-h-dvh flex flex-col bg-[var(--color-canvas)] text-[var(--color-ink)]">
	<div class="min-h-dvh flex flex-col" inert={showPrivacyModal}>
		<a href="#main-content" class="skip-link">
			Zum Hauptinhalt springen
		</a>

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
					href={sessionStore.user ? '/' : '/login'}
					class="flex items-center gap-2.5 no-underline hover:opacity-90 shrink-0"
					aria-label="CHORisma Leipzig Startseite"
				>
					<img
						src="/logo.png"
						alt=""
						aria-hidden="true"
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
							aria-current={currentPath === '/' ? 'page' : undefined}
							class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath === '/'
								? 'bg-[var(--chorisma-steel)] text-white'
								: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
						>
							Start
						</a>
						<a
							href="/news"
							aria-current={currentPath.startsWith('/news') ? 'page' : undefined}
							class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath.startsWith('/news')
								? 'bg-[var(--chorisma-orange)] text-[var(--color-ink)] font-semibold'
								: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
						>
							News
						</a>
						<a
							href="/directory"
							aria-current={currentPath.startsWith('/directory') ? 'page' : undefined}
							class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath.startsWith('/directory')
								? 'bg-[var(--chorisma-amber)] text-[var(--color-ink)] font-semibold'
								: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
						>
							Mitglieder
						</a>
						<a
							href="/me"
							aria-current={currentPath.startsWith('/me') ? 'page' : undefined}
							class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath.startsWith('/me')
								? 'bg-[var(--chorisma-sky)] text-[var(--color-ink)] font-semibold'
								: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
						>
							Mein Profil
						</a>
						{#if showBoardNav}
							<a
								href="/board"
								aria-current={currentPath.startsWith('/board') ? 'page' : undefined}
								class="px-3 py-2 text-sm font-medium no-underline transition-colors {currentPath.startsWith('/board')
									? 'bg-[var(--chorisma-purple)] text-black font-semibold'
									: 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'}"
							>
								Vereinsleitung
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
				{:else if isLegalRoute}
					<a
						href="/login"
						class="min-h-[40px] px-3.5 inline-flex items-center text-sm font-semibold bg-[var(--color-primary)] text-white no-underline hover:bg-[var(--color-primary-hover)]"
					>
						Zur Anmeldung
					</a>
				{/if}
			</div>
		</header>

		<main
			id="main-content"
			bind:this={mainEl}
			tabindex="-1"
			class="flex-1 chorisma-container py-6"
		>
			{#if sessionStore.loading && !isPublicRoute}
				<div role="status" class="py-12 text-center text-[var(--color-ink-muted)]">
					Lade Mitgliederbereich …
				</div>
			{:else}
				{@render children()}
			{/if}
		</main>

		<!-- Dauerhaft erreichbarer Rechtliches-Footer (§ 5 DDG / Art. 13 DSGVO) -->
		<footer
			class="border-t border-[var(--color-border)] bg-[var(--color-surface)] text-xs text-[var(--color-ink-muted)] {sessionStore.user ? 'pb-20 md:pb-6' : 'pb-6'} pt-5"
		>
			<div class="chorisma-container flex flex-wrap items-center justify-between gap-3">
				<span>© {new Date().getFullYear()} Chorisma e. V. Leipzig</span>
				<nav aria-label="Rechtliche Hinweise" class="flex flex-wrap items-center gap-4">
					<a
						href="/impressum"
						aria-current={currentPath === '/impressum' ? 'page' : undefined}
						class="font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
					>
						Impressum
					</a>
					<a
						href="/datenschutz"
						aria-current={currentPath === '/datenschutz' ? 'page' : undefined}
						class="font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
					>
						Datenschutz
					</a>
					<a
						href="/nutzungsbedingungen"
						aria-current={currentPath === '/nutzungsbedingungen' ? 'page' : undefined}
						class="font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
					>
						Forenregeln
					</a>
					{#if !isLegalRoute}
						<button
							type="button"
							onclick={reopenPrivacyNotice}
							class="font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] underline cursor-pointer bg-transparent border-0 p-0"
						>
							Datenschutzhinweis
						</button>
					{/if}
				</nav>
			</div>
		</footer>

		<!-- Mobile Bottom Navigation -->
		{#if sessionStore.user}
			<nav
				class="md:hidden fixed bottom-0 inset-x-0 bg-[var(--color-canvas)] border-t border-[var(--color-border)] z-20"
				aria-label="Mobile Navigation"
			>
				<div class="grid {showBoardNav ? 'grid-cols-5' : 'grid-cols-4'} text-xs font-medium">
					<a
						href="/"
						aria-current={currentPath === '/' ? 'page' : undefined}
						class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath === '/'
							? 'text-[var(--color-primary)] border-t-2 border-[var(--color-primary)] font-semibold'
							: 'text-[var(--color-ink-muted)]'}"
					>
						Start
					</a>
					<a
						href="/news"
						aria-current={currentPath.startsWith('/news') ? 'page' : undefined}
						class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath.startsWith('/news')
							? 'text-[var(--color-primary)] border-t-2 border-[var(--chorisma-orange)] font-semibold'
							: 'text-[var(--color-ink-muted)]'}"
					>
						News
					</a>
					<a
						href="/directory"
						aria-current={currentPath.startsWith('/directory') ? 'page' : undefined}
						class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath.startsWith('/directory')
							? 'text-[var(--color-primary)] border-t-2 border-[var(--chorisma-amber)] font-semibold'
							: 'text-[var(--color-ink-muted)]'}"
					>
						Mitglieder
					</a>
					<a
						href="/me"
						aria-current={currentPath.startsWith('/me') ? 'page' : undefined}
						class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath.startsWith('/me')
							? 'text-[var(--color-primary)] border-t-2 border-[var(--chorisma-sky)] font-semibold'
							: 'text-[var(--color-ink-muted)]'}"
					>
						Profil
					</a>
					{#if showBoardNav}
						<a
							href="/board"
							aria-current={currentPath.startsWith('/board') ? 'page' : undefined}
							class="min-h-[52px] flex flex-col items-center justify-center no-underline {currentPath.startsWith('/board')
								? 'text-[var(--color-primary)] border-t-2 border-[var(--chorisma-purple)] font-semibold'
								: 'text-[var(--color-ink-muted)]'}"
						>
							Leitung
						</a>
					{/if}
				</div>
			</nav>
		{/if}
	</div>

	<PrivacyNoticeModal open={showPrivacyModal} onAccept={handleAcceptPrivacy} />
</div>
