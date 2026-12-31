import type { Handle } from '@sveltejs/kit/hooks';
import { getCanonicalRedirectUrl } from '@chorisma/shared';

const CONTENT_SECURITY_POLICY = [
	"default-src 'self'",
	"script-src 'self' 'unsafe-inline'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data: blob:",
	"font-src 'self'",
	"connect-src 'self'",
	"frame-ancestors 'none'",
	"base-uri 'self'",
	"form-action 'self'",
	"object-src 'none'",
].join('; ');

/**
 * 1) Leitet technische `*.pages.dev`-Hosts per 301 auf die kanonische Custom Domain um,
 *    damit Session-Cookies (z. B. nach QR-Check-in oder Einladungslinks) immer greifen.
 * 2) Setzt konsistente HTTP Security Headers auf allen SvelteKit-SSR-Antworten
 *    (Cloudflare Pages `_headers` greift standardmäßig nur für statische Assets).
 */
export const handle: Handle = async ({ event, resolve }) => {
	const canonicalRedirect = getCanonicalRedirectUrl(
		event.url,
		event.request.method,
	);
	if (canonicalRedirect) {
		return new Response(null, {
			status: 301,
			headers: {
				Location: canonicalRedirect,
				'Cache-Control': 'public, max-age=3600',
				'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
				'X-Content-Type-Options': 'nosniff',
			},
		});
	}

	const response = await resolve(event);
	const headers = new Headers(response.headers);

	headers.set('X-Content-Type-Options', 'nosniff');
	headers.set('X-Frame-Options', 'DENY');
	headers.set('Referrer-Policy', 'no-referrer');
	headers.set(
		'Permissions-Policy',
		'camera=(), microphone=(), geolocation=(), payment=()',
	);

	// HSTS nur auf HTTPS (nicht auf lokalem http://localhost)
	if (event.url.protocol === 'https:') {
		headers.set(
			'Strict-Transport-Security',
			'max-age=31536000; includeSubDomains',
		);
	}

	// CSP & frisches HTML für Seiten (API-Proxy-Antworten behalten ihre eigenen API-Header)
	if (!event.url.pathname.startsWith('/api/')) {
		headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
		const contentType = headers.get('content-type') ?? '';
		if (contentType.includes('text/html') && !headers.has('cache-control')) {
			headers.set('Cache-Control', 'no-cache');
		}
	}

	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
};
