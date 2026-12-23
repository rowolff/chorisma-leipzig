import type { HandleClientError } from '@sveltejs/kit';
import { reportFrontendError } from '$lib/telemetry';

export const handleError: HandleClientError = ({ error, status, message }) => {
	const err = error instanceof Error ? error : null;
	reportFrontendError({
		source: 'svelte_error',
		message: err?.message || message || 'SvelteKit-Clientfehler',
		stack: err?.stack,
		statusCode: status,
	});

	return {
		message: 'Es ist ein unerwarteter Fehler aufgetreten.',
	};
};
