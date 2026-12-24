import type { Handle } from '@sveltejs/kit';

const CONTENT_SECURITY_POLICY = [
	"default-src 'self'",
	"script-src 'self' 'unsafe-inline'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data:",
	"font-src 'self'",
	"connect-src 'self'",
	"frame-ancestors 'none'",
	"base-uri 'self'",
	"form-action 'self'",
	"object-src 'none'",
].join('; ');

/**
 * Setzt konsistente HTTP Security Headers auf allen SvelteKit-SSR-Antworten
 * (Cloudflare Pages `_headers` greift standardmäßig nur für statische Assets).
 */
export const handle: Handle = async ({ event, resolve }) => {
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

	// CSP für HTML-Seiten (API-Proxy-Antworten behalten ihre eigenen API-Header)
	if (!event.url.pathname.startsWith('/api/')) {
		headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
	}

	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
};
