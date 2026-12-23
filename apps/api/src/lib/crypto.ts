/**
 * SHA-256-Hash als Hex-String (funktioniert in Cloudflare Workers & Node via Web Crypto API).
 */
export async function sha256Hex(input: string): Promise<string> {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

/**
 * Kryptografisch sicherer URL-safe Token (z. B. für Einladungslinks & QR-Codes).
 */
export function generateSecureToken(byteLength = 24): string {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}
