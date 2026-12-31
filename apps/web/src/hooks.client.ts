import type { HandleClientError } from '@sveltejs/kit/hooks';
import {
	reportFrontendError,
	tryRecoverFromStaleChunkError,
} from '#lib/telemetry.ts';

export const handleError: HandleClientError = (input) => {
	if (input.kind === 'framework') {
		if (input.error.status >= 500) {
			reportFrontendError({
				source: 'svelte_error',
				message: input.error.message || 'SvelteKit-Frameworkfehler',
				statusCode: input.error.status,
			});
		}
		return;
	}

	if (input.kind === 'app') {
		return;
	}

	const err = input.error instanceof Error ? input.error : null;
	const errorMessage = err?.message || 'SvelteKit-Clientfehler';

	if (tryRecoverFromStaleChunkError(errorMessage)) {
		return {
			message: 'Die App wurde aktualisiert und wird neu geladen …',
		};
	}

	reportFrontendError({
		source: 'svelte_error',
		message: errorMessage,
		stack: err?.stack,
		statusCode: 500,
	});

	return {
		message: 'Es ist ein unerwarteter Fehler aufgetreten.',
	};
};
