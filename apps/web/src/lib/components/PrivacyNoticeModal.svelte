<script lang="ts">
	import { tick } from 'svelte';
	import { CURRENT_PRIVACY_POLICY_VERSION, IMPRINT_INFO } from '@chorisma/shared';

	interface Props {
		open: boolean;
		onAccept: () => void;
	}

	let { open, onAccept }: Props = $props();

	let dialogEl = $state<HTMLDivElement | null>(null);
	let previousFocus: HTMLElement | null = null;

	function getFocusableElements(container: HTMLElement): HTMLElement[] {
		return Array.from(
			container.querySelectorAll<HTMLElement>(
				'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
			),
		).filter((el) => el.offsetParent !== null);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key !== 'Tab' || !dialogEl) return;
		const focusables = getFocusableElements(dialogEl);
		if (focusables.length === 0) {
			event.preventDefault();
			dialogEl.focus();
			return;
		}
		const first = focusables[0]!;
		const last = focusables[focusables.length - 1]!;
		const active = document.activeElement as HTMLElement | null;

		if (event.shiftKey) {
			if (!active || active === first || active === dialogEl) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last) {
			event.preventDefault();
			first.focus();
		}
	}

	$effect(() => {
		if (open) {
			previousFocus =
				document.activeElement instanceof HTMLElement
					? document.activeElement
					: null;
			void tick().then(() => {
				dialogEl?.focus();
			});
			return () => {
				if (previousFocus && previousFocus.isConnected) {
					previousFocus.focus();
				}
				previousFocus = null;
			};
		}
	});
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-3 sm:p-6"
	>
		<div
			bind:this={dialogEl}
			role="dialog"
			aria-modal="true"
			aria-labelledby="privacy-modal-title"
			aria-describedby="privacy-modal-desc"
			tabindex="-1"
			onkeydown={handleKeydown}
			class="w-full max-w-lg bg-[var(--color-canvas)] border border-[var(--color-border-strong)] p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto focus:outline-none"
		>
			<div class="border-l-4 border-[var(--chorisma-steel)] pl-3">
				<p class="text-xs font-bold uppercase tracking-wider text-[var(--chorisma-steel)]">
					Datenschutzhinweis ({CURRENT_PRIVACY_POLICY_VERSION})
				</p>
				<h2 id="privacy-modal-title" class="text-xl font-bold mt-0.5">
					Willkommen in der CHORisma-Vereins-App
				</h2>
			</div>

			<div id="privacy-modal-desc" class="text-sm text-[var(--color-ink)] space-y-2.5 leading-relaxed">
				<p>
					Diese App wird vom <strong>{IMPRINT_INFO.organizationName}</strong> ausschließlich
					für die interne Mitglieder-, Proben- und Vereinsverwaltung betrieben.
				</p>
				<ul class="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-[var(--color-ink-muted)]">
					<li>
						<strong class="text-[var(--color-ink)]">Kein Tracking &amp; kein Werbe-Cookie:</strong>
						Es wird ausschließlich ein technisch notwendiges Sitzungs-Cookie für die Anmeldung
						verwendet (§ 25 Abs. 2 Nr. 2 TDDDG). Schriftarten werden lokal ausgeliefert.
					</li>
					<li>
						<strong class="text-[var(--color-ink)]">Datensparsamkeit:</strong>
						In der Mitgliederliste sehen Mitglieder nur Vorname, Nachname, Namensschild und Stimmgruppe.
					</li>
					<li>
						<strong class="text-[var(--color-ink)]">Anonymisierte Fehlerprotokolle:</strong>
						Bei technischen Abstürzen werden ausschließlich anonymisierte Fehlerdaten (ohne IP,
						Name oder E-Mail) für max. 30 Tage zur Fehlerbehebung gespeichert.
					</li>
				</ul>
				<p class="text-xs text-[var(--color-ink-muted)]">
					Alle Einzelheiten findest du jederzeit in unserer
					<a href="/datenschutz" class="font-semibold underline">Datenschutzerklärung</a>
					und im
					<a href="/impressum" class="font-semibold underline">Impressum</a>.
				</p>
			</div>

			<div class="pt-2 flex flex-col sm:flex-row gap-2.5 sm:justify-end">
				<a
					href="/datenschutz"
					class="min-h-[44px] px-4 inline-flex items-center justify-center text-sm font-medium border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-ink)] no-underline hover:bg-[var(--color-surface-hover)]"
				>
					Datenschutz lesen
				</a>
				<button
					type="button"
					onclick={onAccept}
					class="min-h-[44px] px-5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] text-white text-sm font-semibold cursor-pointer"
				>
					Zur Kenntnis genommen &amp; zustimmen
				</button>
			</div>
		</div>
	</div>
{/if}
