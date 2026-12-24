export class ApiError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
	}
}

const API_BASE = import.meta.env.PUBLIC_API_BASE_URL ?? '';

export async function apiFetch<T>(
	path: string,
	init: RequestInit = {},
): Promise<T> {
	const headers = new Headers(init.headers);
	if (
		init.body &&
		!(init.body instanceof FormData) &&
		!headers.has('Content-Type')
	) {
		headers.set('Content-Type', 'application/json');
	}

	const response = await fetch(`${API_BASE}${path}`, {
		...init,
		headers,
		credentials: 'include',
	});

	const contentType = response.headers.get('content-type') ?? '';
	const payload = contentType.includes('application/json')
		? await response.json().catch(() => null)
		: null;

	if (!response.ok) {
		const message =
			(payload &&
				typeof payload === 'object' &&
				'error' in payload &&
				typeof payload.error === 'string' &&
				payload.error) ||
			(payload &&
				typeof payload === 'object' &&
				'message' in payload &&
				typeof payload.message === 'string' &&
				payload.message) ||
			`Anfrage fehlgeschlagen (HTTP ${response.status}).`;
		throw new ApiError(message, response.status);
	}

	return payload as T;
}
