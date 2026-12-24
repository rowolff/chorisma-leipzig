/**
 * Escape-first Markdown-Renderer für Chor-Newsfeed-Beiträge.
 * Alle HTML-Sonderzeichen werden vorab vollständig maskiert, sodass
 * keinerlei Raw-HTML oder XSS-Payloads gerendert werden können.
 */

function escapeHtml(raw: string): string {
	return raw
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function isSafeUrl(url: string): boolean {
	const trimmed = url.trim().toLowerCase();
	return (
		trimmed.startsWith('https://') ||
		trimmed.startsWith('http://') ||
		trimmed.startsWith('mailto:')
	);
}

function renderInline(escaped: string): string {
	// Inline-Code zuerst schützen
	const codeTokens: string[] = [];
	let out = escaped.replace(/`([^`]+)`/g, (_match, code: string) => {
		const idx = codeTokens.length;
		codeTokens.push(
			`<code class="px-1 py-0.5 bg-[var(--color-surface)] border border-[var(--color-border)] font-mono text-[0.85em]">${code}</code>`,
		);
		return `\u0000CODE${idx}\u0000`;
	});

	// Links [Text](https://...)
	out = out.replace(
		/\[([^\]]+)\]\(([^)\s]+)\)/g,
		(_match, label: string, rawUrl: string) => {
			const unescapedUrl = rawUrl.replace(/&amp;/g, '&');
			if (!isSafeUrl(unescapedUrl)) {
				return label;
			}
			return `<a href="${rawUrl}" target="_blank" rel="noopener noreferrer" class="text-[var(--color-primary)] underline font-medium">${label}</a>`;
		},
	);

	// Fett & Kursiv
	out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
	out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');

	// Inline-Code zurücksetzen
	out = out.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx: string) => {
		return codeTokens[Number(idx)] ?? '';
	});

	return out;
}

export function renderSafeMarkdown(markdown: string): string {
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
	const html: string[] = [];
	let i = 0;

	while (i < lines.length) {
		const line = lines[i]!;
		const trimmed = line.trim();

		if (!trimmed) {
			i += 1;
			continue;
		}

		// Horizontale Trennlinie
		if (/^---+$/.test(trimmed)) {
			html.push('<hr class="my-3 border-[var(--color-border)]" />');
			i += 1;
			continue;
		}

		// Überschriften (#, ##, ###)
		const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
		if (headingMatch) {
			const level = headingMatch[1]!.length;
			const tag = level === 1 ? 'h3' : level === 2 ? 'h3' : 'h4';
			const cls =
				level <= 2
					? 'text-base font-bold mt-3 mb-1.5 text-[var(--color-ink)]'
					: 'text-sm font-bold mt-2.5 mb-1 text-[var(--color-ink)]';
			html.push(
				`<${tag} class="${cls}">${renderInline(escapeHtml(headingMatch[2]!))}</${tag}>`,
			);
			i += 1;
			continue;
		}

		// Blockquote (> ...)
		if (trimmed.startsWith('>')) {
			const quoteLines: string[] = [];
			while (i < lines.length && lines[i]!.trim().startsWith('>')) {
				quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ''));
				i += 1;
			}
			const content = quoteLines
				.map((l) => renderInline(escapeHtml(l)))
				.join('<br />');
			html.push(
				`<blockquote class="border-l-3 border-[var(--chorisma-sky)] pl-3 py-1 my-2 bg-[var(--color-surface)] text-[var(--color-ink-muted)]">${content}</blockquote>`,
			);
			continue;
		}

		// Aufzählung (- oder *)
		if (/^[-*]\s+/.test(trimmed)) {
			const items: string[] = [];
			while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
				const itemText = lines[i]!.trim().replace(/^[-*]\s+/, '');
				items.push(`<li>${renderInline(escapeHtml(itemText))}</li>`);
				i += 1;
			}
			html.push(
				`<ul class="list-disc pl-5 my-2 space-y-1">${items.join('')}</ul>`,
			);
			continue;
		}

		// Nummerierte Liste (1. ...)
		if (/^\d+\.\s+/.test(trimmed)) {
			const items: string[] = [];
			while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
				const itemText = lines[i]!.trim().replace(/^\d+\.\s+/, '');
				items.push(`<li>${renderInline(escapeHtml(itemText))}</li>`);
				i += 1;
			}
			html.push(
				`<ol class="list-decimal pl-5 my-2 space-y-1">${items.join('')}</ol>`,
			);
			continue;
		}

		// Absatz
		const paraLines: string[] = [];
		while (
			i < lines.length &&
			lines[i]!.trim() !== '' &&
			!/^(#{1,3}\s|>\s?|[-*]\s+|\d+\.\s+|---+$)/.test(lines[i]!.trim())
		) {
			paraLines.push(lines[i]!.trim());
			i += 1;
		}
		const content = paraLines
			.map((l) => renderInline(escapeHtml(l)))
			.join('<br />');
		html.push(`<p class="my-2 leading-relaxed">${content}</p>`);
	}

	return html.join('\n');
}

export function formatFileSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
