/**
 * Calendar-month helpers for invoice dates. An InvoiceEntry stores its issue
 * month and due month independently; the client owns the invoice year.
 *
 * Year rollover rule: when the due month falls earlier in the calendar than the
 * issue month (e.g. December issue → January due), the due date resolves to the
 * FOLLOWING year while the invoice year (and ID / filename) stays the issue year.
 * A same-month due day before the issue day is surfaced as `duePrecedesIssue`
 * rather than silently rolling the due date a year forward.
 */
import type { InvoiceEntry, MonthName } from "$lib/types";
import { MONTHS } from "./months";

export interface EntryMonthInput {
	issueMonth?: unknown;
	dueMonth?: unknown;
	/** Legacy single-month shape (data saved before separate month pickers). */
	month?: unknown;
}

const isMonthName = (value: unknown): value is MonthName =>
	typeof value === "string" && (MONTHS as string[]).includes(value);

/**
 * Normalizes a persisted/imported entry's month fields. New `issueMonth`/`dueMonth`
 * win when present; legacy `month` fills both (and only `issueMonth` if a newer
 * `dueMonth` is already present). Missing/invalid values fall back to January.
 */
export const normalizeEntryMonths = (
	input: EntryMonthInput
): { issueMonth: MonthName; dueMonth: MonthName } => {
	const legacy = isMonthName(input.month) ? input.month : undefined;
	const issueMonth = isMonthName(input.issueMonth) ? input.issueMonth : (legacy ?? "January");
	const dueMonth = isMonthName(input.dueMonth) ? input.dueMonth : issueMonth;
	return { issueMonth, dueMonth };
};

export const nextMonth = (month: MonthName): MonthName =>
	MONTHS[(MONTHS.indexOf(month) + 1) % MONTHS.length];

/**
 * Resolves the month pair for a newly-added invoice entry.
 * - Explicit `issueMonth`/`dueMonth` win; legacy `month` sets both.
 * - With no explicit month, the issue month follows the last entry's issue month
 *   and the due month follows the last entry's due month (preserving any gap).
 * - The first entry defaults to January/January.
 */
export const resolveNewEntryMonths = (
	last: Pick<InvoiceEntry, "issueMonth" | "dueMonth"> | null | undefined,
	input: EntryMonthInput = {}
): { issueMonth: MonthName; dueMonth: MonthName } => {
	const explicitIssue = isMonthName(input.issueMonth) ? input.issueMonth : undefined;
	const legacy = isMonthName(input.month) ? input.month : undefined;
	const explicitDue = isMonthName(input.dueMonth) ? input.dueMonth : undefined;

	const issueMonth = explicitIssue ?? legacy ?? (last ? nextMonth(last.issueMonth) : "January");

	let dueMonth: MonthName;
	if (explicitDue) dueMonth = explicitDue;
	else if (explicitIssue) dueMonth = explicitIssue;
	else if (legacy) dueMonth = legacy;
	else if (last) dueMonth = nextMonth(last.dueMonth);
	else dueMonth = issueMonth;

	return { issueMonth, dueMonth };
};

const dayNumber = (day: string): number | null => {
	if (!/^\d{1,2}$/.test(day)) return null;
	const n = Number(day);
	return n >= 1 && n <= 31 ? n : null;
};

export interface ResolvedInvoiceDates {
	issue: { month: MonthName; day: string; year: number };
	due: { month: MonthName; day: string; year: number };
	/** True when the due month is earlier than the issue month and therefore lands next year. */
	dueRollsOver: boolean;
	/** True when both dates are in the same month and the due day is before the issue day. */
	duePrecedesIssue: boolean;
}

/** Resolves concrete issue/due dates (including the due-year rollover) for display and export. */
export const resolveEntryDates = (
	entry: Pick<InvoiceEntry, "issueMonth" | "dueMonth" | "issueDay" | "dueDay">,
	year: number
): ResolvedInvoiceDates => {
	const issueIndex = MONTHS.indexOf(entry.issueMonth);
	const dueIndex = MONTHS.indexOf(entry.dueMonth);
	const dueRollsOver = dueIndex < issueIndex;
	const dueYear = dueRollsOver ? year + 1 : year;

	const issueDayNumber = dayNumber(entry.issueDay);
	const dueDayNumber = dayNumber(entry.dueDay);
	const duePrecedesIssue =
		!dueRollsOver &&
		entry.dueMonth === entry.issueMonth &&
		issueDayNumber !== null &&
		dueDayNumber !== null &&
		dueDayNumber < issueDayNumber;

	return {
		issue: { month: entry.issueMonth, day: entry.issueDay, year },
		due: { month: entry.dueMonth, day: entry.dueDay, year: dueYear },
		dueRollsOver,
		duePrecedesIssue
	};
};
