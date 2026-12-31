<script lang="ts">
	import { page } from '$app/state';
	import {
		hasPermission,
		NEWS_CATEGORY_LABELS,
		type NewsCategory,
	} from '@chorisma/shared';
	import {
		createNewsComment,
		deleteNewsComment,
		fetchNewsPostDetail,
		getNewsAttachmentUrl,
		setNewsCommentVisibility,
		updateNewsComment,
		type NewsCommentItem,
		type NewsPostItem,
	} from '#lib/api/news.ts';
	import { formatFileSize, renderSafeMarkdown } from '#lib/markdown.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import { sessionStore } from '#lib/state/session.svelte.ts';

	const postId = $derived(page.params.id ?? '');

	let post = $state<NewsPostItem | null>(null);
	let comments = $state<NewsCommentItem[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let feedback = $state<string | null>(null);

	// Neuer Kommentar
	let newCommentBody = $state('');
	let postingComment = $state(false);

	// Eigenen Kommentar bearbeiten
	let editingCommentId = $state<string | null>(null);
	let editBody = $state('');
	let savingEdit = $state(false);

	// Moderations-Formular (Kommentar verbergen)
	let hidingCommentId = $state<string | null>(null);
	let hideReason = $state('');
	let moderating = $state(false);
	let latestRequestSeq = 0;

	const canModerate = $derived(
		sessionStore.user
			? hasPermission(sessionStore.user.role, 'news:manage')
			: false,
	);

	async function loadDetail(
		targetPostId: string,
		preserveFeedback = false,
		resetBeforeFetch = false,
	) {
		if (!targetPostId) return;
		const seq = ++latestRequestSeq;
		loading = true;
		error = null;
		if (!preserveFeedback) feedback = null;
		if (resetBeforeFetch) {
			post = null;
			comments = [];
			editingCommentId = null;
			editBody = '';
			hidingCommentId = null;
			hideReason = '';
			newCommentBody = '';
		}
		try {
			const res = await fetchNewsPostDetail(targetPostId);
			if (seq !== latestRequestSeq || postId !== targetPostId) return;
			post = res.post;
			comments = res.comments;
		} catch (err) {
			if (seq !== latestRequestSeq || postId !== targetPostId) return;
			post = null;
			comments = [];
			error =
				err instanceof Error
					? err.message
					: 'Beitrag konnte nicht geladen werden.';
		} finally {
			if (seq === latestRequestSeq && postId === targetPostId) {
				loading = false;
			}
		}
	}

	$effect(() => {
		if (!sessionStore.isAuthenticated || !postId) return;
		void loadDetail(postId, false, true);
	});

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

	function categoryBadgeTextClass(cat: NewsCategory): string {
		if (cat === 'rehearsal') return 'text-white';
		if (cat === 'concert') return 'text-black';
		return 'text-[var(--color-ink)]';
	}

	function formatDateTime(ts: number): string {
		return new Date(ts).toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
		});
	}

	async function handleAddComment(event: SubmitEvent) {
		event.preventDefault();
		const rawDraft = newCommentBody;
		const text = rawDraft.trim();
		if (!text || !post) return;
		const targetPostId = post.id;
		postingComment = true;
		error = null;
		feedback = null;
		try {
			await createNewsComment(targetPostId, text);
			if (postId !== targetPostId) return;
			if (newCommentBody === rawDraft) {
				newCommentBody = '';
			}
			feedback = 'Dein Kommentar wurde veröffentlicht.';
			await loadDetail(targetPostId, true);
		} catch (err) {
			if (postId !== targetPostId) return;
			error =
				err instanceof Error
					? err.message
					: 'Kommentar konnte nicht gespeichert werden.';
		} finally {
			postingComment = false;
		}
	}

	function startEdit(comment: NewsCommentItem) {
		editingCommentId = comment.id;
		editBody = comment.body;
		hidingCommentId = null;
		error = null;
	}

	async function handleSaveEdit(event: SubmitEvent, commentId: string) {
		event.preventDefault();
		const submittedBody = editBody;
		if (!submittedBody.trim()) return;
		const targetPostId = postId;
		savingEdit = true;
		error = null;
		feedback = null;
		try {
			await updateNewsComment(commentId, submittedBody.trim());
			if (postId !== targetPostId) return;
			if (editingCommentId === commentId && editBody === submittedBody) {
				editingCommentId = null;
				editBody = '';
			}
			feedback = 'Kommentar wurde aktualisiert.';
			await loadDetail(targetPostId, true);
		} catch (err) {
			if (postId !== targetPostId) return;
			error =
				err instanceof Error
					? err.message
					: 'Aktualisierung fehlgeschlagen.';
		} finally {
			savingEdit = false;
		}
	}

	async function handleDeleteComment(comment: NewsCommentItem) {
		const msg = comment.isOwn
			? 'Möchtest du deinen Kommentar wirklich löschen?'
			: `Kommentar von "${comment.authorName}" wirklich endgültig löschen?`;
		if (!confirm(msg)) return;
		const targetPostId = postId;
		error = null;
		feedback = null;
		try {
			await deleteNewsComment(comment.id);
			if (postId !== targetPostId) return;
			if (editingCommentId === comment.id) editingCommentId = null;
			if (hidingCommentId === comment.id) hidingCommentId = null;
			feedback = 'Kommentar wurde gelöscht.';
			await loadDetail(targetPostId, true);
		} catch (err) {
			if (postId !== targetPostId) return;
			error =
				err instanceof Error ? err.message : 'Löschen fehlgeschlagen.';
		}
	}

	function startHide(comment: NewsCommentItem) {
		hidingCommentId = comment.id;
		hideReason = comment.hiddenReason ?? '';
		editingCommentId = null;
		error = null;
	}

	async function handleToggleVisibility(
		commentId: string,
		hidden: boolean,
		reason?: string,
	) {
		const targetPostId = postId;
		const submittedReason = hideReason;
		moderating = true;
		error = null;
		feedback = null;
		try {
			await setNewsCommentVisibility(commentId, hidden, reason);
			if (postId !== targetPostId) return;
			if (
				hidingCommentId === commentId &&
				hideReason === submittedReason
			) {
				hidingCommentId = null;
				hideReason = '';
			}
			feedback = hidden
				? 'Kommentar wurde ausgeblendet.'
				: 'Kommentar ist wieder sichtbar.';
			await loadDetail(targetPostId, true);
		} catch (err) {
			if (postId !== targetPostId) return;
			error =
				err instanceof Error
					? err.message
					: 'Moderationsaktion fehlgeschlagen.';
		} finally {
			moderating = false;
		}
	}
