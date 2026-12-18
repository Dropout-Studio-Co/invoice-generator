<!--
	Settings — passkey management for the signed-in account. Signed-in only (the
	loader redirects guests to /login). Editorial layer from the vendored Dropout DS
	(Eyebrow/Heading/Cta) with the app's local typography recipes; dark-canonical.
-->
<script lang="ts">
	import { untrack, onMount } from "svelte";
	import { authClient } from "$lib/auth-client";
	import { ArrowLeft, Fingerprint, Trash2 } from "@lucide/svelte";
	import { Eyebrow, Heading, Cta } from "$lib/ds/signature";
	import { cn } from "$lib/utils";
	import { bodyBase, helperBase, metaBase } from "$lib/styles/typography";
	import { SettingsSection, SettingsActions } from "$lib/components/settings";
	import { isPlatformAuthenticatorAvailable, detectPlatform, biometricLabel } from "$lib/auth/biometric";
	import type { PageData } from "./$types";

	let { data }: { data: PageData } = $props();

	// ── Platform biometrics (WebAuthn) — device-accurate label + UVPAA-gated ─────────────────
	type PasskeyRow = { id: string; name?: string | null; createdAt?: string | Date | null };
	let passkeys = $state<PasskeyRow[]>([]);
	let passkeysLoading = $state(true);
	let passkeyBusy = $state(false);
	let bioSupported = $state(false);
	let passkeyError = $state<string | null>(null);

	// Device-accurate biometric name, seeded from the server platform hint (no label flash).
	const biometricName = biometricLabel(detectPlatform(untrack(() => data.platformHint)));

	// Friendly default name stored as the passkey label.
	const deviceLabel = () => biometricLabel(detectPlatform());

	const formatDate = (d: string | Date) => {
		const date = typeof d === "string" ? new Date(d) : d;
		return Number.isNaN(date.getTime())
			? ""
			: date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
	};

	const loadPasskeys = async () => {
		passkeysLoading = true;
		try {
			const res = await authClient.passkey.listUserPasskeys();
			passkeys = (res?.data ?? []) as PasskeyRow[];
		} catch {
			passkeys = [];
		} finally {
			passkeysLoading = false;
		}
	};

	onMount(async () => {
		bioSupported = await isPlatformAuthenticatorAvailable();
		if (bioSupported) loadPasskeys();
		else passkeysLoading = false;
	});

	// Always registers a platform biometric (Face ID / Touch ID; Windows Hello / Android
	// fingerprint) — `authenticatorAttachment: "platform"` excludes roaming security keys.
	const addPasskey = async () => {
		passkeyBusy = true;
		passkeyError = null;
		try {
			const res = await authClient.passkey.addPasskey({
				name: deviceLabel(),
				authenticatorAttachment: "platform"
			});
			if (res?.error) passkeyError = res.error.message || `Couldn't add ${biometricName}.`;
			else await loadPasskeys();
		} catch {
			passkeyError = "Setup was cancelled.";
		} finally {
			passkeyBusy = false;
		}
	};

	const removePasskey = async (id: string) => {
		if (!confirm(`Remove this ${biometricName}? You won't be able to sign in with it anymore.`)) return;
		passkeyBusy = true;
		passkeyError = null;
		try {
			const res = await authClient.passkey.deletePasskey({ id });
			if (res?.error) passkeyError = res.error.message || "Couldn't remove it.";
			else await loadPasskeys();
		} catch {
			passkeyError = "Couldn't remove it.";
		} finally {
			passkeyBusy = false;
		}
	};
</script>

<svelte:head>
	<title>Settings · Invoice Generator</title>
</svelte:head>

<main
	id="main"
	tabindex="-1"
	class="mx-auto flex w-full max-w-[var(--settings-max)] grow flex-col gap-10 px-[var(--content-pad)] py-10 outline-none sm:py-14"
>
	<div class="flex justify-end">
		<Cta
			href="/"
			variant="secondary"
			size="sm"
			arrow={false}
			class="w-full justify-center whitespace-nowrap sm:w-auto"
		>
			<span class="inline-flex items-center gap-2">
				<ArrowLeft class="size-4" aria-hidden="true" />
				Back to app
			</span>
		</Cta>
	</div>

	<header class="flex flex-col gap-2.5">
		<Eyebrow>Settings</Eyebrow>
		<Heading as="h1" size="title-lg" weight={600} class="lg:text-title">Settings</Heading>
		<p class={cn(bodyBase, "max-w-prose")}>Manage how you sign in to your account.</p>
	</header>

	{#if bioSupported}
		<SettingsSection
			title={biometricName}
			subtitle={"Sign in with " + biometricName + " instead of Google."}
			icon={Fingerprint}
		>
			{#if passkeysLoading}
				<p class={helperBase}>Loading…</p>
			{:else if passkeys.length === 0}
				<p class={cn(helperBase, "max-w-prose")}>
					Not set up yet. Add {biometricName} to sign in without Google.
				</p>
			{:else}
				<ul class="flex flex-col gap-2">
					{#each passkeys as pk (pk.id)}
						<li
							class="border-hair bg-ink-2/40 flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5"
						>
							<div class="flex min-w-0 items-center gap-2.5">
								<Fingerprint size={15} class="text-signal shrink-0" aria-hidden="true" />
								<div class="min-w-0">
									<p class="text-foreground truncate text-sm font-medium">
										{pk.name || biometricName}
									</p>
									{#if pk.createdAt && formatDate(pk.createdAt)}
										<p class={metaBase}>Added {formatDate(pk.createdAt)}</p>
									{/if}
								</div>
							</div>
							<button
								type="button"
								onclick={() => removePasskey(pk.id)}
								disabled={passkeyBusy}
								aria-label={"Remove " + biometricName}
								class="text-ink-muted hover:text-destructive grid size-9 shrink-0 touch-manipulation place-items-center rounded-[9px] transition-colors disabled:opacity-40 pointer-coarse:size-11"
							>
								<Trash2 size={14} aria-hidden="true" />
							</button>
						</li>
					{/each}
				</ul>
			{/if}

			{#if passkeyError}
				<p class="text-destructive text-caption text-pretty" role="alert">{passkeyError}</p>
			{/if}

			<SettingsActions>
				<Cta
					size="sm"
					variant="primary"
					arrow={false}
					disabled={passkeyBusy}
					onclick={() => addPasskey()}
					class="w-full justify-center whitespace-nowrap sm:w-auto"
				>
					<span class="inline-flex items-center gap-2">
						<Fingerprint size={14} aria-hidden="true" />
						Set up {biometricName}
					</span>
				</Cta>
			</SettingsActions>
		</SettingsSection>
	{/if}
</main>
