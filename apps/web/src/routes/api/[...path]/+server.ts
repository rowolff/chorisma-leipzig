import type { RequestHandler } from './$types';

/**
 * Same-Origin API-Proxy für Cloudflare Pages + Workers Service Binding.
 *
 * Vorteile:
 * - Browser ruft immer Same-Origin `/api/*` auf (auch auf `*.pages.dev`).
 * - `HttpOnly`, `SameSite=Lax`, `Secure`-Cookies funktionieren auf iOS Safari & allen Browsern.
 * - Auf Cloudflare läuft der Aufruf intern über das Service Binding `platform.env.API` (ohne Extra-Netzwerk-Hop).
 */
async function proxyToApi(
	request: Request,
	url: URL,
	platform: App.Platform | undefined,
): Promise<Response> {
	const apiService = platform?.env?.API;
	const headers = new Headers(request.headers);
	headers.delete('host');

	const init: RequestInit = {
		method: request.method,
		headers,
		redirect: 'manual',
	};

	if (request.method !== 'GET' && request.method !== 'HEAD') {
		init.body = await request.arrayBuffer();
	}

	if (apiService) {
		const targetUrl = new URL(url.pathname + url.search, 'https://api.internal');
		return apiService.fetch(new Request(targetUrl.toString(), init));
	}

	const fallbackOrigin = platform?.env?.API_ORIGIN || 'http://localhost:8787';
	const targetUrl = new URL(url.pathname + url.search, fallbackOrigin);
	return fetch(targetUrl.toString(), init);
}

const handler: RequestHandler = async ({ request, url, platform }) => {
	return proxyToApi(request, url, platform);
};

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
