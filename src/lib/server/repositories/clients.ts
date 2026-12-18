/**
 * D1 persistence for clients, their invoice entries, and their payment-method links.
 * All mutations are userId-scoped via ownsClient (or a userId predicate) — there is no
 * separate authz layer. Ordering is by an explicit `position` column with createdAt tiebreak.
 */
import { and, asc, eq, max, sql } from "drizzle-orm";
import type { Database } from "../db";
import { clients, clientPaymentMethods, invoiceEntries, paymentMethods } from "../schema";
import type { Client, Currency, MonthName } from "$lib/types";
import { resolveNewEntryMonths, type EntryMonthInput } from "$lib/invoice/dates";
import { toClient, toInvoiceEntry } from "../dto";

const currentYear = () => new Date().getFullYear();

/** Builds a parameterized `column IN (...)` clause. CALLER MUST ensure values is non-empty —
 * an empty list produces invalid `IN ()` SQL. Callers here guard with a length check first. */
const sqlInArray = <T>(column: T, values: string[]) => {
	return sql`${column} IN (${sql.join(
		values.map((v) => sql`${v}`),
		sql`, `
	)})`;
};

const nextClientPosition = async (db: Database, userId: string): Promise<number> => {
	const result = await db
		.select({ value: max(clients.position) })
		.from(clients)
		.where(eq(clients.userId, userId))
		.get();
	const current = result?.value;
	return typeof current === "number" ? current + 1 : 0;
};

const nextEntryPosition = async (db: Database, clientId: string): Promise<number> => {
	const result = await db
		.select({ value: max(invoiceEntries.position) })
		.from(invoiceEntries)
		.where(eq(invoiceEntries.clientId, clientId))
		.get();
	const current = result?.value;
	return typeof current === "number" ? current + 1 : 0;
};

const ownsClient = async (db: Database, userId: string, clientId: string): Promise<boolean> => {
	const row = await db
		.select({ id: clients.id })
		.from(clients)
		.where(and(eq(clients.id, clientId), eq(clients.userId, userId)))
		.get();
	return !!row;
};

export interface ClientListing {
	clients: Client[];
	expanded: Record<string, boolean>;
}

/** Loads all of a user's clients with their entries and method links in 3 batched queries
 * (avoids N+1), then groups in memory. @returns clients fully projected via toClient plus a
 * per-client expanded map (mirrors the DB `expanded` flag) for UI hydration. */
export const listClientsByUser = async (db: Database, userId: string): Promise<ClientListing> => {
	const clientRows = await db
		.select()
		.from(clients)
		.where(eq(clients.userId, userId))
		.orderBy(asc(clients.position), asc(clients.createdAt))
		.all();

	if (clientRows.length === 0) return { clients: [], expanded: {} };
	const clientIds = clientRows.map((c) => c.id);

	const entries = await db
		.select()
		.from(invoiceEntries)
		.where(sqlInArray(invoiceEntries.clientId, clientIds))
		.orderBy(asc(invoiceEntries.position), asc(invoiceEntries.createdAt))
		.all();

	const links = await db
		.select()
		.from(clientPaymentMethods)
		.where(sqlInArray(clientPaymentMethods.clientId, clientIds))
		.orderBy(asc(clientPaymentMethods.position))
		.all();

	const entriesByClient = new Map<string, typeof entries>();
	for (const e of entries) {
		const list = entriesByClient.get(e.clientId) ?? [];
		list.push(e);
		entriesByClient.set(e.clientId, list);
	}

	const methodIdsByClient = new Map<string, string[]>();
	for (const link of links) {
		const list = methodIdsByClient.get(link.clientId) ?? [];
		list.push(link.paymentMethodId);
		methodIdsByClient.set(link.clientId, list);
	}

	const expanded: Record<string, boolean> = {};
	const projected = clientRows.map((row) => {
		expanded[row.id] = row.expanded;
		return toClient(row, entriesByClient.get(row.id) ?? [], methodIdsByClient.get(row.id) ?? []);
	});

	return { clients: projected, expanded };
};

