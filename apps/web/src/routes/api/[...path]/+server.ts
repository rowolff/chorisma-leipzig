import { env } from 'cloudflare:workers';
import type { RequestHandler } from './$types';

const MAX_AVATAR_PROXY_BODY_BYTES = 640 * 1024; // 512 KB Bild + Multipart-Overhead
const MAX_DEFAULT_PROXY_BODY_BYTES = 12 * 1024 * 1024; // 10 MB PDF-Anhang + Multipart-Overhead

interface ApiProxyEnv {
	API?: {
		fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
	};
	API_ORIGIN?: string;
}

async function readBoundedBody(
	request: Request,
	maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
	const contentLengthHeader = request.headers.get('content-length');
	if (contentLengthHeader !== null) {
		const declared = Number(contentLengthHeader);
		if (Number.isFinite(declared) && declared > maxBytes) {
			return null;
		}
	}

	if (!request.body) {
		return new Uint8Array(new ArrayBuffer(0));
	}

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value) continue;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => undefined);
				return null;
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}

	const merged = new Uint8Array(new ArrayBuffer(total));
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return merged;
}

/**
 * Same-Origin API-Proxy für Cloudflare Workers (Static Assets) + Service Binding.
 *
 * Vorteile:
 * - Browser ruft immer Same-Origin `/api/*` auf.
 * - `HttpOnly`, `SameSite=Lax`, `Secure`-Cookies funktionieren auf iOS Safari & allen Browsern.
 * - Auf Cloudflare läuft der Aufruf intern über das Service Binding `env.API` (ohne Extra-Netzwerk-Hop).
 */
async function proxyToApi(request: Request, url: URL): Promise<Response> {
	// Technische *.pages.dev- oder *.workers.dev-Hosts dürfen Zone-WAF & Edge-Rate-Limit
	// auf chorisma-leipzig.app nicht per direktem API-Request umgehen.
	const hostname = url.hostname.toLowerCase();
	if (hostname.endsWith('.pages.dev') || hostname.endsWith('.workers.dev')) {
		return Response.json(
			{
				error: 'Direkte API-Aufrufe über technische Cloudflare-Subdomains sind deaktiviert. Bitte nutze die offizielle App-Domain.',
			},
			{ status: 403 },
		);
	}

	const workerEnv = env as ApiProxyEnv | undefined;
	const apiService = workerEnv?.API;
	const headers = new Headers(request.headers);
	headers.delete('host');

	const init: RequestInit = {
		method: request.method,
		headers,
		redirect: 'manual',
	};

	if (request.method !== 'GET' && request.method !== 'HEAD') {
		const normalizedPath = url.pathname.replace(/\/+$/, '');
		const maxBytes =
			normalizedPath === '/api/me/avatar'
				? MAX_AVATAR_PROXY_BODY_BYTES
				: MAX_DEFAULT_PROXY_BODY_BYTES;
		const boundedBody = await readBoundedBody(request, maxBytes);
		if (boundedBody === null) {
			return Response.json(
				{ error: 'Die hochgeladene Datei überschreitet die zulässige Größe.' },
				{ status: 413 },
			);
		}
		init.body = boundedBody;
	}

	if (apiService) {
		const targetUrl = new URL(url.pathname + url.search, 'https://api.internal');
		return apiService.fetch(new Request(targetUrl.toString(), init));
	}

	const fallbackOrigin = workerEnv?.API_ORIGIN || 'http://localhost:8787';
	const targetUrl = new URL(url.pathname + url.search, fallbackOrigin);
	return fetch(targetUrl.toString(), init);
}

const handler: RequestHandler = async ({ request, url }) => {
	return proxyToApi(request, url);
};

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
