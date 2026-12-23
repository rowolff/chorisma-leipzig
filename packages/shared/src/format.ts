/**
 * Formatiert einen Cent-Betrag im deutschen Währungsformat (z. B. 20000 -> "200,00 €").
 */
export function formatCentsEur(cents: number): string {
    return new Intl.NumberFormat('de-DE', {
        style: 'currency',
        currency: 'EUR',
    }).format(cents / 100);
}

/**
 * Formatiert ein YYYY-MM-DD-Datum nach TT.MM.JJJJ (ohne Zeitzonen-Shift).
 */
export function formatIsoDateDe(isoDate: string | null | undefined): string {
    if (!isoDate) return '–';
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
    if (!match) return isoDate;
    return `${match[3]}.${match[2]}.${match[1]}`;
}
