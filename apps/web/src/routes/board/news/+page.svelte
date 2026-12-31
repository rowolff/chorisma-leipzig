<script lang="ts">
	import {
		NEWS_AUDIENCE_LABELS,
		NEWS_CATEGORY_LABELS,
		type NewsCategory,
		type NewsTargetAudience,
	} from '@chorisma/shared';
	import {
		deleteNewsDraftAttachment,
		deleteNewsPost,
		fetchBoardNews,
		getNewsAttachmentUrl,
		publishNewsPost,
		updateNewsPost,
		uploadNewsPdfAttachment,
		type NewsAttachmentItem,
		type NewsPostItem,
	} from '#lib/api/news.ts';
	import { formatFileSize, renderSafeMarkdown } from '#lib/markdown.ts';

	let posts = $state<NewsPostItem[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let feedback = $state<string | null>(null);

	// Formular: Neuer Beitrag / Bearbeiten
	let editingId = $state<string | null>(null);
	let title = $state('');
	let category = $state<NewsCategory>('general');
	let pinned = $state(false);
	let bodyMarkdown = $state('');
	let showPreview = $state(false);
	let sendEmail = $state(true);
	let targetAudience = $state<NewsTargetAudience>('all_with_trials');
	let draftAttachments = $state<NewsAttachmentItem[]>([]);
	let uploadingPdf = $state(false);
	let submitting = $state(false);

	async function loadPosts() {
		loading = true;
		error = null;
		try {
			posts = await fetchBoardNews();
		} catch (err) {
			error =
				err instanceof Error
					? err.message
					: 'News-Beiträge konnten nicht geladen werden.';
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		loadPosts();
	});

	function resetForm() {
		editingId = null;
		title = '';
		category = 'general';
		pinned = false;
		bodyMarkdown = '';
		showPreview = false;
		sendEmail = true;
		targetAudience = 'all_with_trials';
		draftAttachments = [];
	}

	function startEdit(post: NewsPostItem) {
		editingId = post.id;
		title = post.title;
		category = post.category;
		pinned = post.pinned;
		bodyMarkdown = post.bodyMarkdown;
		showPreview = false;
		sendEmail = false;
		draftAttachments = [];
		feedback = null;
		error = null;
	}

	async function handleFileSelect(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = input.files;
		if (!files || files.length === 0) return;

		if (draftAttachments.length + files.length > 5) {
			error = 'Maximal 5 PDF-Anhänge pro Beitrag erlaubt.';
			input.value = '';
			return;
		}

		uploadingPdf = true;
		error = null;
		try {
			for (const file of Array.from(files)) {
				const uploaded = await uploadNewsPdfAttachment(file);
				draftAttachments = [...draftAttachments, uploaded];
			}
		} catch (err) {
			error =
				err instanceof Error
					? err.message
					: 'PDF-Upload fehlgeschlagen.';
		} finally {
			uploadingPdf = false;
			input.value = '';
		}
	}

	async function removeDraftAttachment(id: string) {
		error = null;
		try {
			await deleteNewsDraftAttachment(id);
			draftAttachments = draftAttachments.filter((a) => a.id !== id);
		} catch (err) {
			error =
				err instanceof Error ? err.message : 'Anhang konnte nicht entfernt werden.';
		}
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		submitting = true;
		error = null;
		feedback = null;
		try {
			if (editingId) {
				await updateNewsPost(editingId, {
					title: title.trim(),
					bodyMarkdown: bodyMarkdown.trim(),
					category,
					pinned,
				});
				feedback = 'Beitrag wurde aktualisiert.';
			} else {
				const res = await publishNewsPost({
					title: title.trim(),
					bodyMarkdown: bodyMarkdown.trim(),
					category,
					pinned,
					sendEmail,
					targetAudience,
					attachmentIds: draftAttachments.map((a) => a.id),
				});
				feedback = res.emailDispatched
					? `Beitrag veröffentlicht · E-Mail-Versand an ${res.emailRecipientCount} Empfänger angestoßen.`
					: 'Beitrag wurde im Newsfeed veröffentlicht.';
			}
			resetForm();
			await loadPosts();
		} catch (err) {
			error =
				err instanceof Error ? err.message : 'Speichern fehlgeschlagen.';
		} finally {
			submitting = false;
		}
	}

	async function togglePin(post: NewsPostItem) {
		error = null;
		try {
			await updateNewsPost(post.id, { pinned: !post.pinned });
			await loadPosts();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Aktualisierung fehlgeschlagen.';
		}
	}

	async function handleDelete(post: NewsPostItem) {
		if (!confirm(`Beitrag "${post.title}" inklusive PDF-Anhängen wirklich löschen?`)) {
			return;
		}
		error = null;
		feedback = null;
		try {
			await deleteNewsPost(post.id);
			if (editingId === post.id) resetForm();
			feedback = 'Beitrag wurde gelöscht.';
			await loadPosts();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Löschen fehlgeschlagen.';
		}
	}
</script>

<svelte:head>
	<title>Newsfeed verwalten – CHORisma Leipzig</title>
</svelte:head>

<div class="space-y-6">
	<div class="border-l-4 border-[var(--chorisma-purple)] pl-4">
		<h1 class="text-2xl font-bold">Newsfeed & PDF-Anhänge</h1>
		<p class="text-sm text-[var(--color-ink-muted)] mt-1">
			Beiträge für Startseite erstellen, PDFs geschützt anhängen und optional per E-Mail versenden.
		</p>
	</div>

	{#if error}
		<div
			role="alert"
			class="p-3.5 text-sm bg-[var(--color-danger-bg)] text-[var(--color-danger)] border border-[var(--color-danger)]/30"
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

	<form
		onsubmit={handleSubmit}
		class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-5 space-y-4"
	>
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 class="text-lg font-bold">
				{editingId ? 'Beitrag bearbeiten' : 'Neuen Beitrag veröffentlichen'}
			</h2>
			{#if editingId}
				<button
					type="button"
					onclick={resetForm}
					class="min-h-[34px] px-3 text-xs border border-[var(--color-border-strong)] bg-[var(--color-surface)] cursor-pointer"
				>
					Abbrechen
				</button>
			{/if}
		</div>

		<div class="grid gap-4 sm:grid-cols-3">
			<div class="sm:col-span-2">
				<label for="news-title" class="block text-xs font-semibold mb-1">
					Titel *
				</label>
				<input
					id="news-title"
					type="text"
					required
					minlength="3"
					maxlength="200"
					bind:value={title}
					placeholder="z. B. Konzertprogramm & Einsingen am Samstag"
					class="w-full min-h-[42px] px-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
				/>
			</div>
			<div>
				<label for="news-cat" class="block text-xs font-semibold mb-1">
					Kategorie
				</label>
				<select
					id="news-cat"
					bind:value={category}
					class="w-full min-h-[42px] px-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)]"
				>
					{#each Object.entries(NEWS_CATEGORY_LABELS) as [key, label]}
						<option value={key}>{label}</option>
					{/each}
				</select>
			</div>
		</div>

		<div>
			<div class="flex items-center justify-between mb-1">
				<label for="news-body" class="text-xs font-semibold">
					Inhalt (Markdown unterstützt: **fett**, *kursiv*, Listen, ### Überschrift) *
				</label>
				<button
					type="button"
					onclick={() => (showPreview = !showPreview)}
					class="text-xs font-semibold text-[var(--color-primary)] hover:underline cursor-pointer bg-transparent border-0 p-0"
				>
					{showPreview ? 'Zurück zum Editor' : 'Vorschau anzeigen'}
				</button>
			</div>
			{#if showPreview}
				<div class="min-h-[160px] p-4 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-sm">
					{#if bodyMarkdown.trim()}
						{@html renderSafeMarkdown(bodyMarkdown)}
					{:else}
						<p class="text-[var(--color-ink-muted)] italic">Noch kein Inhalt eingegeben.</p>
					{/if}
				</div>
			{:else}
				<textarea
					id="news-body"
					required
					rows="7"
					bind:value={bodyMarkdown}
					placeholder="Liebe Chormitglieder, ..."
					class="w-full p-3 text-sm bg-[var(--color-surface)] border border-[var(--color-border-strong)] font-sans"
				></textarea>
			{/if}
		</div>

		<label class="flex items-center gap-2.5 text-sm cursor-pointer">
			<input
				type="checkbox"
				bind:checked={pinned}
				class="w-4 h-4 accent-[var(--chorisma-purple)]"
			/>
			<span>Oben im Newsfeed anpinnen</span>
		</label>

		{#if !editingId}
			<!-- PDF-Anhänge (R2 EU) -->
			<div class="p-4 bg-[var(--color-surface)] border border-[var(--color-border)] space-y-3">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div>
						<p class="text-xs font-bold uppercase tracking-wider text-[var(--color-ink-muted)]">
							PDF-Anhänge (max. 5 Dateien · je max. 10 MB)
						</p>
						<p class="text-xs text-[var(--color-ink-muted)]">
							Werden im EU-Speicher (Cloudflare R2) abgelegt und nur an eingeloggte Mitglieder ausgeliefert.
						</p>
					</div>
					<label
						class="min-h-[38px] px-3.5 inline-flex items-center text-xs font-semibold bg-white border border-[var(--color-border-strong)] hover:bg-[var(--color-surface-hover)] cursor-pointer {uploadingPdf ? 'opacity-50 pointer-events-none' : ''}"
					>
						<span>{uploadingPdf ? 'Lade hoch …' : '+ PDF hinzufügen'}</span>
						<input
							type="file"
							accept="application/pdf,.pdf"
							multiple
							disabled={uploadingPdf || draftAttachments.length >= 5}
							onchange={handleFileSelect}
							class="sr-only"
						/>
					</label>
				</div>

				{#if draftAttachments.length > 0}
					<ul class="space-y-1.5 text-xs">
						{#each draftAttachments as att (att.id)}
							<li class="flex items-center justify-between gap-2 bg-white px-3 py-2 border border-[var(--color-border)]">
								<span>
									<strong>{att.fileName}</strong>
									<span class="text-[var(--color-ink-muted)] ml-1">
										({formatFileSize(att.sizeBytes)})
									</span>
								</span>
								<button
									type="button"
									aria-label="PDF-Anhang {att.fileName} entfernen"
									onclick={() => removeDraftAttachment(att.id)}
									class="text-[var(--color-danger)] font-semibold hover:underline cursor-pointer bg-transparent border-0"
								>
									Entfernen
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</div>

			<!-- Optionaler E-Mail-Versand -->
			<div class="p-4 bg-[var(--color-info-bg)] border border-[var(--color-info)]/20 space-y-3">
				<label class="flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
					<input
						type="checkbox"
						bind:checked={sendEmail}
						class="w-4 h-4 accent-[var(--color-primary)]"
					/>
					<span>Zusätzlich per E-Mail an Zielgruppe versenden</span>
				</label>

				{#if sendEmail}
					<div class="space-y-2 text-xs">
						<div>
							<label for="news-audience" class="block font-semibold mb-1">
								Zielgruppe
							</label>
							<select
								id="news-audience"
								bind:value={targetAudience}
								class="min-h-[38px] px-2.5 bg-white border border-[var(--color-border-strong)]"
							>
								{#each Object.entries(NEWS_AUDIENCE_LABELS) as [key, label]}
									<option value={key}>{label}</option>
								{/each}
							</select>
						</div>
						<p class="text-[var(--color-ink-muted)]">
							Datenschutzfreundlicher <strong>Einzelversand</strong> (kein BCC).
							Antworten gehen an <code>news@chorisma-leipzig.app</code> (automatische Weiterleitung an den Vorstand);
							der Link <em>„Noten &amp; Learning-Files“</em> wird automatisch als Signatur angehängt.
						</p>
					</div>
				{/if}
			</div>
		{/if}

		<button
			type="submit"
			disabled={submitting || uploadingPdf}
			class="min-h-[44px] px-5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
		>
			{#if submitting}
				Speichere …
			{:else if editingId}
				Änderungen speichern
			{:else}
				Beitrag veröffentlichen
			{/if}
		</button>
	</form>

	<!-- Liste bestehender Beiträge -->
	<section class="space-y-3">
		<h2 class="text-lg font-bold">Veröffentlichte Beiträge ({posts.length})</h2>
		{#if loading}
			<p class="text-sm text-[var(--color-ink-muted)]">Lade Beiträge …</p>
		{:else if posts.length === 0}
			<p class="text-sm text-[var(--color-ink-muted)]">Noch keine Beiträge vorhanden.</p>
		{:else}
			<div class="space-y-3">
				{#each posts as post (post.id)}
					<div class="border border-[var(--color-border)] bg-[var(--color-canvas)] p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
						<div class="space-y-1.5 min-w-0">
							<div class="flex flex-wrap items-center gap-2 text-xs">
								<span class="px-2 py-0.5 bg-[var(--color-surface)] border border-[var(--color-border)] font-semibold">
									{NEWS_CATEGORY_LABELS[post.category]}
								</span>
								{#if post.pinned}
									<span class="px-2 py-0.5 bg-[var(--color-warning-bg)] text-[var(--color-warning)] font-semibold">
										Angepinnt
									</span>
								{/if}
								{#if post.emailSentAt}
									<span class="px-2 py-0.5 bg-[var(--color-success-bg)] text-[var(--color-success)] font-semibold">
										E-Mail versendet ({post.emailRecipientCount ?? 0})
									</span>
								{/if}
								<span class="text-[var(--color-ink-muted)]">
									{new Date(post.publishedAt).toLocaleDateString('de-DE')} · {post.authorName}
								</span>
								<span class="px-2 py-0.5 bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-ink)]">
									{post.commentCount} {post.commentCount === 1 ? 'Kommentar' : 'Kommentare'}
								</span>
							</div>
							<h3 class="font-bold text-base">
								<a href="/news/{post.id}" class="text-[var(--color-ink)] hover:underline">
									{post.title}
								</a>
							</h3>
							{#if post.attachments.length > 0}
								<div class="flex flex-wrap gap-2 pt-1">
									{#each post.attachments as att (att.id)}
										<a
											href={getNewsAttachmentUrl(att.id)}
											target="_blank"
											rel="noopener noreferrer"
											class="text-xs text-[var(--color-primary)] underline"
										>
											PDF: {att.fileName} ({formatFileSize(att.sizeBytes)})
										</a>
									{/each}
								</div>
							{/if}
						</div>

						<div class="flex flex-wrap items-center gap-2 shrink-0 text-xs">
							<button
								type="button"
								aria-label="Beitrag „{post.title}“ {post.pinned ? 'vom Anpinnen lösen' : 'oben anpinnen'}"
								onclick={() => togglePin(post)}
								class="min-h-[34px] px-2.5 border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
							>
								{post.pinned ? 'Lösen' : 'Anpinnen'}
							</button>
							<button
								type="button"
								aria-label="Beitrag „{post.title}“ bearbeiten"
								onclick={() => startEdit(post)}
								class="min-h-[34px] px-2.5 border border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-hover)] cursor-pointer"
							>
								Bearbeiten
							</button>
							<button
								type="button"
								aria-label="Beitrag „{post.title}“ löschen"
								onclick={() => handleDelete(post)}
								class="min-h-[34px] px-2.5 border border-[var(--color-danger)]/40 text-[var(--color-danger)] bg-[var(--color-danger-bg)] hover:opacity-85 cursor-pointer"
							>
								Löschen
							</button>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</section>
</div>
