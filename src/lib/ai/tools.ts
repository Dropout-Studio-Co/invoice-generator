/**
 * Client-side tool executors — the bodies that actually carry out each tool the
 * model emits. Each runs against the SAME REST API + session/fixed stores as the
 * manual UI, and returns `{ inverse, summary }`: the inverse enables undo, the
 * summary is surfaced as a toast.
 * INVARIANT: every executor must produce a correct InverseRecord (./inverse.ts)
 * in lockstep — undo breaks silently otherwise.
 * Args are pre-validated by ./schemas.ts; `ensure*` helpers throw "… not found"
 * (mapped to friendly copy by ./errors.ts) when state has drifted. Runs in the
 * browser only — do not import from a server route. @see ./executor.ts (caller).
 */

import { api } from "$lib/api/client";
import { session } from "$lib/stores/session.svelte";
import { fixed } from "$lib/stores/fixed.svelte";
import { MONTHS } from "$lib/invoice/months";
import type {
	Client,
	Currency,
	InvoiceEntry,
	PaymentMethodKind,
	SavedPaymentMethod
} from "$lib/types";
import {
	inverseForAddInvoiceEntries,
	inverseForAddPaymentMethod,
	inverseForCreateClient,
	inverseForDeleteClient,
	inverseForPolishText,
	inverseForRemoveInvoiceEntry,
	inverseForRemovePaymentMethod,
	inverseForReorderClientPaymentMethods,
	inverseForReorderPaymentMethods,
	inverseForSetActive,
	inverseForSetSelectedClientId,
	inverseForTogglePaymentMethod,
	inverseForUpdateClient,
	inverseForUpdateFixedField,
	inverseForUpdateInvoiceEntry,
	inverseForUpdatePaymentMethodLabel,
	inverseForUpdatePaymentMethodValue,
	snapshotClient,
	snapshotPaymentMethod
} from "./inverse";
import type { InverseRecord } from "./types";
import { argSchemas, type ArgsOf } from "./schemas";

export interface ToolExecutionResult {
	inverse: InverseRecord;
	summary: string;
}

const findClient = (id: string): Client | undefined => session.clients.find((c) => c.id === id);
const findEntry = (clientId: string, entryId: string): InvoiceEntry | undefined =>
	findClient(clientId)?.invoices.find((e) => e.id === entryId);
const findMethod = (id: string): SavedPaymentMethod | undefined =>
	fixed.value.paymentMethods.find((m) => m.id === id);

const ensureClient = (id: string): Client => {
	const c = findClient(id);
	if (!c) throw new Error(`Client ${id} not found in current state.`);
	return c;
};
const ensureEntry = (clientId: string, entryId: string): InvoiceEntry => {
	const e = findEntry(clientId, entryId);
	if (!e) throw new Error(`Entry ${entryId} not found on client ${clientId}.`);
	return e;
};
const ensureMethod = (id: string): SavedPaymentMethod => {
	const m = findMethod(id);
	if (!m) throw new Error(`Payment method ${id} not found.`);
	return m;
};

/**
 * Applies a client field patch through session.updateClient, allow-listing only
 * known fields with correct types. `isActive` is stripped here — activation has a
 * separate optimistic-rollback path (session.setClientActive) and must not ride
 * along on the generic update.
 */
const fillRemainingFields = async (clientId: string, patch: Record<string, unknown>) => {
	if (Object.keys(patch).length === 0) return;
	const target = ensureClient(clientId);
	const next: Record<string, unknown> = { ...patch };
	delete next.isActive;
	if (Object.keys(next).length === 0) return;
	const mapped: Parameters<typeof session.updateClient>[1] = {};
	if (typeof next.name === "string") mapped.name = next.name;
	if (typeof next.invoicePrefix === "string") mapped.invoicePrefix = next.invoicePrefix;
	if (typeof next.phone === "string") mapped.phone = next.phone;
	if (typeof next.email === "string") mapped.email = next.email;
	if (Array.isArray(next.address)) mapped.address = next.address as string[];
	if (typeof next.serviceDescription === "string")
		mapped.serviceDescription = next.serviceDescription;
	if (typeof next.serviceAmount === "number") mapped.serviceAmount = next.serviceAmount;
	if (typeof next.serviceCurrency === "string")
		mapped.serviceCurrency = next.serviceCurrency as Currency;
	if (typeof next.year === "number") mapped.year = next.year;
	session.updateClient(target.id, mapped);
};

