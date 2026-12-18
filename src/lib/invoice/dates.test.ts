import { describe, expect, it } from "vitest";
import {
	daysInMonth,
	getEntryDateError,
	getEntryDateErrors,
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

describe("daysInMonth", () => {
	it("handles 30/31-day months and Gregorian leap years", () => {
		expect(daysInMonth("January", 2026)).toBe(31);
		expect(daysInMonth("April", 2026)).toBe(30);
		expect(daysInMonth("February", 2026)).toBe(28);
		expect(daysInMonth("February", 2024)).toBe(29);
		expect(daysInMonth("February", 2000)).toBe(29);
		expect(daysInMonth("February", 1900)).toBe(28);
	});
});

describe("getEntryDateErrors", () => {
	const base = { issueMonth: "May" as const, dueMonth: "June" as const };

	it("accepts valid month-specific days and leap-day due dates", () => {
		expect(
			getEntryDateErrors(
				{ ...base, issueMonth: "January", dueMonth: "February", issueDay: "31", dueDay: "29" },
				2024
			)
		).toEqual({ issueDay: null, dueDay: null, duePrecedesIssue: null });
		expect(getEntryDateErrors({ ...base, issueDay: "05", dueDay: "30" }, 2026)).toEqual({
			issueDay: null,
			dueDay: null,
			duePrecedesIssue: null
		});
	});

	it("rejects out-of-range and partial days with field-specific messages", () => {
		const badIssue = getEntryDateErrors(
			{ ...base, issueMonth: "February", issueDay: "30", dueDay: "07" },
			2026
		);
		expect(badIssue.issueDay).toBe("Issue day must be between 01 and 28.");
		expect(badIssue.dueDay).toBeNull();

		const badDue = getEntryDateErrors(
			{ ...base, issueMonth: "May", dueMonth: "April", issueDay: "05", dueDay: "31" },
			2026
		);
		expect(badDue.issueDay).toBeNull();
		expect(badDue.dueDay).toBe("Due day must be between 01 and 30.");

		const partial = getEntryDateErrors(
			{ ...base, issueMonth: "May", dueMonth: "June", issueDay: "", dueDay: "7" },
			2026
		);
		expect(partial.issueDay).toBe("Issue day must be between 01 and 31.");
		expect(partial.dueDay).toBeNull();
	});

	it("flags same-month due-before-issue only when both days are valid", () => {
		const reversed = getEntryDateErrors(
			{ issueMonth: "May", dueMonth: "May", issueDay: "20", dueDay: "05" },
			2026
		);
		expect(reversed.duePrecedesIssue).toBe("Due date is before issue date.");

		const invalidAndReversed = getEntryDateErrors(
			{ issueMonth: "April", dueMonth: "April", issueDay: "31", dueDay: "05" },
			2026
		);
		expect(invalidAndReversed.issueDay).toBe("Issue day must be between 01 and 30.");
		expect(invalidAndReversed.duePrecedesIssue).toBeNull();
	});

	it("treats an earlier due month as a valid next-year rollover", () => {
		expect(
			getEntryDateErrors(
				{ issueMonth: "December", dueMonth: "January", issueDay: "31", dueDay: "31" },
				2026
			)
		).toEqual({ issueDay: null, dueDay: null, duePrecedesIssue: null });
	});
});

describe("getEntryDateError", () => {
	it("returns the first error or null for a valid entry", () => {
		expect(
			getEntryDateError({ issueMonth: "May", dueMonth: "June", issueDay: "05", dueDay: "12" }, 2026)
		).toBeNull();
		expect(
			getEntryDateError({ issueMonth: "May", dueMonth: "May", issueDay: "20", dueDay: "05" }, 2026)
		).toBe("Due date is before issue date.");
	});
});
