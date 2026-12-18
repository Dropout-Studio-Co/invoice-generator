import { describe, expect, it, vi } from "vitest";
import type { Database } from "./db";
import { importGuestSnapshot, type GuestImportSnapshot } from "./repositories/import";
import { invoiceEntries } from "./schema";

interface CapturedInsert {
	table: unknown;
	values: Record<string, unknown>;
}

describe("importGuestSnapshot invoice entries", () => {
	it("upgrades legacy month entries and preserves separate issue/due months", async () => {
		const captured: CapturedInsert[] = [];
		const batch = vi.fn(async () => undefined);
		const db = {
			insert: (table: unknown) => ({
				values: (values: Record<string, unknown>) => {
					captured.push({ table, values });
					return {};
				}
			}),
			batch
		} as unknown as Database;

		const snapshot = {
			fixed: null,
			session: {
				clients: [
					{
						id: "guest-client",
						name: "Legacy Client",
						invoicePrefix: "LEG",
						phone: "",
						email: "",
						address: [""],
						service: { description: "Retainer", amount: 100, currency: "BDT" },
						payment: { methodIds: [] },
						year: 2026,
						isActive: true,
						invoices: [
							{
								id: "legacy-entry",
								month: "May",
								issueDay: "05",
								dueDay: "12",
								isActive: true
							},
							{
								id: "new-entry",
								issueMonth: "December",
								dueMonth: "January",
								issueDay: "20",
								dueDay: "05",
								isActive: true
							}
						]
					}
				],
				selectedClientId: null,
				expandedClients: {}
			}
		} as unknown as GuestImportSnapshot;

		await importGuestSnapshot(db, "user-1", snapshot);
		expect(batch).toHaveBeenCalledTimes(1);

		const entries = captured
			.filter((item) => item.table === invoiceEntries)
			.map((item) => item.values);
		expect(entries).toHaveLength(2);
		expect(entries[0]).toMatchObject({
			issueMonth: "May",
			dueMonth: "May",
			issueDay: "05",
			dueDay: "12",
			isActive: true
		});
		expect(entries[1]).toMatchObject({
			issueMonth: "December",
			dueMonth: "January",
			issueDay: "20",
			dueDay: "05",
			isActive: true
		});
	});
});
