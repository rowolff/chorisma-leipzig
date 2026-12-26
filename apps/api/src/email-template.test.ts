import { describe, expect, it } from 'vitest';
import {
    escapeHtml,
    renderChorismaEmailHtml,
    renderMarkdownForEmailHtml,
    sanitizeEmailHref,
} from './lib/email-template.js';

describe('email-template (XSS-sicheres CHORisma HTML-E-Mail-Layout)', () => {
    it('blockiert gefährliche URL-Protokolle und erlaubt nur https, http und mailto', () => {
        expect(sanitizeEmailHref('https://chorisma-leipzig.app/news/123')).toBe(
            'https://chorisma-leipzig.app/news/123',
        );
        expect(sanitizeEmailHref('http://localhost:5173/invite?token=abc')).toBe(
            'http://localhost:5173/invite?token=abc',
        );
        expect(sanitizeEmailHref('mailto:news@chorisma-leipzig.app')).toBe(
            'mailto:news@chorisma-leipzig.app',
        );
        expect(sanitizeEmailHref('javascript:alert(1)')).toBeNull();
        expect(sanitizeEmailHref('data:text/html,<script>alert(1)</script>')).toBeNull();
        expect(sanitizeEmailHref('vbscript:msgbox(1)')).toBeNull();
        expect(sanitizeEmailHref('   ')).toBeNull();
    });

    it('escapet rohes HTML und verhindert XSS über Markdown-Links & Attribute', () => {
        const html = renderMarkdownForEmailHtml(
            [
                '<script>alert("xss")</script>',
                '<img src=x onerror=alert(1)>',
                '[Böse](javascript:alert(1))',
                '[Gut](https://chorisma-leipzig.app/?a=1&b=2)',
            ].join('\n\n'),
        );

        expect(html).not.toContain('<script>');
        expect(html).not.toContain('<img ');
        expect(html).not.toContain('javascript:alert');
        expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
        expect(html).toContain('Böse');
        expect(html).toContain(
            '<a href="https://chorisma-leipzig.app/?a=1&amp;b=2"',
        );
    });

    it('rendert Überschriften, Listen, Fett/Kursiv, Inline-Code, URLs und E-Mail-Adressen sauber', () => {
        const html = renderMarkdownForEmailHtml(
            [
                '## Was ist neu?',
                '- **Alles an einem Ort:** Wichtige *Ankündigungen* oben angepinnt.',
                '- Code bleibt unverlinkt: `https://example.test/code`',
                '',
                'Siehe https://chorisma-leipzig.app/news/123?a=1&b=2. Oder „"https://chorisma-leipzig.app/test."“',
                'Antworten an (chorisma2000@gmail.com).',
            ].join('\n'),
        );

        expect(html).toContain('<h2 ');
        expect(html).toContain('Was ist neu?</h2>');
        expect(html).toContain('<ul ');
        expect(html).toContain('<strong>Alles an einem Ort:</strong>');
        expect(html).toContain('<em>Ankündigungen</em>');
        expect(html).toContain(
            '<code style="font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.9em; background-color: #eef1f2; color: #1e2529; padding: 1px 5px; border-radius: 3px;">https://example.test/code</code>',
        );
        expect(html).toContain(
            '<a href="https://chorisma-leipzig.app/news/123?a=1&amp;b=2"',
        );
        expect(html).toContain(
            '<a href="https://chorisma-leipzig.app/test"',
        );
        expect(html).toContain('.&quot;“');
        expect(html).toContain(
            '(<a href="mailto:chorisma2000@gmail.com"',
        );
        expect(html).toContain('</a>).');
    });

    it('behandelt Link-Labels mit Fett/Code, balancierte Klammern, Emphasis-URLs, Entities und <ol>/<blockquote>/<hr>', () => {
        const html = renderMarkdownForEmailHtml(
            [
                '[**Fett** mit `Code`](https://example.test/?q=&quot;)',
                '[Programm](https://example.test/wiki/Programm_(2026))',
                'Direkt danach: https://example.test/path`inline`',
                'Hervorgehoben: **https://example.test/program**',
                'Balancierte Klammern: (https://example.test/wiki/Programm_(2026)).',
                '',
                '> Wichtiger Hinweis für die Probe',
                '',
                '1. Erster Punkt',
                '1. Zweiter Punkt',
                '',
                '---',
            ].join('\n'),
        );

        // Keine doppelte Entity-Decodierung (&quot; bleibt wörtlich in Query)
        expect(html).toContain('href="https://example.test/?q=&amp;quot;"');
        // Link-Label behält Fett-Formatierung und aufgelösten Code-Span (kein PH0!)
        expect(html).toContain('<strong>Fett</strong> mit <code ');
        expect(html).not.toContain('PH0');
        // Inline-Code direkt hinter URL fließt nicht in die URL
        expect(html).toContain('href="https://example.test/path"');
        expect(html).toContain('>inline</code>');
        // Fett um nackte URL trennt ** sauber ab
        expect(html).toContain(
            '<strong><a href="https://example.test/program"',
        );
        expect(html).not.toContain('/program**');
        // Balancierte Klammern in explizitem Markdown-Link & in nackter URL
        expect(html).toContain(
            '<a href="https://example.test/wiki/Programm_(2026)" style="color: #336799; text-decoration: underline; word-break: break-word;">Programm</a>',
        );
        expect(html).toContain(
            '(<a href="https://example.test/wiki/Programm_(2026)"',
        );
        expect(html).toContain('Programm_(2026)</a>).');
        // Blockquote, geordnete Liste & Trennlinie
        expect(html).toContain('<blockquote ');
        expect(html).toContain('Wichtiger Hinweis für die Probe</blockquote>');
        expect(html).toContain('<ol ');
        expect(html).toContain('Erster Punkt</li>');
        expect(html).toContain('Zweiter Punkt</li>');
        expect(html).toContain('<hr ');
    });

    it('baut ein vollständiges CHORisma-HTML-Dokument mit 6-Farben-Leiste, CTA, PDFs und Signatur', () => {
        const html = renderChorismaEmailHtml({
            eyebrow: 'CHORisma Leipzig e.V. · Konzert',
            headline: 'Sommerkonzert <2026>',
            greeting: 'Hallo Robert,',
            bodyMarkdown: 'Bitte das **PDF** herunterladen.',
            attachments: [
                {
                    fileName: 'Programm & Ablauf.pdf',
                    url: 'https://chorisma-leipzig.app/api/news/attachments/att-1',
                },
                {
                    fileName: 'Ungültig.pdf',
                    url: 'javascript:alert(1)',
                },
            ],
            cta: {
                label: 'Im Newsfeed lesen & kommentieren',
                url: 'https://chorisma-leipzig.app/news/post-1',
            },
            closingLines: ['Herzliche Grüße', 'Robert Wolff · CHORisma Leipzig e.V.'],
            includeChoirResourcesFooter: true,
            appUrl: 'https://chorisma-leipzig.app',
        });

        expect(html).toContain('<!doctype html>');
        expect(html).toContain('<html lang="de">');
        // 6-Farben-Leiste
        expect(html).toContain('#ffcc00');
        expect(html).toContain('#ff9900');
        expect(html).toContain('#ff6600');
        expect(html).toContain('#9966ff');
        expect(html).toContain('#336799');
        expect(html).toContain('#3398cc');
        // Escaped Headline
        expect(html).toContain('Sommerkonzert &lt;2026&gt;');
        // PDF-Anhang (sicherer Link enthalten, javascript:-Link ignoriert)
        expect(html).toContain('Programm &amp; Ablauf.pdf');
        expect(html).toContain(
            'href="https://chorisma-leipzig.app/api/news/attachments/att-1"',
        );
        expect(html).not.toContain('Ungültig.pdf');
        // CTA-Button verlinkt direkt; Direktlink & Footer-Domain bewusst als Klartext (vermeidet Phishing-Mismatch bei Provider-Link-Rewriting)
        expect(html).toContain('Im Newsfeed lesen &amp; kommentieren');
        expect(html).toContain('href="https://chorisma-leipzig.app/news/post-1"');
        expect(html).toContain(
            'Direktlink zum Kopieren: <span style="color: #1e2529;">https://chorisma-leipzig.app/news/post-1</span>',
        );
        expect(html).toContain('Interne Mitglieder-App · chorisma-leipzig.app');
        expect(html).not.toContain('>https://chorisma-leipzig.app/news/post-1</a>');
        expect(html).not.toContain('>chorisma-leipzig.app</a>');
        // Signatur mit klickbarem Noten-Link
        expect(html).toContain('Noten &amp; Learning-Files');
        expect(html).toContain(
            'href="https://e.pcloud.link/publink/show?code=kZLXDtZdpejKLiCMAbvTb833Hwzcpmmmy3y"',
        );
        // Keine externen Bilder / Tracking-Pixel und kein versteckter Text (vermeidet SpamAssassin FONT_INVIS_MSGID)
        expect(html).not.toContain('<img');
        expect(html).not.toContain('display: none');
        expect(html).not.toContain('opacity: 0');
        expect(html).not.toContain('font-size: 1px');
        expect(escapeHtml(`A & "B" 'C'`)).toBe('A &amp; &quot;B&quot; &#39;C&#39;');
    });
});
