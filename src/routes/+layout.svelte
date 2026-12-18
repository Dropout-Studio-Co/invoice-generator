<!--
	Root layout. Owns the global app shell and cross-route View Transitions.
-->
<script lang="ts">
	import "../app.css";
	import type { Snippet } from "svelte";
	import { onNavigate } from "$app/navigation";
	import { handleViewTransition } from "$lib/motion";
	import { Footer } from "$lib/components/ui/footer";

	let { children }: { children: Snippet } = $props();

	// Wires cross-route View Transitions; no-ops when the API is unavailable or motion is reduced.
	onNavigate(handleViewTransition);
</script>

<svelte:head>
	<title>Invoice Generator</title>
	<meta name="description" content="Client-side batch invoice PDF generator for recurring billing." />
</svelte:head>

<div class="flex min-h-dvh flex-col">
	<a
		href="#main"
		class="focus:bg-card focus:text-foreground focus:outline-signal sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:inline-flex focus:items-center focus:rounded-xl focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:shadow-lg focus:outline-2 focus:outline-offset-2"
	>
		Skip to content
	</a>
	<div class="flex grow flex-col">
		{@render children()}
	</div>
	<Footer />
</div>
