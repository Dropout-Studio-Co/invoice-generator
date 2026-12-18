<!--
	One invoice schedule entry: independent issue/due month pickers + day inputs + active
	toggle. Renders as a table row at sm+ (`as="row"`) or a stacked card on mobile
	(`as="card"`). An earlier due month rolls to the next year; a same-month due day before
	the issue day is surfaced inline (see invoice/dates.ts).
-->
<script lang="ts">
	import { session } from "$lib/stores/session.svelte";
	import { MONTHS } from "$lib/invoice/months";
	import { getEntryDateErrors, resolveEntryDates } from "$lib/invoice/dates";
	import type { InvoiceEntry, MonthName } from "$lib/types";
	import { cn } from "$lib/utils";
	import Input from "$lib/components/ui/input.svelte";
	import Button from "$lib/components/ui/button.svelte";
	import * as Table from "$lib/components/ui/table";
	import * as Tooltip from "$lib/components/ui/tooltip";
	import { Switch } from "$lib/components/ui/switch";
	import SelectDialog from "$src/components/SelectDialog.svelte";
	import { fade } from "svelte/transition";
	import { motionDuration } from "$lib/motion";
	import { Trash2, TriangleAlert } from "@lucide/svelte";

	let {
		clientId,
		clientActive,
		clientYear,
		entry,
		as = "row"
	}: {
		clientId: string;
		clientActive: boolean;
		clientYear: number;
		entry: InvoiceEntry;
		as?: "row" | "card";
	} = $props();

	// inactive = visually dimmed (either gate off). suppressed = client off, so the entry's own
	// toggle is disabled (can't activate an entry under an inactive client) with an explanatory tooltip.
	const inactive = $derived(!clientActive || !entry.isActive);
	const suppressed = $derived(!clientActive);
	const switchTone =
		"data-[state=checked]:bg-status-active-track data-[state=unchecked]:bg-status-inactive-track status-transition touch-manipulation";

	const MONTH_OPTIONS = MONTHS.map(month => ({ value: month, label: month }));
	const dates = $derived(resolveEntryDates(entry, clientYear));
	const dateErrors = $derived(getEntryDateErrors(entry, clientYear));
	const dateError = $derived(dateErrors.issueDay ?? dateErrors.dueDay ?? dateErrors.duePrecedesIssue);

	// Strip non-digits and write back to the DOM value so the field never shows rejected chars.
	const handleNumericInput = (field: "issueDay" | "dueDay", e: Event) => {
		const target = e.currentTarget as HTMLInputElement;
		const filtered = target.value.replace(/\D/g, "");
		if (target.value !== filtered) target.value = filtered;
		session.updateInvoiceEntry(clientId, entry.id, field, filtered);
	};

	const updateMonth = (field: "issueMonth" | "dueMonth", value: string) => {
		session.updateInvoiceEntry(clientId, entry.id, field, value as MonthName);
	};

	const dayInputClass = (invalid: boolean) =>
		cn("text-center tabular-nums", invalid && "border-destructive focus-visible:border-destructive");
</script>