const cloneFromTemplate = async (
	db: Database,
	userId: string,
	templateId: string
): Promise<{
	source: typeof clients.$inferSelect;
	methodIds: string[];
	entryShapes: {
		issueMonth: MonthName;
		dueMonth: MonthName;
		issueDay: string;
		dueDay: string;
	}[];
} | null> => {
	const source = await db
		.select()
		.from(clients)
		.where(and(eq(clients.id, templateId), eq(clients.userId, userId)))
		.get();
	if (!source) return null;

	const methodIdsRows = await db
		.select({ id: clientPaymentMethods.paymentMethodId })
		.from(clientPaymentMethods)
		.where(eq(clientPaymentMethods.clientId, templateId))
		.orderBy(asc(clientPaymentMethods.position))
		.all();

	const entryRows = await db
		.select()
		.from(invoiceEntries)
		.where(eq(invoiceEntries.clientId, templateId))
		.orderBy(asc(invoiceEntries.position), asc(invoiceEntries.createdAt))
		.all();

	return {
		source,
		methodIds: methodIdsRows.map((r) => r.id),
		entryShapes: entryRows.map((e) => ({
			issueMonth: e.issueMonth as MonthName,
			dueMonth: e.dueMonth as MonthName,
			issueDay: e.issueDay,
			dueDay: e.dueDay
		}))
	};
};

/**
 * Creates a blank client, or clones service/payment/entry shapes from an existing client when
 * templateId is given. IDENTITY FIELDS ARE NOT COPIED: name, prefix, phone, email, address
 * always start empty even when cloning — only service config, year, payment-method links, and
 * entry month/day shapes carry over. A bad/foreign templateId is treated as no template (blank).
 */
export const createClient = async (
	db: Database,
	userId: string,
	templateId?: string | null
): Promise<Client> => {
	const id = crypto.randomUUID();
	const position = await nextClientPosition(db, userId);
	const template = templateId ? await cloneFromTemplate(db, userId, templateId) : null;

	const baseValues: typeof clients.$inferInsert = {
		id,
		userId,
		name: "",
		invoicePrefix: "",
		phone: "",
		email: "",
		address: [""],
		serviceDescription: template?.source.serviceDescription ?? "",
		serviceAmount: template?.source.serviceAmount ?? 0,
		serviceCurrency: (template?.source.serviceCurrency ?? "BDT") as Currency,
		year: template?.source.year ?? currentYear(),
		expanded: true,
		position
	};

	await db.insert(clients).values(baseValues).run();

	if (template?.methodIds && template.methodIds.length > 0) {
		await db
			.insert(clientPaymentMethods)
			.values(
				template.methodIds.map((mid, i) => ({
					clientId: id,
					paymentMethodId: mid,
					position: i
				}))
			)
			.run();
	}

	const now = new Date();
	const entries = (template?.entryShapes ?? []).map((shape, i) => ({
		id: crypto.randomUUID(),
		clientId: id,
		issueMonth: shape.issueMonth,
		dueMonth: shape.dueMonth,
		issueDay: shape.issueDay,
		dueDay: shape.dueDay,
		isActive: true,
		position: i,
		createdAt: now
	}));
	if (entries.length > 0) {
		await db.insert(invoiceEntries).values(entries).run();
	}

	const inserted = await db.select().from(clients).where(eq(clients.id, id)).get();
	return toClient(inserted!, entries, template?.methodIds ?? []);
};

export interface ClientPatch {
	name?: string;
	invoicePrefix?: string;
	phone?: string;
	email?: string;
	address?: string[];
	serviceDescription?: string;
	serviceAmount?: number;
	serviceCurrency?: Currency;
	year?: number;
	expanded?: boolean;
	isActive?: boolean;
}

/** Partial update: only defined patch keys are written (undefined = leave unchanged), so a
 * field cannot be cleared by omission. @returns false if the client is not owned by userId. */
export const updateClient = async (
	db: Database,
	userId: string,
	id: string,
	patch: ClientPatch
): Promise<boolean> => {
	if (!(await ownsClient(db, userId, id))) return false;

	const fields: Record<string, unknown> = { updatedAt: sql`(unixepoch())` };
	if (patch.name !== undefined) fields.name = patch.name;
	if (patch.invoicePrefix !== undefined) fields.invoicePrefix = patch.invoicePrefix;
	if (patch.phone !== undefined) fields.phone = patch.phone;
	if (patch.email !== undefined) fields.email = patch.email;
	if (patch.address !== undefined) fields.address = patch.address;
	if (patch.serviceDescription !== undefined) fields.serviceDescription = patch.serviceDescription;
	if (patch.serviceAmount !== undefined) fields.serviceAmount = patch.serviceAmount;
	if (patch.serviceCurrency !== undefined) fields.serviceCurrency = patch.serviceCurrency;
	if (patch.year !== undefined) fields.year = patch.year;
	if (patch.expanded !== undefined) fields.expanded = patch.expanded;
	if (patch.isActive !== undefined) fields.isActive = patch.isActive;

	await db
		.update(clients)
		.set(fields)
		.where(and(eq(clients.id, id), eq(clients.userId, userId)))
		.run();
	return true;
};

