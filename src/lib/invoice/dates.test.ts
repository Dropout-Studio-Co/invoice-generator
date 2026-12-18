import { describe, expect, it } from "vitest";
import {
	nextMonth,
	normalizeEntryMonths,
	resolveEntryDates,
	resolveNewEntryMonths
} from "$lib/invoice/dates";

describe("calendar month helpers", () => {
	it("wraps December back to January", () => {
		expect(nextMonth("December")).toBe("January");
		expect(nextMonth("January")).toBe("February");
	});
});

describe("normalizeEntryMonths", () => {
	it("upgrades legacy single-month entries to matching issue/due months", () => {
		expect(normalizeEntryMonths({ month: "May" })).toEqual({
			issueMonth: "May",
			dueMonth: "May"
		});
	});

	it("prefers explicit issueMonth/dueMonth and falls back safely", () => {
		expect(
			normalizeEntryMonths({ issueMonth: "December", dueMonth: "January", month: "May" })
		).toEqual({ issueMonth: "December", dueMonth: "January" });
		expect(normalizeEntryMonths({})).toEqual({
			issueMonth: "January",
			dueMonth: "January"
		});
	});
});

describe("resolveNewEntryMonths", () => {
	it("defaults the first entry to January both months", () => {
		expect(resolveNewEntryMonths(null)).toEqual({
			issueMonth: "January",
			dueMonth: "January"
		});
	});

	it("advances both months from the last entry while preserving their gap", () => {
		expect(resolveNewEntryMonths({ issueMonth: "May", dueMonth: "June" })).toEqual({
			issueMonth: "June",
			dueMonth: "July"
		});
		expect(resolveNewEntryMonths({ issueMonth: "December", dueMonth: "January" })).toEqual({
			issueMonth: "January",
			dueMonth: "February"
		});
	});

	it("lets explicit issueMonth default dueMonth to match, while legacy month sets both", () => {
		expect(resolveNewEntryMonths(null, { issueMonth: "March" })).toEqual({
			issueMonth: "March",
			dueMonth: "March"
		});
		expect(resolveNewEntryMonths(null, { month: "March" })).toEqual({
			issueMonth: "March",
			dueMonth: "March"
		});
		expect(resolveNewEntryMonths(null, { issueMonth: "March", dueMonth: "June" })).toEqual({
			issueMonth: "March",
			dueMonth: "June"
		});
	});
});

describe("resolveEntryDates", () => {
	it("keeps both dates in the client year when due month is same or later", () => {
		expect(
			resolveEntryDates({ issueMonth: "May", dueMonth: "May", issueDay: "01", dueDay: "07" }, 2026)
		).toEqual({
			issue: { month: "May", day: "01", year: 2026 },
			due: { month: "May", day: "07", year: 2026 },
			dueRollsOver: false,
			duePrecedesIssue: false
		});
	});

	it("rolls the due year forward when the due month precedes the issue month", () => {
		const resolved = resolveEntryDates(
			{ issueMonth: "December", dueMonth: "January", issueDay: "20", dueDay: "05" },
			2026
		);
		expect(resolved.issue).toEqual({ month: "December", day: "20", year: 2026 });
		expect(resolved.due).toEqual({ month: "January", day: "05", year: 2027 });
		expect(resolved.dueRollsOver).toBe(true);
		expect(resolved.duePrecedesIssue).toBe(false);
	});

	it("flags a same-month due day before the issue day without rolling the year", () => {
		const resolved = resolveEntryDates(
			{ issueMonth: "May", dueMonth: "May", issueDay: "20", dueDay: "05" },
			2026
		);
		expect(resolved.due.year).toBe(2026);
		expect(resolved.duePrecedesIssue).toBe(true);
	});

	it("ignores incomplete or out-of-range day input when flagging order", () => {
		expect(
			resolveEntryDates({ issueMonth: "May", dueMonth: "May", issueDay: "", dueDay: "05" }, 2026)
				.duePrecedesIssue
		).toBe(false);
		expect(
			resolveEntryDates({ issueMonth: "May", dueMonth: "May", issueDay: "99", dueDay: "05" }, 2026)
				.duePrecedesIssue
		).toBe(false);
	});
});