{#snippet activeSwitch(size: "sm" | "default")}
	{#if suppressed}
		<Tooltip.Provider>
			<Tooltip.Root>
				<Tooltip.Trigger
					class="inline-flex cursor-not-allowed items-center justify-center"
					aria-label="Client is inactive — all invoices suppressed"
				>
					<Switch
						{size}
						checked={entry.isActive}
						disabled
						aria-label="Invoice toggle disabled"
						class={cn(switchTone, "cursor-not-allowed opacity-60")}
					/>
				</Tooltip.Trigger>
				<Tooltip.Content side="left" class="text-caption">
					Client is inactive — all invoices suppressed
				</Tooltip.Content>
			</Tooltip.Root>
		</Tooltip.Provider>
	{:else}
		<Switch
			{size}
			checked={entry.isActive}
			onCheckedChange={v => session.setInvoiceActive(clientId, entry.id, v)}
			aria-label={entry.isActive ? "Deactivate invoice" : "Activate invoice"}
			class={switchTone}
		/>
	{/if}
{/snippet}

{#snippet dateNotes()}
	{#if dateError}
		<div class="space-y-0.5">
			{#if dateErrors.issueDay}
				<p
					id="issue-warning-{as}-{entry.id}"
					class="text-destructive text-micro flex items-start gap-1 leading-snug text-pretty whitespace-normal"
					role="status"
				>
					<TriangleAlert size={11} class="mt-0.5 shrink-0" aria-hidden="true" />
					{dateErrors.issueDay}
				</p>
			{/if}
			{#if dateErrors.dueDay || dateErrors.duePrecedesIssue}
				<p
					id="due-warning-{as}-{entry.id}"
					class="text-destructive text-micro flex items-start gap-1 leading-snug text-pretty whitespace-normal"
					role="status"
				>
					<TriangleAlert size={11} class="mt-0.5 shrink-0" aria-hidden="true" />
					{dateErrors.dueDay ?? dateErrors.duePrecedesIssue}
				</p>
			{/if}
		</div>
	{:else if dates.dueRollsOver}
		<p class="text-ink-muted text-micro leading-snug whitespace-normal tabular-nums">
			Due month falls in {dates.due.year}
		</p>
	{/if}
{/snippet}

{#if as === "row"}
	<Table.Row
		class={cn(
			"status-transition border-0 pointer-fine:hover:bg-transparent",
			inactive && "bg-status-inactive-bg opacity-80"
		)}
	>
		<Table.Cell
			class={cn(
				"status-transition relative py-1 pr-2 pl-0",
				inactive &&
					"before:bg-status-inactive-border before:absolute before:top-1.5 before:bottom-1.5 before:-left-1 before:w-[3px] before:rounded-full"
			)}
		>
			<div class="flex items-center gap-1.5">
				<div class="min-w-0 flex-1">
					<SelectDialog
						value={entry.issueMonth}
						title="Issue month"
						columns={3}
						options={MONTH_OPTIONS}
						onSelect={v => updateMonth("issueMonth", v)}
						class="h-11 text-xs sm:h-8"
					/>
				</div>
				<Input
					id="issue-{as}-{entry.id}"
					type="tel"
					inputmode="numeric"
					pattern="[0-9]*"
					maxlength={2}
					placeholder="01"
					aria-label="Issue day"
					aria-invalid={Boolean(dateErrors.issueDay)}
					aria-describedby={dateErrors.issueDay ? `issue-warning-${as}-${entry.id}` : undefined}
					value={entry.issueDay}
					oninput={e => handleNumericInput("issueDay", e)}
					class={cn("h-11 w-14 shrink-0 text-xs sm:h-8", dayInputClass(Boolean(dateErrors.issueDay)))}
				/>
			</div>
		</Table.Cell>
		<Table.Cell class="px-1 py-1">
			<div class="flex items-center gap-1.5">
				<div class="min-w-0 flex-1">
					<SelectDialog
						value={entry.dueMonth}
						title="Due month"
						columns={3}
						options={MONTH_OPTIONS}
						onSelect={v => updateMonth("dueMonth", v)}
						class="h-11 text-xs sm:h-8"
					/>
				</div>
				<Input
					id="due-{as}-{entry.id}"
					type="tel"
					inputmode="numeric"
					pattern="[0-9]*"
					maxlength={2}
					placeholder="07"
					aria-label="Due day"
					aria-invalid={Boolean(dateErrors.dueDay || dateErrors.duePrecedesIssue)}
					aria-describedby={dateErrors.dueDay || dateErrors.duePrecedesIssue
						? `due-warning-${as}-${entry.id}`
						: undefined}
					value={entry.dueDay}
					oninput={e => handleNumericInput("dueDay", e)}
					class={cn(
						"h-11 w-14 shrink-0 text-xs sm:h-8",
						dayInputClass(Boolean(dateErrors.dueDay || dateErrors.duePrecedesIssue))
					)}
				/>
			</div>
			{#if dateError || dates.dueRollsOver}
				<div class="mt-1">
					{@render dateNotes()}
				</div>
			{/if}
		</Table.Cell>
		<Table.Cell class="w-12 px-1 py-1 text-center">
			<div class="inline-flex items-center justify-center">
				{@render activeSwitch("sm")}
			</div>
		</Table.Cell>
		<Table.Cell class="w-11 px-0 py-1 sm:w-8">
			<Button
				variant="ghost"
				size="icon"
				class="text-muted-foreground pointer-fine:hover:bg-destructive/10 pointer-fine:hover:text-destructive h-11 w-11 touch-manipulation sm:h-9 sm:w-9"
				onclick={() => session.removeInvoiceEntry(clientId, entry.id)}
				aria-label="Remove entry"
			>
				<Trash2 size={12} aria-hidden="true" />
			</Button>
		</Table.Cell>
	</Table.Row>
{:else}
	<div
		class={cn(
			"border-hair bg-card status-transition relative space-y-3 rounded-xl border p-3",
			inactive &&
				"bg-status-inactive-bg before:bg-status-inactive-border opacity-80 before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-full"
		)}
		transition:fade={{ duration: motionDuration("fast") }}
	>
		<div class="flex items-start gap-2">
			<div class="min-w-0 flex-1 space-y-3">
				<div class="space-y-1">
					<span class="text-ink-muted text-micro block tracking-[0.12em] uppercase"> Issue </span>
					<div class="flex items-center gap-2">
						<div class="min-w-0 flex-1">
							<SelectDialog
								value={entry.issueMonth}
								title="Issue month"
								columns={3}
								options={MONTH_OPTIONS}
								onSelect={v => updateMonth("issueMonth", v)}
								class="h-11 min-w-0 px-2.5 text-sm"
							/>
						</div>
						<Input
							id="issue-{as}-{entry.id}"
							type="tel"
							inputmode="numeric"
							pattern="[0-9]*"
							maxlength={2}
							placeholder="01"
							aria-label="Issue day"
							aria-invalid={Boolean(dateErrors.issueDay)}
							aria-describedby={dateErrors.issueDay ? `issue-warning-${as}-${entry.id}` : undefined}
							value={entry.issueDay}
							oninput={e => handleNumericInput("issueDay", e)}
							class={cn("h-11 w-14 shrink-0 text-sm", dayInputClass(Boolean(dateErrors.issueDay)))}
						/>
					</div>
				</div>
				<div class="space-y-1">
					<span class="text-ink-muted text-micro block tracking-[0.12em] uppercase"> Due </span>
					<div class="flex items-center gap-2">
						<div class="min-w-0 flex-1">
							<SelectDialog
								value={entry.dueMonth}
								title="Due month"
								columns={3}
								options={MONTH_OPTIONS}
								onSelect={v => updateMonth("dueMonth", v)}
								class="h-11 min-w-0 px-2.5 text-sm"
							/>
						</div>
						<Input
							id="due-{as}-{entry.id}"
							type="tel"
							inputmode="numeric"
							pattern="[0-9]*"
							maxlength={2}
							placeholder="07"
							aria-label="Due day"
							aria-invalid={Boolean(dateErrors.dueDay || dateErrors.duePrecedesIssue)}
							aria-describedby={dateErrors.dueDay || dateErrors.duePrecedesIssue
								? `due-warning-${as}-${entry.id}`
								: undefined}
							value={entry.dueDay}
							oninput={e => handleNumericInput("dueDay", e)}
							class={cn(
								"h-11 w-14 shrink-0 text-sm",
								dayInputClass(Boolean(dateErrors.dueDay || dateErrors.duePrecedesIssue))
							)}
						/>
					</div>
				</div>
			</div>
			<Button
				variant="ghost"
				size="icon"
				class="text-muted-foreground pointer-fine:hover:bg-destructive/10 pointer-fine:hover:text-destructive h-11 w-11 shrink-0 touch-manipulation"
				onclick={() => session.removeInvoiceEntry(clientId, entry.id)}
				aria-label="Remove entry"
			>
				<Trash2 size={14} aria-hidden="true" />
			</Button>
		</div>

		{#if dateError || dates.dueRollsOver}
			<div>
				{@render dateNotes()}
			</div>
		{/if}

		<div class="flex items-center justify-between gap-2">
			<span class="text-ink-muted text-micro tracking-[0.12em] uppercase">Active</span>
			{@render activeSwitch("default")}
		</div>
	</div>
{/if}