export const deleteClient = async (db: Database, userId: string, id: string) => {
	await db
		.delete(clients)
		.where(and(eq(clients.id, id), eq(clients.userId, userId)))
		.run();
};

/** Replaces the client's entire ordered method-link set (delete-all then re-insert). Silently
 * drops any methodId not owned by the user; final list order follows the input array.
 * @returns false if the client is not owned by userId. */
export const setClientPaymentMethods = async (
	db: Database,
	userId: string,
	clientId: string,
	methodIds: string[]
): Promise<boolean> => {
	if (!(await ownsClient(db, userId, clientId))) return false;

	const validRows =
		methodIds.length === 0
			? []
			: await db
					.select({ id: paymentMethods.id })
					.from(paymentMethods)
					.where(and(eq(paymentMethods.userId, userId), sqlInArray(paymentMethods.id, methodIds)))
					.all();
	const validIds = new Set(validRows.map((r) => r.id));
	const filtered = methodIds.filter((id) => validIds.has(id));

	await db.delete(clientPaymentMethods).where(eq(clientPaymentMethods.clientId, clientId)).run();
	if (filtered.length > 0) {
		await db
			.insert(clientPaymentMethods)
			.values(
				filtered.map((mid, i) => ({
					clientId,
					paymentMethodId: mid,
					position: i
				}))
			)
			.run();
	}
	return true;
};

/** Appends one entry. With no explicit month, the issue month follows the month AFTER the
 * most recent entry's issue month and the due month follows the most recent entry's due
 * month (preserving any gap); first entry defaults to January/January. Explicit legacy
 * `month` sets both months; explicit `issueMonth` alone defaults dueMonth to it.
 * issueDay/dueDay inherit from the last entry.
 * @returns null if the client is not owned by userId. */
export const addInvoiceEntry = async (
	db: Database,
	userId: string,
	clientId: string,
	input: EntryMonthInput = {}
) => {
	if (!(await ownsClient(db, userId, clientId))) return null;

	const last = await db
		.select()
		.from(invoiceEntries)
		.where(eq(invoiceEntries.clientId, clientId))
		.orderBy(sql`${invoiceEntries.position} DESC`, sql`${invoiceEntries.createdAt} DESC`)
		.limit(1)
		.get();

	const { issueMonth, dueMonth } = resolveNewEntryMonths(
		last
			? {
					issueMonth: last.issueMonth as MonthName,
					dueMonth: last.dueMonth as MonthName
				}
			: null,
		input
	);

	const id = crypto.randomUUID();
	const position = await nextEntryPosition(db, clientId);

	await db
		.insert(invoiceEntries)
		.values({
			id,
			clientId,
			issueMonth,
			dueMonth,
			issueDay: last?.issueDay ?? "01",
			dueDay: last?.dueDay ?? "07",
			position
		})
		.run();

	const inserted = await db.select().from(invoiceEntries).where(eq(invoiceEntries.id, id)).get();
	return toInvoiceEntry(inserted!);
};

export const updateInvoiceEntry = async (
	db: Database,
	userId: string,
	clientId: string,
	entryId: string,
	patch: {
		issueMonth?: MonthName;
		dueMonth?: MonthName;
		/** Legacy single-month alias: updates both issueMonth and dueMonth. */
		month?: MonthName;
		issueDay?: string;
		dueDay?: string;
		isActive?: boolean;
	}
) => {
	if (!(await ownsClient(db, userId, clientId))) return false;
	const fields: Record<string, unknown> = {};
	if (patch.issueMonth !== undefined) fields.issueMonth = patch.issueMonth;
	else if (patch.month !== undefined) fields.issueMonth = patch.month;
	if (patch.dueMonth !== undefined) fields.dueMonth = patch.dueMonth;
	else if (patch.month !== undefined) fields.dueMonth = patch.month;
	if (patch.issueDay !== undefined) fields.issueDay = patch.issueDay;
	if (patch.dueDay !== undefined) fields.dueDay = patch.dueDay;
	if (patch.isActive !== undefined) fields.isActive = patch.isActive;
	if (Object.keys(fields).length === 0) return true;

	await db
		.update(invoiceEntries)
		.set(fields)
		.where(and(eq(invoiceEntries.id, entryId), eq(invoiceEntries.clientId, clientId)))
		.run();
	return true;
};

export const deleteInvoiceEntry = async (
	db: Database,
	userId: string,
	clientId: string,
	entryId: string
) => {
	if (!(await ownsClient(db, userId, clientId))) return false;
	await db
		.delete(invoiceEntries)
		.where(and(eq(invoiceEntries.id, entryId), eq(invoiceEntries.clientId, clientId)))
		.run();
	return true;
};
