import type { HandleClientError } from '@sveltejs/kit';
import {
	reportFrontendError,
	tryRecoverFromStaleChunkError,
} from '$lib/telemetry';

export const handleError: HandleClientError = ({ error, status, message }) => {
	const err = error instanceof Error ? error : null;
	const errorMessage = err?.message || message || 'SvelteKit-Clientfehler';

	if (tryRecoverFromStaleChunkError(errorMessage)) {
		return {
			message: 'Die App wurde aktualisiert und wird neu geladen …',
		};
	}

	reportFrontendError({
		source: 'svelte_error',
		message: errorMessage,
		stack: err?.stack,
		statusCode: status,
	});

	return {
		message: 'Es ist ein unerwarteter Fehler aufgetreten.',
	};
};
