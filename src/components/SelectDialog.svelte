<!--
	Dialog-based single-select replacing native <select> for consistent styling and mobile UX.
	Options render as a roving-focus listbox (arrow-key wraparound); the selected item scrolls
	into view on open. `columns` controls the grid layout and dialog width.
-->
<script lang="ts">
	import * as Dialog from "$lib/components/ui/dialog";
	import { cn } from "$lib/utils";
	import { Eyebrow } from "$lib/ds/signature";
	import { Check, ChevronDown } from "@lucide/svelte";

	export interface SelectOption {
		value: string;
		label: string;
		description?: string;
		badge?: string;
	}

	let {
		value = "",
		options = [],
		placeholder = "Select…",
		title = "Select",
		columns = 1,
		onSelect,
		disabled = false,
		class: className = ""
	}: {
		value: string;
		options: SelectOption[];
		placeholder?: string;
		title?: string;
		columns?: number;
		onSelect: (value: string) => void;
		disabled?: boolean;
		class?: string;
	} = $props();

	let open = $state(false);
	let listRef: HTMLDivElement | null = $state(null);

	const displayedLabel = $derived(options.find(o => o.value === value)?.label ?? "");

	const handleSelect = (optValue: string) => {
		onSelect(optValue);
		open = false;
	};

	const handleKeyDown = (e: KeyboardEvent) => {
		if (!listRef) return;
		const items = Array.from(listRef.querySelectorAll<HTMLButtonElement>("[data-option]"));
		const idx = items.findIndex(el => el === document.activeElement);
		if (e.key === "ArrowDown") {
			e.preventDefault();
			items[(idx + 1) % items.length]?.focus();
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			items[(idx - 1 + items.length) % items.length]?.focus();
		}
	};

	const scrollIntoViewIfSelected = (node: HTMLElement, isSelected: boolean) => {
		if (isSelected) node.scrollIntoView({ block: "nearest", behavior: "instant" });
		return {
			update(s: boolean) {
				if (s) node.scrollIntoView({ block: "nearest", behavior: "instant" });
			}
		};
	};

	const contentClass = $derived(
		cn(
			"gap-0 p-0 data-open:slide-in-from-bottom-2 data-closed:slide-out-to-bottom-1",
			columns === 1 ? "sm:max-w-sm" : columns === 2 ? "sm:max-w-md" : "sm:max-w-lg"
		)
	);

	const listClass = $derived(
		cn(
			"max-h-72 overflow-y-auto p-2",
			columns === 2 && "sm:grid sm:grid-cols-2 sm:gap-x-1",
			columns === 3 && "grid grid-cols-2 gap-x-1 sm:grid-cols-3"
		)
	);
</script>

<Dialog.Root bind:open>
	<Dialog.Trigger
		{disabled}
		class={cn(
			"border-hair bg-ink-2/40 focus-visible:outline-signal inline-flex h-10 w-full touch-manipulation items-center justify-between gap-2 rounded-full border px-4 py-2  text-xs whitespace-nowrap transition-colors hover:border-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
			className
		)}
		aria-label={displayedLabel ? `${title}: ${displayedLabel}` : title}
	>
		<span class={cn("truncate text-left", !displayedLabel && "text-ink-muted")}>
			{displayedLabel || placeholder}
		</span>
		<ChevronDown size={14} class="text-ink-muted shrink-0" aria-hidden="true" />
	</Dialog.Trigger>

	<Dialog.Content class={contentClass} showCloseButton={false}>
		<Dialog.Header class="border-hair border-b px-4 py-3">
			<Dialog.Title>
				<Eyebrow as="span">{title}</Eyebrow>
			</Dialog.Title>
		</Dialog.Header>

		<div
			bind:this={listRef}
			role="listbox"
			aria-label={title}
			tabindex="-1"
			onkeydown={handleKeyDown}
			class={listClass}
		>
			{#each options as option (option.value)}
				{@const isSelected = option.value === value}
				<button
					type="button"
					role="option"
					aria-selected={isSelected}
					data-option
					data-selected={String(isSelected)}
					use:scrollIntoViewIfSelected={isSelected}
					onclick={() => handleSelect(option.value)}
					class={cn(
						"flex w-full touch-manipulation items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
						isSelected
							? "border-signal bg-ink-2"
							: "hover:bg-ink-2/60 focus:bg-ink-2/60 border-transparent",
						columns > 1 && "justify-between"
					)}
				>
					<div class="min-w-0 flex-1">
						<span class="block text-sm leading-snug font-medium text-balance">{option.label}</span>
						{#if option.description}
							<span class="text-ink-muted mt-0.5 block text-xs leading-snug text-pretty">
								{option.description}
							</span>
						{/if}
					</div>
					{#if option.badge}
						<span class="text-ink-muted text-micro shrink-0 tracking-wider whitespace-nowrap uppercase">
							{option.badge}
						</span>
					{:else if isSelected}
						<Check size={13} class="text-signal shrink-0" aria-hidden="true" />
					{/if}
				</button>
			{/each}
		</div>
	</Dialog.Content>
</Dialog.Root>
