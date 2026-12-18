<!--
	Owns the bulk-generation flow: renders each active invoice to a PDF Blob sequentially,
	then lists the results grouped by client with per-group (directory picker / sequential)
	and all-at-once (ZIP) download actions.
-->
<script lang="ts">
	import { buildInvoiceHtml, getFileName, getInvoiceId } from "$lib/invoice/builder";
	import { getGeneratableInvoices } from "$lib/invoice/active";
	import { getEntryDateError } from "$lib/invoice/dates";
	import { generatePdf } from "$lib/pdf/generator";
	import { downloadGroups, isUserAbort, type DownloadGroup } from "$lib/pdf/sequential-download";
	import { downloadInvoicesZip } from "$lib/pdf/zip";
	import { fixed } from "$lib/stores/fixed.svelte";
	import { session } from "$lib/stores/session.svelte";
	import type { GeneratedInvoice } from "$lib/types";
	import { cn } from "$lib/utils";
	import Button from "$lib/components/ui/button.svelte";
	import { Card, CardContent, CardHeader, CardTitle } from "$lib/components/ui/card";
	import { Progress } from "$lib/components/ui/progress";
	import * as Table from "$lib/components/ui/table";
	import { reveal } from "$lib/motion";
	import { AlertCircle, Download, FileDown, FolderDown, Loader2, RotateCcw, TriangleAlert } from "@lucide/svelte";

	interface ClientGroup {
		clientId: string;
		clientName: string;
		year: number;
		folderName: string;
		invoices: GeneratedInvoice[];
	}

	let progress = $state(0);
	let busyClientId = $state<string | null>(null);
	let busyAll = $state(false);

	const totalCount = $derived(session.totalInvoiceCount);
	const generatableCount = $derived(session.generatableInvoiceCount);
	const invalidDateCount = $derived(
		getGeneratableInvoices(session.clients).filter(
			({ client, entry }) => getEntryDateError(entry, client.year) !== null
		).length
	);
	const canGenerate = $derived(
		session.clients.length > 0 &&
			generatableCount > 0 &&
			invalidDateCount === 0 &&
			session.allClientsValid &&
			session.generationState !== "generating"
	);

	// Groups generated invoices by client while preserving first-seen order; multi-invoice
	// clients become a named subfolder on download. busyClientId/busyAll gate concurrent downloads.
	const clientGroups = $derived.by((): ClientGroup[] => {
		const groups: ClientGroup[] = [];
		const indexById: Record<string, number> = {};
		for (const invoice of session.generatedInvoices) {
			const existingIndex = indexById[invoice.clientId];
			if (existingIndex !== undefined) {
				groups[existingIndex].invoices.push(invoice);
				continue;
			}
			indexById[invoice.clientId] = groups.length;
			groups.push({
				clientId: invoice.clientId,
				clientName: invoice.clientName,
				year: invoice.year,
				folderName: `${invoice.clientName}-${invoice.year}-Invoices`,
				invoices: [invoice]
			});
		}
		return groups;
	});

	const notifySuccess = async (message: string, description?: string) => {
		const { toast } = await import("svelte-sonner");
		toast.success(message, description ? { description } : undefined);
	};
	const notifyError = async (message: string, description?: string) => {
		const { toast } = await import("svelte-sonner");
		toast.error(message, description ? { description } : undefined);
	};

	// Queue comes only from getGeneratableInvoices (active client AND active entry) —
	// never raw session.clients. The for...of loop is intentionally sequential and blocking:
	// html2canvas paints synchronously, so parallelising would thrash the single hidden iframe.
	const generateAll = async () => {
		const queue = getGeneratableInvoices(session.clients);
		if (queue.length === 0) {
			await notifyError(
				"Nothing to generate",
				"All clients or invoices are inactive. Toggle at least one to generate."
			);
			return;
		}
		if (invalidDateCount > 0) {
			await notifyError("Fix invoice dates", "Some active invoices have invalid issue or due dates.");
			return;
		}

		session.setGenerating();
		progress = 0;

		const results: GeneratedInvoice[] = [];
		let completed = 0;

		for (const { client, entry } of queue) {
			try {
				const html = buildInvoiceHtml(client, entry, fixed.value);
				const pdfBlob = await generatePdf(html);
				results.push({
					clientId: client.id,
					clientName: client.name || "client",
					fileName: getFileName(client, entry),
					invoiceId: getInvoiceId(client, entry),
					year: client.year,
					pdfBlob
				});
				completed++;
				progress = Math.round((completed / queue.length) * 100);
			} catch (err) {
				const message = err instanceof Error ? err.message : "Generation failed";
				session.setError(message);
				await notifyError("Generation failed", message);
				return;
			}
		}

		session.setGenerated(results);
		await notifySuccess(
			"Invoices generated",
			`${results.length} PDF${results.length !== 1 ? "s" : ""} ready to download.`
		);
	};

	const toDownloadGroup = (group: ClientGroup): DownloadGroup => ({
		folderName: group.folderName,
		invoices: group.invoices
	});

	const pluraliseFiles = (count: number) => `${count} file${count !== 1 ? "s" : ""}`;

	const describeOutcome = (
		result: { usedDirectoryPicker: boolean; fellBackToSequential: boolean; fileCount: number },
		singleFileName: string | null
	): string => {
		if (result.usedDirectoryPicker) {
			return `${pluraliseFiles(result.fileCount)} saved to selected folder.`;
		}
		if (result.fellBackToSequential) {
			return `Folder picker unavailable. ${pluraliseFiles(result.fileCount)} sent to your downloads folder.`;
		}
		if (singleFileName && result.fileCount === 1) return singleFileName;
		return `${pluraliseFiles(result.fileCount)} sent to your downloads folder.`;
	};

	const downloadGroup = async (group: ClientGroup) => {
		if (busyClientId || busyAll) return;
		busyClientId = group.clientId;
		try {
			const result = await downloadGroups([toDownloadGroup(group)]);
			if (result.cancelled) return;
			const singleName = group.invoices.length === 1 ? group.invoices[0].fileName : null;
			await notifySuccess("Download started", describeOutcome(result, singleName));
		} catch (err) {
			if (isUserAbort(err)) return;
			await notifyError(
				"Download failed",
				err instanceof Error ? err.message : "Could not save to the selected folder."
			);
		} finally {
			busyClientId = null;
		}
	};

	const downloadAll = async () => {
		if (busyAll || busyClientId) return;
		if (clientGroups.length === 0) return;
		busyAll = true;
		try {
			const result = await downloadInvoicesZip(clientGroups.map(toDownloadGroup));
			if (result.fileCount === 0) return;
			await notifySuccess(
				"Download started",
				`${pluraliseFiles(result.fileCount)} packaged into ${result.zipFileName}.`
			);
		} catch (err) {
			await notifyError(
				"Download failed",
				err instanceof Error ? err.message : "Could not package invoices into a ZIP archive."
			);
		} finally {
			busyAll = false;
		}
	};
