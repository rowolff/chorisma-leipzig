<script lang="ts">
	import {
		hasPermission,
		NEWS_CATEGORY_LABELS,
		type NewsCategory,
	} from '@chorisma/shared';
	import { fetchNewsPage, type NewsPostItem } from '$lib/api/news';
	import { sessionStore } from '$lib/state/session.svelte';

	let posts = $state<NewsPostItem[]>([]);
	let total = $state(0);
	let currentPage = $state(1);
	let totalPages = $state(1);
	const PAGE_SIZE = 10;

	let searchInput = $state('');
	let activeQuery = $state('');
	let loading = $state(true);
	let error = $state<string | null>(null);

	const canManageNews = $derived(
		sessionStore.user
			? hasPermission(sessionStore.user.role, 'news:manage')
			: false,
	);

	async function loadPage(pageNum: number, query: string) {
		loading = true;
		error = null;
		try {
			const res = await fetchNewsPage({
				page: pageNum,
				limit: PAGE_SIZE,
				q: query || undefined,
			});
			posts = res.posts;
			total = res.total;
			currentPage = res.page;
			totalPages = res.totalPages;
		} catch (err) {
			error =
				err instanceof Error
					? err.message
					: 'News konnten nicht geladen werden.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (!sessionStore.isAuthenticated) return;
		void loadPage(currentPage, activeQuery);
	});

	function handleSearch(event: SubmitEvent) {
		event.preventDefault();
		currentPage = 1;
		activeQuery = searchInput.trim();
	}

	function resetSearch() {
		searchInput = '';
		activeQuery = '';
		currentPage = 1;
	}

	function categoryAccent(cat: NewsCategory): string {
		switch (cat) {
			case 'concert':
				return 'var(--chorisma-purple)';
			case 'rehearsal':
				return 'var(--chorisma-steel)';
			case 'event':
				return 'var(--chorisma-orange)';
			default:
				return 'var(--chorisma-sky)';
		}
	}

	function formatDate(ts: number): string {
		return new Date(ts).toLocaleDateString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
		});
	}
</script>

<svelte:head>
	<title>News &amp; Forum – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-6">
	<div class="flex flex-wrap items-start justify-between gap-4 border-l-4 border-[var(--chorisma-orange)] pl-4">
		<div>
			<h1 class="text-2xl md:text-3xl font-bold tracking-tight">News &amp; Diskussionen</h1>
			<p class="text-sm text-[var(--color-ink-muted)] mt-1">
				Alle Vereins-Mitteilungen, Probeninfos, PDF-Anhänge und Kommentare an einem Ort.
			</p>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if canManageNews}
				<a
					href="/board/news"
					class="min-h-[40px] px-3.5 inline-flex items-center text-xs font-semibold bg-[var(--chorisma-purple)] text-white no-underline hover:opacity-90"
				>
					+ Beitrag verwalten
				</a>
			{/if}
			<a
				href="/nutzungsbedingungen"
				class="min-h-[40px] px-3.5 inline-flex items-center text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] text-[var(--color-ink)] no-underline"
			>
				Forenregeln
			</a>
		</div>
	</div>

	<!-- Stichwortsuche -->
	<form onsubmit={handleSearch} class="flex flex-wrap gap-2" role="search" aria-label="News durchsuchen">
		<label for="news-search" class="sr-only">Stichwortsuche in News</label>
		<input
			id="news-search"
			type="search"
			bind:value={searchInput}
			placeholder="Stichwort in Titel oder Text suchen …"
			class="flex-1 min-w-[220px] min-h-[44px] px-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
		/>
		<button
			type="submit"
			class="min-h-[44px] px-4 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer"
		>
			Suchen
		</button>
		{#if activeQuery}
			<button
				type="button"
				onclick={resetSearch}
				class="min-h-[44px] px-3.5 text-sm font-medium border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
			>
				Zurücksetzen
			</button>
		{/if}
	</form>

	{#if activeQuery}
		<p class="text-xs text-[var(--color-ink-muted)]" role="status">
			Suchergebnisse für <strong class="text-[var(--color-ink)]">„{activeQuery}“</strong>:
			{total} {total === 1 ? 'Beitrag' : 'Beiträge'} gefunden.
		</p>
	{/if}

	{#if error}
		<div
			role="alert"
			class="p-4 text-sm bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger)]/30"
		>
			{error}
		</div>
	{:else if loading}
		<p class="text-sm text-[var(--color-ink-muted)] py-6">Lade Beiträge …</p>
	{:else if posts.length === 0}
		<div class="border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-sm text-[var(--color-ink-muted)]">
			{activeQuery
				? 'Keine Beiträge für diesen Suchbegriff gefunden.'
				: 'Es wurden noch keine News-Beiträge veröffentlicht.'}
		</div>
	{:else}
		<div class="divide-y divide-[var(--color-border)] border border-[var(--color-border)] bg-[var(--color-canvas)]">
			{#each posts as post (post.id)}
				<a
					href="/news/{post.id}"
					class="block p-4 sm:p-5 hover:bg-[var(--color-surface)] no-underline transition-colors"
					style="border-left: 4px solid {categoryAccent(post.category)}"
				>
					<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
						<div class="min-w-0">
							<div class="flex flex-wrap items-center gap-2 text-xs mb-1.5">
								<span
									class="px-2 py-0.5 font-semibold text-white"
									style="background: {categoryAccent(post.category)}"
								>
									{NEWS_CATEGORY_LABELS[post.category]}
								</span>
								{#if post.pinned}
									<span class="px-2 py-0.5 font-semibold bg-[var(--color-warning-bg)] text-[var(--color-warning)]">
										Angepinnt
									</span>
								{/if}
								<span class="text-[var(--color-ink-muted)]">
									{formatDate(post.publishedAt)} · {post.authorName}
								</span>
							</div>
							<h2 class="text-base sm:text-lg font-bold text-[var(--color-ink)]">
								{post.title}
							</h2>
						</div>

						<div class="flex items-center gap-2 shrink-0 text-xs">
							{#if post.attachments.length > 0}
								<span class="px-2 py-1 bg-[var(--color-danger-bg)] text-[var(--color-danger)] font-semibold">
									{post.attachments.length} PDF
								</span>
							{/if}
							<span class="px-2.5 py-1 bg-[var(--color-surface)] border border-[var(--color-border)] font-semibold text-[var(--color-ink)]">
								{post.commentCount} {post.commentCount === 1 ? 'Kommentar' : 'Kommentare'}
							</span>
						</div>
					</div>
				</a>
			{/each}
		</div>

		<!-- Pagination -->
		<nav
			aria-label="Seitennavigation"
			class="flex flex-wrap items-center justify-between gap-3 pt-2 text-sm"
		>
			<p class="text-xs text-[var(--color-ink-muted)]">
				Seite <strong>{currentPage}</strong> von <strong>{totalPages}</strong> · {total}
				{total === 1 ? 'Beitrag' : 'Beiträge'}
			</p>
			<div class="flex items-center gap-2">
				<button
					type="button"
					disabled={currentPage <= 1}
					onclick={() => (currentPage = Math.max(1, currentPage - 1))}
					class="min-h-[40px] px-3.5 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
				>
					← Zurück
				</button>
				<button
					type="button"
					disabled={currentPage >= totalPages}
					onclick={() => (currentPage = Math.min(totalPages, currentPage + 1))}
					class="min-h-[40px] px-3.5 text-xs font-semibold border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
				>
					Weiter →
				</button>
			</div>
		</nav>
	{/if}
</div>
