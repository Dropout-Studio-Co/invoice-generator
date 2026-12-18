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

const isLeapYear = (year: number): boolean =>
	year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

/** Number of calendar days in `month` for `year` (Gregorian leap-year rule). */
export const daysInMonth = (month: MonthName, year: number): number => {
	const index = MONTHS.indexOf(month);
	if (index < 0) return 0;
	if (index === 1) return isLeapYear(year) ? 29 : 28;
	return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][index];
};

const parseDayInMonth = (day: string, month: MonthName, year: number): number | null => {
	if (!/^\d{1,2}$/.test(day)) return null;
	const n = Number(day);
	return n >= 1 && n <= daysInMonth(month, year) ? n : null;
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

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

	const issueDayNumber = parseDayInMonth(entry.issueDay, entry.issueMonth, year);
	const dueDayNumber = parseDayInMonth(entry.dueDay, entry.dueMonth, dueYear);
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

export interface EntryDateErrors {
	issueDay: string | null;
	dueDay: string | null;
	duePrecedesIssue: string | null;
}

/**
 * Validation for both date strings against the resolved calendar months/years.
 * Partial or out-of-range days fail; due-before-issue is reported only when both
 * days are otherwise valid and resolve to the same month/year.
 */
export const getEntryDateErrors = (
	entry: Pick<InvoiceEntry, "issueMonth" | "dueMonth" | "issueDay" | "dueDay">,
	year: number
): EntryDateErrors => {
	const issueIndex = MONTHS.indexOf(entry.issueMonth);
	const dueIndex = MONTHS.indexOf(entry.dueMonth);
	const dueRollsOver = dueIndex < issueIndex;
	const dueYear = dueRollsOver ? year + 1 : year;

	const issueMax = daysInMonth(entry.issueMonth, year);
	const dueMax = daysInMonth(entry.dueMonth, dueYear);
	const issueDayNumber = parseDayInMonth(entry.issueDay, entry.issueMonth, year);
	const dueDayNumber = parseDayInMonth(entry.dueDay, entry.dueMonth, dueYear);

	const issueDay =
		issueDayNumber === null ? `Issue day must be between 01 and ${pad2(issueMax)}.` : null;
	const dueDay = dueDayNumber === null ? `Due day must be between 01 and ${pad2(dueMax)}.` : null;
	const duePrecedesIssue =
		!issueDay &&
		!dueDay &&
		!dueRollsOver &&
		entry.dueMonth === entry.issueMonth &&
		issueDayNumber !== null &&
		dueDayNumber !== null &&
		issueDayNumber > dueDayNumber
			? "Due date is before issue date."
			: null;

	return { issueDay, dueDay, duePrecedesIssue };
};

/** First date-validation message for an entry, or null when the entry is exportable. */
export const getEntryDateError = (
	entry: Pick<InvoiceEntry, "issueMonth" | "dueMonth" | "issueDay" | "dueDay">,
	year: number
): string | null => {
	const errors = getEntryDateErrors(entry, year);
	return errors.issueDay ?? errors.dueDay ?? errors.duePrecedesIssue;
};
