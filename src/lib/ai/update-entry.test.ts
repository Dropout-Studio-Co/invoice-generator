import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InvoiceEntry } from "$lib/types";

const mocks = vi.hoisted(() => ({
	clients: [] as Array<{ id: string; invoices: InvoiceEntry[] }>,
	updateInvoiceEntry: vi.fn(),
	setInvoiceActive: vi.fn(async () => undefined)
}));

vi.mock("$lib/api/client", () => ({ api: {} }));
vi.mock("$lib/stores/fixed.svelte", () => ({ fixed: { value: { paymentMethods: [] } } }));
vi.mock("$lib/stores/session.svelte", () => ({
	session: {
		get clients() {
			return mocks.clients;
		},
		updateInvoiceEntry: mocks.updateInvoiceEntry,
		setInvoiceActive: mocks.setInvoiceActive
	}
}));

import { inverseForUpdateInvoiceEntry } from "./inverse";
import { argSchemas } from "./schemas";
import { executors } from "./tools";

const entry: InvoiceEntry = {
	id: "entry-1",
	issueMonth: "May",
	dueMonth: "June",
	issueDay: "05",
	dueDay: "12",
	isActive: true
};

describe("updateInvoiceEntry AI schema", () => {
	it("accepts independent months, day fields, and the legacy month alias", () => {
		expect(
			argSchemas.updateInvoiceEntry.safeParse({
				clientId: "client-1",
				entryId: "entry-1",
				patch: { issueMonth: "December", dueMonth: "January", issueDay: "20", dueDay: "05" }
			}).success
		).toBe(true);
		expect(
			argSchemas.updateInvoiceEntry.safeParse({
				clientId: "client-1",
				entryId: "entry-1",
				patch: { month: "August" }
			}).success
		).toBe(true);
	});

	it("rejects invalid months, malformed days, and empty patches", () => {
		expect(
			argSchemas.updateInvoiceEntry.safeParse({
				clientId: "client-1",
				entryId: "entry-1",
				patch: { issueMonth: "Jan" }
			}).success
		).toBe(false);
		expect(
			argSchemas.updateInvoiceEntry.safeParse({
				clientId: "client-1",
				entryId: "entry-1",
				patch: { issueDay: "123" }
			}).success
		).toBe(false);
		expect(
			argSchemas.updateInvoiceEntry.safeParse({
				clientId: "client-1",
				entryId: "entry-1",
				patch: {}
			}).success
		).toBe(false);
	});
});

describe("updateInvoiceEntry inverse builder", () => {
	it("captures both month fields in the undo patch", () => {
		expect(inverseForUpdateInvoiceEntry("client-1", entry.id, entry)).toEqual({
			tool: "updateInvoiceEntry",
			args: {
				clientId: "client-1",
				entryId: "entry-1",
				patch: {
					issueMonth: "May",
					dueMonth: "June",
					issueDay: "05",
					dueDay: "12",
					isActive: true
				}
			},
			snapshot: entry
		});
	});
});

describe("updateInvoiceEntry executor", () => {
	beforeEach(() => {
		mocks.clients = [{ id: "client-1", invoices: [{ ...entry }] }];
		mocks.updateInvoiceEntry.mockClear();
		mocks.setInvoiceActive.mockClear();
	});

	it("persists changed issue/due months independently", async () => {
		await executors.updateInvoiceEntry({
			clientId: "client-1",
			entryId: "entry-1",
			patch: { issueMonth: "December", dueMonth: "January" }
		});
		expect(mocks.updateInvoiceEntry.mock.calls).toEqual([
			["client-1", "entry-1", "issueMonth", "December"],
			["client-1", "entry-1", "dueMonth", "January"]
		]);
		expect(mocks.setInvoiceActive).not.toHaveBeenCalled();
	});

	it("maps the legacy month alias to both months", async () => {
		await executors.updateInvoiceEntry({
			clientId: "client-1",
			entryId: "entry-1",
			patch: { month: "August" }
		});
		expect(mocks.updateInvoiceEntry.mock.calls).toEqual([
			["client-1", "entry-1", "issueMonth", "August"],
			["client-1", "entry-1", "dueMonth", "August"]
		]);
	});

	it("updates days and active state without touching unchanged months", async () => {
		await executors.updateInvoiceEntry({
			clientId: "client-1",
			entryId: "entry-1",
			patch: { issueDay: "01", dueDay: "20", isActive: false }
		});
		expect(mocks.updateInvoiceEntry.mock.calls).toEqual([
			["client-1", "entry-1", "issueDay", "01"],
			["client-1", "entry-1", "dueDay", "20"]
		]);
		expect(mocks.setInvoiceActive).toHaveBeenCalledWith("client-1", "entry-1", false);
	});
});
