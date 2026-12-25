export const CHOIR_RESOURCES = {
    sheetMusicAndLearningFiles: {
        label: 'Noten & Learning-Files',
        url: 'https://e.pcloud.link/publink/show?code=kZLXDtZdpejKLiCMAbvTb833Hwzcpmmmy3y',
    },
} as const;

/**
 * Ordnet technische Cloudflare-Pages-Standardhosts ihrer kanonischen Custom Domain zu.
 * Verhindert doppelte Logins durch unterschiedliche Cookie-Domains (z. B. nach QR-Scan).
 */
export const CANONICAL_HOST_REDIRECTS: Readonly<Record<string, string>> = {
    'chorisma-web-staging.pages.dev': 'staging.chorisma-leipzig.app',
    'chorisma-web-prod.pages.dev': 'chorisma-leipzig.app',
};

export function getCanonicalRedirectUrl(
    url: URL,
    method = 'GET',
): string | null {
    const normalizedMethod = method.toUpperCase();
    if (normalizedMethod !== 'GET' && normalizedMethod !== 'HEAD') {
        return null;
    }

    const targetHost = CANONICAL_HOST_REDIRECTS[url.hostname.toLowerCase()];
    if (!targetHost) {
        return null;
    }

    const target = new URL(url.toString());
    target.protocol = 'https:';
    target.hostname = targetHost;
    target.port = '';
    return target.toString();
}