export const executors: {
	[K in keyof typeof argSchemas]: (args: ArgsOf<K>) => Promise<ToolExecutionResult>;
} = {
	async createClient(args) {
		const created = await api.post<Client>("/api/clients", {
			templateId: args.templateId ?? null
		});
		session.aiInjectClient(created);
		if (args.data) {
			await fillRemainingFields(created.id, args.data);
		}
		const finalName = args.data?.name ?? created.name;
		return {
			inverse: inverseForCreateClient(created.id),
			summary: `Created client ${finalName || "(unnamed)"}.`
		};
	},

	async updateClient(args) {
		const before = snapshotClient(ensureClient(args.clientId));
		const patch = args.patch;
		if (patch.isActive !== undefined && patch.isActive !== before.isActive) {
			await session.setClientActive(args.clientId, patch.isActive);
		}
		const otherFields = { ...patch };
		delete otherFields.isActive;
		if (Object.keys(otherFields).length > 0) {
			await fillRemainingFields(args.clientId, otherFields);
		}
		return {
			inverse: inverseForUpdateClient(args.clientId, before),
			summary: `Updated client ${args.clientId}.`
		};
	},

	async deleteClient(args) {
		const before = snapshotClient(ensureClient(args.clientId));
		session.removeClient(args.clientId);
		return {
			inverse: inverseForDeleteClient(before),
			summary: `Deleted client ${before.name || args.clientId}.`
		};
	},

	// Months are persisted one-by-one in calendar order (the API creates one entry per POST);
	// createdIds drives the inverse so undo deletes exactly the entries this call added.
	async addInvoiceEntries(args) {
		ensureClient(args.clientId);
		const sorted = [...args.months].sort((a, b) => MONTHS.indexOf(a) - MONTHS.indexOf(b));
		const createdIds: string[] = [];
		for (const month of sorted) {
			const created = await api.post<InvoiceEntry>(`/api/clients/${args.clientId}/entries`, {
				issueMonth: month,
				dueMonth: month
			});
			session.aiAppendEntry(args.clientId, created);
			createdIds.push(created.id);
		}
		return {
			inverse: inverseForAddInvoiceEntries(args.clientId, createdIds),
			summary: `Added ${createdIds.length} invoice entr${createdIds.length === 1 ? "y" : "ies"}.`
		};
	},

	async updateInvoiceEntry(args) {
		const before = { ...ensureEntry(args.clientId, args.entryId) };
		const patch = args.patch;
		const issueMonth = patch.issueMonth ?? patch.month;
		const dueMonth = patch.dueMonth ?? patch.month;
		if (issueMonth && issueMonth !== before.issueMonth) {
			session.updateInvoiceEntry(args.clientId, args.entryId, "issueMonth", issueMonth);
		}
		if (dueMonth && dueMonth !== before.dueMonth) {
			session.updateInvoiceEntry(args.clientId, args.entryId, "dueMonth", dueMonth);
		}
		if (patch.issueDay !== undefined && patch.issueDay !== before.issueDay) {
			session.updateInvoiceEntry(args.clientId, args.entryId, "issueDay", patch.issueDay);
		}
		if (patch.dueDay !== undefined && patch.dueDay !== before.dueDay) {
			session.updateInvoiceEntry(args.clientId, args.entryId, "dueDay", patch.dueDay);
		}
		if (patch.isActive !== undefined && patch.isActive !== before.isActive) {
			await session.setInvoiceActive(args.clientId, args.entryId, patch.isActive);
		}
		return {
			inverse: inverseForUpdateInvoiceEntry(args.clientId, args.entryId, before),
			summary: `Updated invoice entry.`
		};
	},

	async removeInvoiceEntry(args) {
		const before = { ...ensureEntry(args.clientId, args.entryId) };
		session.removeInvoiceEntry(args.clientId, args.entryId);
		return {
			inverse: inverseForRemoveInvoiceEntry(args.clientId, before),
			summary: `Removed ${before.issueMonth} invoice.`
		};
	},

	async setClientActive(args) {
		const before = ensureClient(args.clientId);
		await session.setClientActive(args.clientId, args.isActive);
		return {
			inverse: inverseForSetActive("setClientActive", { clientId: args.clientId }, before.isActive),
			summary: `Marked client ${before.name || args.clientId} ${args.isActive ? "active" : "inactive"}.`
		};
	},

	async setInvoiceActive(args) {
		const before = ensureEntry(args.clientId, args.entryId);
		await session.setInvoiceActive(args.clientId, args.entryId, args.isActive);
		return {
			inverse: inverseForSetActive(
				"setInvoiceActive",
				{ clientId: args.clientId, entryId: args.entryId },
				before.isActive
			),
			summary: `Marked ${before.issueMonth} invoice ${args.isActive ? "active" : "inactive"}.`
		};
	},

	async togglePaymentMethod(args) {
		session.togglePaymentMethod(args.clientId, args.paymentMethodId);
		return {
			inverse: inverseForTogglePaymentMethod(args.clientId, args.paymentMethodId),
			summary: `Toggled payment method on client.`
		};
	},

	async reorderClientPaymentMethods(args) {
		const before = ensureClient(args.clientId).payment.methodIds.slice();
		await api.put<void>(`/api/clients/${args.clientId}/payment-methods`, {
			methodIds: args.orderedIds
		});
		session.aiApplyPaymentOrder(args.clientId, args.orderedIds);
		return {
			inverse: inverseForReorderClientPaymentMethods(args.clientId, before),
			summary: `Reordered payment methods.`
		};
	},

	async updateFixedField(args) {
		const previous = fixed.value.from[args.field as "name" | "phone" | "email" | "address"];
		fixed.updateFrom(args.field as "name" | "phone" | "email" | "address", args.value);
		return {
			inverse: inverseForUpdateFixedField(args.field, previous),
			summary: `Updated sender ${args.field}.`
		};
	},

	async addPaymentMethod(args) {
		const newId = await fixed.addPaymentMethod(args.kind as PaymentMethodKind);
		if (!newId) throw new Error("Failed to create payment method");
		return {
			inverse: inverseForAddPaymentMethod(newId),
			summary: `Added ${args.kind} payment method.`
		};
	},

	async updatePaymentMethodValue(args) {
		const method = ensureMethod(args.paymentMethodId);
		const previous = method.values[args.field] ?? "";
		fixed.updatePaymentMethodValue(args.paymentMethodId, args.field, args.value);
		return {
			inverse: inverseForUpdatePaymentMethodValue(args.paymentMethodId, args.field, previous),
			summary: `Updated payment method value (${args.field}).`
		};
	},

	async updatePaymentMethodLabel(args) {
		const method = ensureMethod(args.paymentMethodId);
		const previousLabel = method.label;
		fixed.updatePaymentMethodLabel(args.paymentMethodId, args.label);
		return {
			inverse: inverseForUpdatePaymentMethodLabel(args.paymentMethodId, previousLabel),
			summary: `Renamed payment method.`
		};
	},

	async removePaymentMethod(args) {
		const method = ensureMethod(args.paymentMethodId);
		const snapshot = snapshotPaymentMethod(method);
		const usedBy = session.clients
			.filter((c) => c.payment.methodIds.includes(args.paymentMethodId))
			.map((c) => c.id);
		fixed.removePaymentMethod(args.paymentMethodId);
		session.purgePaymentMethodFromClients(args.paymentMethodId);
		return {
			inverse: inverseForRemovePaymentMethod(snapshot, usedBy),
			summary: `Removed payment method ${snapshot.label || snapshot.kind}.`
		};
	},

	async reorderPaymentMethods(args) {
		const before = fixed.value.paymentMethods.map((m) => m.id);
		await api.put<void>("/api/payment-methods", { orderedIds: args.orderedIds });
		fixed.aiApplyPaymentOrder(args.orderedIds);
		return {
			inverse: inverseForReorderPaymentMethods(before),
			summary: `Reordered payment methods.`
		};
	},

	async polishText(args) {
		if (args.target === "clientServiceDescription") {
			if (!args.clientId) throw new Error("polishText requires clientId for service description");
			const client = ensureClient(args.clientId);
			const previous = client.service.description;
			session.updateClient(args.clientId, { serviceDescription: args.proposedText });
			return {
				inverse: inverseForPolishText(args.target, args.clientId, undefined, previous),
				summary: `Rewrote service description for ${client.name || args.clientId}.`
			};
		}
		if (args.target === "paymentMethodLabel") {
			if (!args.paymentMethodId) throw new Error("polishText requires paymentMethodId");
			const method = ensureMethod(args.paymentMethodId);
			const previous = method.label;
			fixed.updatePaymentMethodLabel(args.paymentMethodId, args.proposedText);
			return {
				inverse: inverseForPolishText(args.target, undefined, args.paymentMethodId, previous),
				summary: `Rewrote payment method label.`
			};
		}
		const map: Record<string, keyof typeof fixed.value.from> = {
			fromName: "name",
			fromPhone: "phone",
			fromEmail: "email",
			fromAddress: "address"
		};
		const field = map[args.target];
		if (!field) throw new Error(`Unsupported polishText target: ${args.target}`);
		const previous = fixed.value.from[field];
		fixed.updateFrom(field, args.proposedText);
		return {
			inverse: inverseForPolishText(args.target, undefined, undefined, previous),
			summary: `Rewrote sender ${field}.`
		};
	},

	async setSelectedClientId(args) {
		const previous = session.selectedClientId;
		session.setSelectedClientId(args.clientId);
		return {
			inverse: inverseForSetSelectedClientId(previous),
			summary: args.clientId ? `Selected client ${args.clientId}.` : `Cleared selection.`
		};
	},

	async getAppStateSummary() {
		const lines = session.clients.map((c) => {
			const active = c.invoices.filter((e) => e.isActive).length;
			return `${c.name || "(unnamed)"}: ${active}/${c.invoices.length} active invoices`;
		});
		const methodCount = fixed.value.paymentMethods.length;
		const summary =
			lines.length === 0
				? `No clients yet. ${methodCount} payment method${methodCount === 1 ? "" : "s"} configured.`
				: `${lines.length} client${lines.length === 1 ? "" : "s"} — ${lines.join("; ")}. ${methodCount} payment method${methodCount === 1 ? "" : "s"} configured.`;
		return {
			inverse: { tool: "noop", args: {} },
			summary
		};
	}
};
