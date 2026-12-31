import { bindings, defineConfig } from 'cf/config';

export default defineConfig(({ mode }) => {
	const isProduction = mode === 'production';

	return {
		worker: {
			name: isProduction ? 'chorisma-web-prod' : 'chorisma-web-staging',
			compatibilityDate: '2026-08-04',
			compatibilityFlags: ['nodejs_compat'],
			workersDev: false,
			domains: [
				isProduction
					? 'chorisma-leipzig.app'
					: 'staging.chorisma-leipzig.app',
			],
			observability: {
				enabled: true,
			},
			env: {
				API: bindings.worker({
					worker: isProduction
						? 'chorisma-api-prod'
						: 'chorisma-api-staging',
				}),
			},
		},
	};
});
