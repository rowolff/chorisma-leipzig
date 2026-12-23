import { sendClientError } from '$lib/api/telemetry';

const MAX_REPORTS_PER_SESSION = 5;
let sentCount = 0;
let initialized = false;

function detectBrowserFamily(): string {
	if (typeof navigator === 'undefined') return 'Unknown';
	const ua = navigator.userAgent;
	if (ua.includes('Edg/')) return 'Edge';
	if (ua.includes('Firefox/')) return 'Firefox';
	if (ua.includes('Chrome/') && !ua.includes('Edg/')) return 'Chrome';
	if (ua.includes('Safari/') && !ua.includes('Chrome/')) return 'Safari';
	return 'Other';
}

function detectOsFamily(): string {
	if (typeof navigator === 'undefined') return 'Unknown';
	const ua = navigator.userAgent;
	if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
	if (/Android/i.test(ua)) return 'Android';
	if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
	if (/Windows/i.test(ua)) return 'Windows';
	if (/Linux/i.test(ua)) return 'Linux';
	return 'Other';
}

export function reportFrontendError(options: {
	source: 'window_error' | 'unhandled_rejection' | 'svelte_error' | 'api_error';
	message: string;
	stack?: string;
	statusCode?: number;
}): void {
	if (typeof window === 'undefined') return;
	if (sentCount >= MAX_REPORTS_PER_SESSION) return;
	sentCount += 1;

	// Nur Pfadname, niemals Query-Parameter (z. B. ?token=...) senden!
	const route = window.location.pathname || '/';

	void sendClientError({
		source: options.source,
		severity: 'error',
		message: (options.message || 'Unbekannter Client-Fehler').slice(0, 500),
		stack: options.stack?.slice(0, 3500),
		route,
		statusCode: options.statusCode,
		browserFamily: detectBrowserFamily(),
		osFamily: detectOsFamily(),
		appVersion: '0.1.0',
	});
}

export function initClientErrorTelemetry(): void {
	if (typeof window === 'undefined' || initialized) return;
	initialized = true;

	window.addEventListener('error', (event) => {
		const err = event.error instanceof Error ? event.error : null;
		reportFrontendError({
			source: 'window_error',
			message: err?.message || event.message || 'Unbehandelter JavaScript-Fehler',
			stack: err?.stack,
		});
	});

	window.addEventListener('unhandledrejection', (event) => {
		const reason = event.reason;
		const message =
			reason instanceof Error
				? reason.message
				: typeof reason === 'string'
					? reason
					: 'Unbehandelte Promise-Rejection';
		const stack = reason instanceof Error ? reason.stack : undefined;

		reportFrontendError({
			source: 'unhandled_rejection',
			message,
			stack,
		});
	});
}