</script>

<Card>
	<CardHeader class="border-border border-b">
		<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<CardTitle class="text-base font-semibold text-balance">Generation</CardTitle>
				<div class="text-muted-foreground mt-1 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
					<span class="whitespace-nowrap">
						{session.clients.length} client{session.clients.length !== 1 ? "s" : ""}
					</span>
					{#if generatableCount === totalCount}
						<span aria-hidden="true">·</span>
						<span class="whitespace-nowrap">{totalCount} invoice{totalCount !== 1 ? "s" : ""}</span>
					{:else}
						<span
							class="border-status-active-border bg-status-active-bg text-status-active-foreground status-transition text-micro inline-flex items-center gap-1 rounded-full border px-1.5 py-px font-medium tracking-wide whitespace-nowrap uppercase"
						>
							<span
								class="bg-status-active status-dot-pulse inline-block size-1.5 rounded-full"
								aria-hidden="true"
							></span>
							{generatableCount} active
						</span>
						<span
							class="border-status-inactive-border bg-status-inactive-bg text-status-inactive-foreground status-transition text-micro inline-flex items-center gap-1 rounded-full border px-1.5 py-px font-medium tracking-wide whitespace-nowrap uppercase"
						>
							<span class="bg-status-inactive inline-block size-1.5 rounded-full" aria-hidden="true"
							></span>
							{totalCount - generatableCount} inactive
						</span>
					{/if}
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				{#if session.generationState === "done"}
					<Button
						class={cn(
							"bg-signal text-background pointer-fine:hover:bg-signal/90 w-full touch-manipulation rounded-full whitespace-nowrap sm:w-auto",
							busyAll && "cursor-wait"
						)}
						onclick={downloadAll}
						disabled={busyAll || busyClientId !== null || clientGroups.length === 0}
						aria-label="Download all generated invoices"
					>
						{#if busyAll}
							<Loader2 size={14} class="animate-spin" aria-hidden="true" />
							Preparing
						{:else}
							<FolderDown size={14} aria-hidden="true" />
							Download all
						{/if}
					</Button>
					<Button
						variant="outline"
						class="w-full touch-manipulation rounded-full whitespace-nowrap sm:w-auto"
						onclick={session.resetGeneration}
						disabled={busyAll}
					>
						<RotateCcw size={14} aria-hidden="true" />
						Reset
					</Button>
				{:else if session.generationState === "error"}
					<Button
						class="bg-signal text-background pointer-fine:hover:bg-signal/90 w-full touch-manipulation rounded-full whitespace-nowrap sm:w-auto"
						onclick={generateAll}
					>
						<RotateCcw size={14} aria-hidden="true" />
						Retry
					</Button>
				{:else}
					<Button
						class={cn(
							"bg-signal text-background pointer-fine:hover:bg-signal/90 w-full touch-manipulation rounded-full whitespace-nowrap sm:w-auto",
							session.generationState === "generating" && "cursor-wait"
						)}
						onclick={generateAll}
						disabled={!canGenerate || session.generationState === "generating"}
					>
						{#if session.generationState === "generating"}
							<Loader2 size={14} class="animate-spin" aria-hidden="true" />
							Generating
						{:else}
							<FileDown size={14} aria-hidden="true" />
							Generate{generatableCount > 0 ? ` (${generatableCount})` : ""}
						{/if}
					</Button>
				{/if}
			</div>
		</div>
	</CardHeader>
	<CardContent class="space-y-4">
		{#if session.generationState === "generating"}
			<div class="space-y-2" aria-live="polite">
				<div class="text-muted-foreground flex justify-between text-xs tabular-nums">
					<span class="whitespace-nowrap">Rendering PDFs sequentially</span>
					<span class="whitespace-nowrap">{progress}%</span>
				</div>
				<Progress value={progress} class="h-1.5" />
			</div>
		{/if}

		{#if session.generationState === "error" && session.generationError}
			<div class="text-destructive flex items-center gap-2 text-xs" role="alert">
				<AlertCircle size={13} class="shrink-0" aria-hidden="true" />
				<span class="text-pretty">{session.generationError}</span>
			</div>
		{:else if session.clients.length > 0 && !session.allClientsValid && session.generationState === "idle"}
			<div class="text-muted-foreground flex items-center gap-2 text-xs">
				<TriangleAlert size={13} class="shrink-0" aria-hidden="true" />
				<span class="text-pretty">Every client needs a name and invoice prefix before generation.</span>
			</div>
		{:else if invalidDateCount > 0 && session.generationState === "idle"}
			<div
				class="border-status-inactive-border bg-status-inactive-bg text-status-inactive-foreground status-transition flex items-start gap-2 rounded-md border px-3 py-2 text-xs"
				role="status"
			>
				<TriangleAlert size={14} class="mt-px shrink-0" aria-hidden="true" />
				<div class="space-y-0.5">
					<p class="font-medium text-balance">Fix invoice dates before generating</p>
					<p class="text-pretty opacity-90">
						{invalidDateCount} active invoice{invalidDateCount === 1 ? "" : "s"}
						{invalidDateCount === 1 ? "has" : "have"} an invalid issue or due date.
					</p>
				</div>
			</div>
		{:else if totalCount > 0 && generatableCount === 0 && session.generationState === "idle"}
			<div
				class="border-status-inactive-border bg-status-inactive-bg text-status-inactive-foreground status-transition flex items-start gap-2 rounded-md border px-3 py-2 text-xs"
				role="status"
			>
				<TriangleAlert size={14} class="mt-px shrink-0" aria-hidden="true" />
				<div class="space-y-0.5">
					<p class="font-medium text-balance">Nothing to generate</p>
					<p class="text-pretty opacity-90">
						All clients or invoices are inactive. Toggle at least one to generate.
					</p>
				</div>
			</div>
		{:else if session.generationState === "idle"}
			<p class="text-muted-foreground text-xs text-pretty">
				Add at least one valid client and invoice entry to generate PDFs.
			</p>
		{/if}

		{#if session.generationState === "done" && clientGroups.length > 0}
			<div class="border-border overflow-x-auto rounded-lg border" use:reveal>
				<Table.Root>
					<Table.Header>
						<Table.Row class="border-border pointer-fine:hover:bg-transparent">
							<Table.Head
								class="bg-card text-caption sticky left-0 z-10 h-9 pl-3 tracking-wider whitespace-nowrap uppercase"
							>
								Client
							</Table.Head>
							<Table.Head class="text-caption h-9 tracking-wider whitespace-nowrap uppercase">
								Invoices
							</Table.Head>
							<Table.Head
								class="text-caption hidden h-9 tracking-wider whitespace-nowrap uppercase sm:table-cell"
							>
								Year
							</Table.Head>
							<Table.Head class="h-9 w-28 pr-3"></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each clientGroups as group (group.clientId)}
							{@const isBusy = busyClientId === group.clientId}
							{@const isSingle = group.invoices.length === 1}
							<Table.Row class="border-border pointer-fine:hover:bg-transparent">
								<Table.Cell
									class="bg-card sticky left-0 z-10 py-2 pl-3 text-xs font-medium wrap-break-word"
								>
									{group.clientName}
								</Table.Cell>
								<Table.Cell class="text-muted-foreground py-2 text-xs tabular-nums">
									{group.invoices.length}
								</Table.Cell>
								<Table.Cell
									class="text-muted-foreground hidden py-2 text-xs tabular-nums sm:table-cell"
								>
									{group.year}
								</Table.Cell>
								<Table.Cell class="py-2 pr-3 text-right">
									<Button
										size="sm"
										class={cn(
											"bg-signal text-background pointer-fine:hover:bg-signal/90 w-full touch-manipulation rounded-full whitespace-nowrap sm:w-auto",
											isBusy && "cursor-wait"
										)}
										onclick={() => downloadGroup(group)}
										disabled={isBusy || busyAll}
										aria-label={isSingle
											? `Download ${group.invoices[0].fileName}`
											: `Download ${group.invoices.length} invoices for ${group.clientName}`}
									>
										{#if isBusy}
											<Loader2 size={12} class="animate-spin" aria-hidden="true" />
										{:else}
											<Download size={12} aria-hidden="true" />
										{/if}
										<span>{isSingle ? "PDF" : "Folder"}</span>
									</Button>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</CardContent>
</Card>
