import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "./db";

const mocks = vi.hoisted(() => ({
	updateInvoiceEntry: vi.fn(async () => true),
	entryRow: { id: "entry-1" } as { id: string } | undefined
}));

vi.mock("./repositories/clients", () => ({
	deleteClient: vi.fn(),
	deleteInvoiceEntry: vi.fn(),
	listClientsByUser: vi.fn(),
	setClientPaymentMethods: vi.fn(),
	updateClient: vi.fn(),
	updateInvoiceEntry: mocks.updateInvoiceEntry
}));

vi.mock("./repositories/payment-methods", () => ({
	createPaymentMethod: vi.fn(),
	deletePaymentMethod: vi.fn(),
	listMethodsByUser: vi.fn(),
	reorderPaymentMethods: vi.fn(),
	updatePaymentMethod: vi.fn()
}));

vi.mock("./repositories/fixed", () => ({
	setSelectedClientId: vi.fn(),
	upsertFrom: vi.fn()
}));

import { inverseForUpdateInvoiceEntry } from "$lib/ai/inverse";
import { applyInverse, validateInverse } from "./ai-undo";

const db = {
	select: () => ({
		from: () => ({
			where: () => ({
				get: async () => mocks.entryRow
			})
		})
	})
} as unknown as Database;

const snapshot = {
	id: "entry-1",
	issueMonth: "May",
	dueMonth: "June",
	issueDay: "05",
	dueDay: "12",
	isActive: true
} as const;

describe("updateInvoiceEntry undo", () => {
	beforeEach(() => {
		mocks.entryRow = { id: "entry-1" };
		mocks.updateInvoiceEntry.mockClear();
	});

	it("validates and applies an updateInvoiceEntry inverse patch", async () => {
		const inverse = inverseForUpdateInvoiceEntry("client-1", "entry-1", snapshot);
		expect(validateInverse(inverse)).toBe(true);
		await applyInverse(db, "user-1", inverse);
		expect(mocks.updateInvoiceEntry).toHaveBeenCalledWith(db, "user-1", "client-1", "entry-1", {
			issueMonth: "May",
			dueMonth: "June",
			issueDay: "05",
			dueDay: "12",
			isActive: true
		});
	});

	it("maps legacy month patches to both month fields during undo", async () => {
		await applyInverse(db, "user-1", {
			tool: "updateInvoiceEntry",
			args: {
				clientId: "client-1",
				entryId: "entry-1",
				patch: { month: "August" }
			}
		});
		expect(mocks.updateInvoiceEntry).toHaveBeenCalledWith(db, "user-1", "client-1", "entry-1", {
			issueMonth: "August",
			dueMonth: "August",
			issueDay: undefined,
			dueDay: undefined,
			isActive: undefined
		});
	});
});
