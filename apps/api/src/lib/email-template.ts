import { CHOIR_RESOURCES } from '@chorisma/shared';

const FONT_STACK =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function escapeHtml(raw: string): string {
    return raw
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function sanitizeEmailHref(rawUrl: string): string | null {
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    try {
        const parsed = new URL(trimmed);
        if (
            parsed.protocol === 'https:' ||
            parsed.protocol === 'http:' ||
            parsed.protocol === 'mailto:'
        ) {
            return parsed.href;
        }
        return null;
    } catch {
        return null;
    }
}

const HTML_ENTITY_DECODE_MAP: Record<string, string> = {
    '&amp;': '&',
    '&quot;': '"',
    '&#39;': "'",
    '&lt;': '<',
    '&gt;': '>',
};

function unescapeHtmlEntitiesForUrl(escapedUrl: string): string {
    return escapedUrl.replace(
        /&(amp|quot|#39|lt|gt);/g,
        (entity) => HTML_ENTITY_DECODE_MAP[entity] ?? entity,
    );
}

function renderLinkTag(href: string, labelHtml: string): string {
    return `<a href="${escapeHtml(href)}" style="color: #336799; text-decoration: underline; word-break: break-word;">${labelHtml}</a>`;
}

function applyEmphasis(text: string): string {
    return text
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>');
}

function countChar(str: string, ch: string): number {
    let count = 0;
    for (let i = 0; i < str.length; i += 1) {
        if (str[i] === ch) count += 1;
    }
    return count;
}

/**
 * Konvertiert eine bereits HTML-escapte Markdown-Zeile sicher in E-Mail-HTML:
 * Inline-Code, Markdown-Links, Fett/Kursiv sowie Auto-Verlinkung von URLs & E-Mails.
 */
function renderInlineEmailMarkdown(rawLine: string): string {
    const placeholders: string[] = [];
    const stash = (html: string): string => {
        const idx = placeholders.push(html) - 1;
        return `\u0000PH${idx}\u0000`;
    };
    const restorePlaceholders = (input: string): string =>
        input.replace(
            /\u0000PH(\d+)\u0000/g,
            (_match, idx: string) => placeholders[Number(idx)] ?? '',
        );

    let text = escapeHtml(rawLine);

    // 1. Inline-Code zuerst ausklammern (schützt Sonderzeichen & URLs im Code-Span)
    text = text.replace(/`([^`]+)`/g, (_match, code: string) =>
        stash(
            `<code style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; background-color: #eef1f2; color: #1e2529; padding: 1px 5px; border-radius: 3px;">${code}</code>`,
        ),
    );

    // 2. Explizite Markdown-Links [Text](https://...) inkl. balancierter Klammern in der URL
    text = text.replace(
        /\[([^\]]+)\]\(((?:[^()\s\u0000]|\([^()\s\u0000]*\))+)\)/g,
        (_match, label: string, escapedUrl: string) => {
            const safeHref = sanitizeEmailHref(
                unescapeHtmlEntitiesForUrl(escapedUrl),
            );
            if (!safeHref) return label;
            const formattedLabel = restorePlaceholders(applyEmphasis(label));
            return stash(renderLinkTag(safeHref, formattedLabel));
        },
    );

    // 3. Rohe URLs (https://... / http://...) automatisch klickbar machen
    text = text.replace(
        /\bhttps?:\/\/[^\s<>"'\u0000]+/g,
        (rawMatch: string) => {
            // Nachgestellte HTML-Entities, Emphasis-Marker (*), unbalancierte Klammern & Satzzeichen abtrennen
            let urlPart = rawMatch;
            let trailing = '';
            while (true) {
                const entityMatch = /(&quot;|&#39;|&lt;|&gt;)$/.exec(urlPart);
                if (entityMatch) {
                    trailing = entityMatch[1]! + trailing;
                    urlPart = urlPart.slice(0, -entityMatch[1]!.length);
                    continue;
                }
                if (
                    urlPart.endsWith(')') &&
                    countChar(urlPart, ')') > countChar(urlPart, '(')
                ) {
                    trailing = ')' + trailing;
                    urlPart = urlPart.slice(0, -1);
                    continue;
                }
                if (
                    urlPart.endsWith(']') &&
                    countChar(urlPart, ']') > countChar(urlPart, '[')
                ) {
                    trailing = ']' + trailing;
                    urlPart = urlPart.slice(0, -1);
                    continue;
                }
                if (
                    /[.,:!?*“”„«»’]$/.test(urlPart) ||
                    (urlPart.endsWith(';') && !urlPart.endsWith('&amp;'))
                ) {
                    trailing = urlPart.slice(-1) + trailing;
                    urlPart = urlPart.slice(0, -1);
                    continue;
                }
                break;
            }
            const safeHref = sanitizeEmailHref(
                unescapeHtmlEntitiesForUrl(urlPart),
            );
            if (!safeHref) return rawMatch;
            return stash(renderLinkTag(safeHref, urlPart)) + trailing;
        },
    );

    // 4. E-Mail-Adressen automatisch als mailto: verlinken
    text = text.replace(
        /\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g,
        (email: string) => stash(renderLinkTag(`mailto:${email}`, email)),
    );

    // 5. Fett (**...**) & Kursiv (*...*)
    text = applyEmphasis(text);

    // 6. Platzhalter wieder einsetzen
    return restorePlaceholders(text);
}

/**
 * Escape-first Markdown-zu-HTML-Konverter für E-Mail-Clients (ohne externe CSS-Klassen).
 * Unterstützt Überschriften, Aufzählungen, nummerierte Listen, Zitate, Trennlinien und Inline-Formatierung.
 */
export function renderMarkdownForEmailHtml(markdown: string): string {
    const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
    const blocks: string[] = [];
    let paragraphLines: string[] = [];
    let unorderedItems: string[] = [];
    let orderedItems: string[] = [];
    let quoteLines: string[] = [];

    const flushParagraph = () => {
        if (paragraphLines.length === 0) return;
        const inner = paragraphLines
            .map((line) => renderInlineEmailMarkdown(line))
            .join('<br />');
        blocks.push(
            `<p style="margin: 0 0 14px 0; font-family: ${FONT_STACK}; font-size: 15px; line-height: 1.6; color: #1e2529;">${inner}</p>`,
        );
        paragraphLines = [];
    };

    const flushUnorderedList = () => {
        if (unorderedItems.length === 0) return;
        const itemsHtml = unorderedItems
            .map(
                (item) =>
                    `<li style="margin: 0 0 6px 0; font-family: ${FONT_STACK}; font-size: 15px; line-height: 1.6; color: #1e2529;">${renderInlineEmailMarkdown(item)}</li>`,
            )
            .join('');
        blocks.push(
            `<ul style="margin: 0 0 16px 0; padding-left: 22px;">${itemsHtml}</ul>`,
        );
        unorderedItems = [];
    };

    const flushOrderedList = () => {
        if (orderedItems.length === 0) return;
        const itemsHtml = orderedItems
            .map(
                (item) =>
                    `<li style="margin: 0 0 6px 0; font-family: ${FONT_STACK}; font-size: 15px; line-height: 1.6; color: #1e2529;">${renderInlineEmailMarkdown(item)}</li>`,
            )
            .join('');
        blocks.push(
            `<ol style="margin: 0 0 16px 0; padding-left: 22px;">${itemsHtml}</ol>`,
        );
        orderedItems = [];
    };

    const flushQuote = () => {
        if (quoteLines.length === 0) return;
        const inner = quoteLines
            .map((line) => renderInlineEmailMarkdown(line))
            .join('<br />');
        blocks.push(
            `<blockquote style="margin: 0 0 16px 0; padding: 10px 14px; background-color: #f7f8f8; border-left: 4px solid #3398cc; font-family: ${FONT_STACK}; font-size: 15px; line-height: 1.6; color: #4c5769;">${inner}</blockquote>`,
        );
        quoteLines = [];
    };

    const flushAll = () => {
        flushParagraph();
        flushUnorderedList();
        flushOrderedList();
        flushQuote();
    };

    for (const rawLine of lines) {
        const trimmed = rawLine.trim();

        if (!trimmed) {
            flushAll();
            continue;
        }

        if (/^---+$/.test(trimmed)) {
            flushAll();
            blocks.push(
                '<hr style="margin: 18px 0; border: 0; border-top: 1px solid #dce2e3;" />',
            );
            continue;
        }

        const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
        if (headingMatch) {
            flushAll();
            const level = headingMatch[1]!.length;
            const tag = level <= 2 ? 'h2' : 'h3';
            const fontSize = level === 1 ? '20px' : level === 2 ? '18px' : '16px';
            blocks.push(
                `<${tag} style="margin: 18px 0 8px 0; font-family: ${FONT_STACK}; font-size: ${fontSize}; line-height: 1.3; font-weight: 700; color: #1e2529;">${renderInlineEmailMarkdown(headingMatch[2]!)}</${tag}>`,
            );
            continue;
        }

        if (trimmed.startsWith('>')) {
            flushParagraph();
            flushUnorderedList();
            flushOrderedList();
            quoteLines.push(trimmed.replace(/^>\s?/, ''));
            continue;
        }

        const unorderedMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
        if (unorderedMatch) {
            flushParagraph();
            flushOrderedList();
            flushQuote();
            unorderedItems.push(unorderedMatch[1]!);
            continue;
        }

        const orderedMatch = /^\d+\.\s+(.+)$/.exec(trimmed);
        if (orderedMatch) {
            flushParagraph();
            flushUnorderedList();
            flushQuote();
            orderedItems.push(orderedMatch[1]!);
            continue;
        }

        flushUnorderedList();
        flushOrderedList();
        flushQuote();
        paragraphLines.push(trimmed);
    }

    flushAll();

    return blocks.join('\n');
}

export interface EmailAttachmentLink {
    fileName: string;
    url: string;
}

export interface ChorismaEmailTemplateOptions {
    preheader?: string;
    eyebrow?: string;
    headline: string;
    greeting: string;
    bodyMarkdown: string;
    attachments?: EmailAttachmentLink[];
    cta?: {
        label: string;
        url: string;
    };
    closingLines?: string[];
    includeChoirResourcesFooter?: boolean;
    appUrl?: string;
}

/**
 * Erzeugt ein sauberes, barrierefreies, bild- und trackingfreies CHORisma-HTML-E-Mail-Layout
 * (Multipart-Ergänzung zu textContent; funktioniert zuverlässig in Proton, Apple Mail, Gmail & Outlook).
 */
export function renderChorismaEmailHtml(
    options: ChorismaEmailTemplateOptions,
): string {
    const eyebrow = options.eyebrow ?? 'CHORisma Leipzig e.V.';
    const preheader = options.preheader ? escapeHtml(options.preheader) : '';
    const safeHeadline = escapeHtml(options.headline);
    const safeGreeting = escapeHtml(options.greeting);
    const bodyHtml = renderMarkdownForEmailHtml(options.bodyMarkdown);

    const safeCtaUrl = options.cta ? sanitizeEmailHref(options.cta.url) : null;
    const ctaHtml =
        options.cta && safeCtaUrl
            ? `
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin: 22px 0 10px 0;">
              <tr>
                <td bgcolor="#336799" style="background-color: #336799; border-radius: 3px;">
                  <a href="${escapeHtml(safeCtaUrl)}" style="display: inline-block; padding: 12px 20px; font-family: ${FONT_STACK}; font-size: 15px; font-weight: 600; color: #ffffff; text-decoration: none;">
                    ${escapeHtml(options.cta.label)}
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin: 0 0 18px 0; font-family: ${FONT_STACK}; font-size: 12px; line-height: 1.5; color: #4c5769; word-break: break-all;">
              Direktlink zum Kopieren: <span style="color: #1e2529;">${escapeHtml(safeCtaUrl)}</span>
            </p>`
            : '';

    const validAttachments = (options.attachments ?? [])
        .map((att) => ({
            fileName: att.fileName,
            href: sanitizeEmailHref(att.url),
        }))
        .filter((att): att is { fileName: string; href: string } => att.href !== null);

    const attachmentsHtml =
        validAttachments.length > 0
            ? `
            <div style="margin: 18px 0; padding: 14px 16px; background-color: #f7f8f8; border: 1px solid #dce2e3; border-left: 4px solid #336799;">
              <p style="margin: 0 0 8px 0; font-family: ${FONT_STACK}; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #336799;">
                PDF-Anhänge (nach Login in der App abrufbar)
              </p>
              <ul style="margin: 0; padding-left: 18px;">
                ${validAttachments
                    .map(
                        (att) =>
                            `<li style="margin: 0 0 4px 0; font-family: ${FONT_STACK}; font-size: 14px; line-height: 1.5; color: #1e2529;">${renderLinkTag(att.href, escapeHtml(att.fileName))}</li>`,
                    )
                    .join('')}
              </ul>
            </div>`
            : '';

    const closingHtml =
        options.closingLines && options.closingLines.length > 0
            ? `<p style="margin: 18px 0 0 0; font-family: ${FONT_STACK}; font-size: 15px; line-height: 1.6; color: #1e2529;">${options.closingLines
                  .map((line) => escapeHtml(line))
                  .join('<br />')}</p>`
            : '';

    const resourcesUrl = sanitizeEmailHref(
        CHOIR_RESOURCES.sheetMusicAndLearningFiles.url,
    );
    const resourcesHtml =
        options.includeChoirResourcesFooter && resourcesUrl
            ? `
            <div style="margin-top: 22px; padding-top: 16px; border-top: 1px solid #dce2e3;">
              <p style="margin: 0; font-family: ${FONT_STACK}; font-size: 14px; line-height: 1.5; color: #4c5769;">
                <strong style="color: #1e2529;">${escapeHtml(CHOIR_RESOURCES.sheetMusicAndLearningFiles.label)}:</strong>
                ${renderLinkTag(resourcesUrl, 'Zu den Noten &amp; Learning-Files öffnen →')}
              </p>
            </div>`
            : '';

    // Domain im Footer bewusst als Klartext (ohne <a>), damit Provider-Link-Rewriting keinen URL-Domain-Mismatch erzeugt
    const safeAppUrl = options.appUrl ? sanitizeEmailHref(options.appUrl) : null;
    const footerHost = safeAppUrl
        ? ` · ${escapeHtml(safeAppUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''))}`
        : '';

    return `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeHeadline}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f7f8f8; font-family: ${FONT_STACK}; color: #1e2529; -webkit-font-smoothing: antialiased;">
  ${
      preheader
          ? `<div style="display: none; max-height: 0; overflow: hidden; opacity: 0; font-size: 1px; line-height: 1px; color: #f7f8f8;">${preheader}</div>`
          : ''
  }
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f7f8f8; padding: 20px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; background-color: #ffffff; border: 1px solid #dce2e3;">
          <!-- CHORisma 6-Farben-Leiste -->
          <tr>
            <td style="padding: 0; font-size: 0; line-height: 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="16.66%" height="5" bgcolor="#ffcc00" style="background-color: #ffcc00; height: 5px; font-size: 0; line-height: 0;">&nbsp;</td>
                  <td width="16.66%" height="5" bgcolor="#ff9900" style="background-color: #ff9900; height: 5px; font-size: 0; line-height: 0;">&nbsp;</td>
                  <td width="16.66%" height="5" bgcolor="#ff6600" style="background-color: #ff6600; height: 5px; font-size: 0; line-height: 0;">&nbsp;</td>
                  <td width="16.66%" height="5" bgcolor="#9966ff" style="background-color: #9966ff; height: 5px; font-size: 0; line-height: 0;">&nbsp;</td>
                  <td width="16.66%" height="5" bgcolor="#336799" style="background-color: #336799; height: 5px; font-size: 0; line-height: 0;">&nbsp;</td>
                  <td width="16.70%" height="5" bgcolor="#3398cc" style="background-color: #3398cc; height: 5px; font-size: 0; line-height: 0;">&nbsp;</td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Kopfbereich -->
          <tr>
            <td style="padding: 24px 28px 16px 28px; border-bottom: 1px solid #eef1f2;">
              <p style="margin: 0 0 6px 0; font-family: ${FONT_STACK}; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #336799;">
                ${escapeHtml(eyebrow)}
              </p>
              <h1 style="margin: 0; font-family: ${FONT_STACK}; font-size: 22px; line-height: 1.3; font-weight: 700; color: #1e2529;">
                ${safeHeadline}
              </h1>
            </td>
          </tr>
          <!-- Inhalt -->
          <tr>
            <td style="padding: 22px 28px 26px 28px;">
              <p style="margin: 0 0 14px 0; font-family: ${FONT_STACK}; font-size: 15px; line-height: 1.6; color: #1e2529;">
                ${safeGreeting}
              </p>
              ${bodyHtml}
              ${attachmentsHtml}
              ${ctaHtml}
              ${closingHtml}
              ${resourcesHtml}
            </td>
          </tr>
          <!-- Vereins-Footer -->
          <tr>
            <td style="padding: 14px 28px; background-color: #f7f8f8; border-top: 1px solid #dce2e3;">
              <p style="margin: 0; font-family: ${FONT_STACK}; font-size: 12px; line-height: 1.5; color: #4c5769;">
                CHORisma Leipzig e.V. · Interne Mitglieder-App${footerHost}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