</script>

<svelte:head>
	<title>{post ? `${post.title} – News` : 'News-Beitrag'} – CHORisma Leipzig</title>
</svelte:head>

<div class="max-w-3xl space-y-6">
	<div>
		<a
			href="/news"
			class="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-primary)] no-underline hover:underline"
		>
			← Zurück zu allen News
		</a>
	</div>

	{#if error}
		<div
			role="alert"
			class="p-4 text-sm bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger)]/30"
		>
			{error}
		</div>
	{/if}

	<div
		role="status"
		aria-live="polite"
		class={feedback
			? 'p-3.5 text-sm bg-[var(--color-success-bg)] text-[var(--color-success)] border border-[var(--color-success)]/30'
			: 'sr-only'}
	>
		{feedback ?? ''}
	</div>

	{#if loading && !post}
		<p role="status" class="text-sm text-[var(--color-ink-muted)] py-6">Lade Beitrag …</p>
	{:else if post}
		<article
			class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 sm:p-6"
			style="border-left: 4px solid {categoryAccent(post.category)}"
		>
			<div class="flex flex-wrap items-center gap-2 text-xs mb-2">
				<span
					class="px-2 py-0.5 font-semibold {categoryBadgeTextClass(post.category)}"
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
					{formatDateTime(post.publishedAt)} · {post.authorName}
				</span>
			</div>

			<h1 class="text-2xl sm:text-3xl font-bold tracking-tight">
				{post.title}
			</h1>

			<div class="mt-4 text-sm sm:text-base text-[var(--color-ink)]">
				{@html renderSafeMarkdown(post.bodyMarkdown)}
			</div>

			{#if post.attachments.length > 0}
				<div class="mt-5 pt-4 border-t border-[var(--color-border)] space-y-2">
					<h2 class="text-xs font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
						PDF-Anhänge (nur für Mitglieder)
					</h2>
					<div class="flex flex-wrap gap-2">
						{#each post.attachments as att (att.id)}
							<a
								href={getNewsAttachmentUrl(att.id)}
								target="_blank"
								rel="noopener noreferrer"
								class="min-h-[40px] px-3.5 inline-flex items-center gap-2 text-xs font-semibold bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] border border-[var(--color-border-strong)] text-[var(--color-ink)] no-underline"
							>
								<span class="px-1.5 py-0.5 bg-[var(--color-danger-bg)] text-[var(--color-danger)] font-bold text-[10px]">
									PDF
								</span>
								<span>{att.fileName}</span>
								<span class="text-[var(--color-ink-muted)] font-normal">
									({formatFileSize(att.sizeBytes)})
								</span>
								<span class="sr-only"> (öffnet in neuem Tab)</span>
							</a>
						{/each}
					</div>
				</div>
			{/if}
		</article>

		<!-- Kommentare / Diskussion -->
		<section class="space-y-4" aria-labelledby="comments-heading">
			<div class="flex items-center justify-between gap-2">
				<h2 id="comments-heading" class="text-xl font-bold">
					Kommentare ({post.commentCount})
				</h2>
				<a href="/nutzungsbedingungen" class="text-xs font-medium">
					Forenregeln
				</a>
			</div>

			{#if comments.length === 0}
				<p class="text-sm text-[var(--color-ink-muted)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
					Noch keine Kommentare – starte gerne die Diskussion!
				</p>
			{:else}
				<ol role="list" class="space-y-3 list-none m-0 p-0">
					{#each comments as comment (comment.id)}
						<li>
						<article
							class="border border-[var(--color-border)] p-4 {comment.isHidden
								? 'bg-[var(--color-surface)]'
								: 'bg-[var(--color-canvas)]'}"
						>
							<div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-muted)]">
								<div class="flex flex-wrap items-center gap-2">
									<Avatar
										name={comment.authorName}
										avatarUrl={comment.authorAvatarUrl}
										size="sm"
									/>
									<strong class="text-[var(--color-ink)]">{comment.authorName}</strong>
									<span>{formatDateTime(comment.createdAt)}</span>
									{#if comment.editedAt && !comment.isHidden}
										<span class="italic">(bearbeitet)</span>
									{/if}
									{#if comment.isHidden}
										<span class="px-1.5 py-0.5 bg-[var(--color-warning-bg)] text-[var(--color-warning)] font-semibold">
											Ausgeblendet
										</span>
									{/if}
								</div>

								<div class="flex flex-wrap items-center gap-2">
									{#if comment.isOwn && !comment.isHidden}
										<button
											type="button"
											aria-label="Kommentar von {comment.authorName} bearbeiten"
											onclick={() => startEdit(comment)}
											class="text-[var(--color-primary)] font-semibold hover:underline cursor-pointer bg-transparent border-0 p-0"
										>
											Bearbeiten
										</button>
									{/if}
									{#if canModerate}
										{#if comment.isHidden}
											<button
												type="button"
												disabled={moderating}
												aria-label="Kommentar von {comment.authorName} wieder einblenden"
												onclick={() => handleToggleVisibility(comment.id, false)}
												class="text-[var(--color-success)] font-semibold hover:underline cursor-pointer bg-transparent border-0 p-0"
											>
												Wieder einblenden
											</button>
										{:else}
											<button
												type="button"
												aria-label="Kommentar von {comment.authorName} verbergen"
												onclick={() => startHide(comment)}
												class="text-[var(--color-warning)] font-semibold hover:underline cursor-pointer bg-transparent border-0 p-0"
											>
												Verbergen
											</button>
										{/if}
									{/if}
									{#if comment.isOwn || canModerate}
										<button
											type="button"
											aria-label="Kommentar von {comment.authorName} löschen"
											onclick={() => handleDeleteComment(comment)}
											class="text-[var(--color-danger)] font-semibold hover:underline cursor-pointer bg-transparent border-0 p-0"
										>
											Löschen
										</button>
									{/if}
								</div>
							</div>

							{#if editingCommentId === comment.id}
								<form
									onsubmit={(e) => handleSaveEdit(e, comment.id)}
									class="mt-3 space-y-2"
								>
									<label for="edit-{comment.id}" class="sr-only">Kommentar bearbeiten</label>
									<textarea
										id="edit-{comment.id}"
										rows="3"
										required
										maxlength="2000"
										bind:value={editBody}
										class="w-full p-2.5 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
									></textarea>
									<div class="flex gap-2">
										<button
											type="submit"
											disabled={savingEdit}
											class="min-h-[36px] px-3.5 bg-[var(--color-primary)] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
										>
											{savingEdit ? 'Speichere …' : 'Speichern'}
										</button>
										<button
											type="button"
											onclick={() => (editingCommentId = null)}
											class="min-h-[36px] px-3 text-xs border border-[var(--color-border-strong)] bg-[var(--color-surface)] cursor-pointer"
										>
											Abbrechen
										</button>
									</div>
								</form>
							{:else if comment.isHidden}
								<p class="mt-2 text-sm italic text-[var(--color-ink-muted)]">
									Dieser Kommentar wurde von der Vereinsleitung ausgeblendet.
									{#if comment.hiddenReason}
										<span>(Grund: {comment.hiddenReason})</span>
									{/if}
								</p>
								{#if canModerate && comment.body}
									<div class="mt-2 p-2.5 bg-white/70 border border-dashed border-[var(--color-border-strong)] text-xs text-[var(--color-ink-muted)]">
										<span class="font-semibold block mb-0.5">Originaltext (nur für Vereinsleitung/Admin sichtbar):</span>
										<p class="whitespace-pre-wrap">{comment.body}</p>
									</div>
								{/if}
							{:else}
								<p class="mt-2 text-sm text-[var(--color-ink)] whitespace-pre-wrap leading-relaxed">
									{comment.body}
								</p>
							{/if}

							{#if hidingCommentId === comment.id}
								<form
									onsubmit={(e) => {
										e.preventDefault();
										void handleToggleVisibility(comment.id, true, hideReason);
									}}
									class="mt-3 p-3 bg-[var(--color-warning-bg)] border border-[var(--color-warning)]/30 space-y-2 text-xs"
								>
									<label for="hide-reason-{comment.id}" class="block font-semibold text-[var(--color-ink)]">
										Kommentar verbergen – optionaler Hinweis (für Mitglieder sichtbar):
									</label>
									<input
										id="hide-reason-{comment.id}"
										type="text"
										maxlength="240"
										bind:value={hideReason}
										placeholder="z. B. Verstoß gegen die Forenregeln"
										class="w-full min-h-[38px] px-2.5 bg-white border border-[var(--color-border-strong)]"
									/>
									<div class="flex gap-2">
										<button
											type="submit"
											disabled={moderating}
											class="min-h-[36px] px-3 bg-[var(--color-warning)] text-white font-semibold cursor-pointer disabled:opacity-60"
										>
											Jetzt ausblenden
										</button>
										<button
											type="button"
											onclick={() => (hidingCommentId = null)}
											class="min-h-[36px] px-3 bg-white border border-[var(--color-border-strong)] cursor-pointer"
										>
											Abbrechen
										</button>
									</div>
								</form>
							{/if}
						</article>
						</li>
					{/each}
				</ol>
			{/if}

			<!-- Neuer Kommentar -->
			<form
				onsubmit={handleAddComment}
				class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-4 sm:p-5 space-y-3"
			>
				<label for="new-comment" class="block text-sm font-bold">
					Kommentar schreiben
				</label>
				<textarea
					id="new-comment"
					rows="3"
					required
					maxlength="2000"
					aria-describedby="new-comment-hint"
					bind:value={newCommentBody}
					placeholder="Deine Rückmeldung oder Frage zu diesem Beitrag …"
					class="w-full p-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
				></textarea>
				<div
					id="new-comment-hint"
					class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-muted)]"
				>
					<span>
						Mit dem Absenden gelten unsere
						<a href="/nutzungsbedingungen" class="font-semibold underline">
							Forenregeln &amp; Nutzungsbedingungen
						</a>.
					</span>
					<span>{newCommentBody.length} / 2000</span>
				</div>
				<button
					type="submit"
					disabled={postingComment || !newCommentBody.trim()}
					class="min-h-[44px] px-5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
				>
					{postingComment ? 'Sende …' : 'Kommentar veröffentlichen'}
				</button>
			</form>
		</section>
	{/if}
</div>
