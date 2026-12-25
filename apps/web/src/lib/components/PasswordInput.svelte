<script lang="ts">
	import type { FullAutoFill } from 'svelte/elements';

	interface Props {
		id: string;
		value?: string;
		required?: boolean;
		minlength?: number;
		maxlength?: number;
		autocomplete?: FullAutoFill;
		placeholder?: string;
		disabled?: boolean;
		ariaDescribedby?: string;
	}

	let {
		id,
		value = $bindable(''),
		required = false,
		minlength,
		maxlength,
		autocomplete,
		placeholder,
		disabled = false,
		ariaDescribedby,
	}: Props = $props();

	let visible = $state(false);
</script>

<div class="relative flex items-stretch">
	<input
		{id}
		type={visible ? 'text' : 'password'}
		{required}
		{minlength}
		{maxlength}
		{autocomplete}
		{placeholder}
		{disabled}
		aria-describedby={ariaDescribedby}
		bind:value
		class="w-full min-h-[44px] pl-3 pr-12 bg-[var(--color-surface)] border border-[var(--color-border-strong)] text-[var(--color-ink)]"
	/>
	<button
		type="button"
		{disabled}
		aria-pressed={visible}
		aria-label={visible ? 'Passwort verbergen' : 'Passwort anzeigen'}
		title={visible ? 'Passwort verbergen' : 'Passwort anzeigen'}
		onclick={() => (visible = !visible)}
		class="absolute inset-y-0 right-0 min-w-[44px] px-2.5 inline-flex items-center justify-center text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-primary)] bg-transparent border-0 cursor-pointer disabled:opacity-50"
	>
		{#if visible}
			<!-- Auge durchgestrichen (Passwort verbergen) -->
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="20"
				height="20"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
				<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
				<path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
				<line x1="1" y1="1" x2="23" y2="23" />
			</svg>
		{:else}
			<!-- Auge offen (Passwort anzeigen) -->
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="20"
				height="20"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
				<circle cx="12" cy="12" r="3" />
			</svg>
		{/if}
	</button>
</div>
