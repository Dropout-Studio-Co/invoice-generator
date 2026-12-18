/**
 * Drizzle schema for the entire D1 database: Better Auth tables (users, sessions, accounts,
 * verifications, rate_limits, passkeys) and app tables (fixed_settings, payment_methods,
 * clients, client_payment_methods, invoice_entries).
 * INVARIANT: column names are snake_case as REQUIRED by the Better Auth Drizzle adapter
 * (usePlural + snake columns); renaming them breaks auth. All app tables cascade-delete
 * from users.id, so removing a user purges all their data.
 */
import { relations } from "drizzle-orm";
import {
	sqliteTable,
	text,
	integer,
	index,
	uniqueIndex,
	primaryKey
} from "drizzle-orm/sqlite-core";
import type { Currency, MonthName, PaymentMethodKind } from "$lib/types";

export const users = sqliteTable("users", {
	id: text("id").primaryKey(),
	email: text("email").notNull().unique(),
	emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
	name: text("name"),
	image: text("image"),
	createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
	updatedAt: integer("updated_at", { mode: "timestamp" }).notNull()
});

export const sessions = sqliteTable(
	"sessions",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		token: text("token").notNull().unique(),
		expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
		ipAddress: text("ip_address"),
		userAgent: text("user_agent"),
		createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp" }).notNull()
	},
	(table) => [index("idx_sessions_user_id").on(table.userId)]
);

export const accounts = sqliteTable(
	"accounts",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		accountId: text("account_id").notNull(),
		providerId: text("provider_id").notNull(),
		accessToken: text("access_token"),
		refreshToken: text("refresh_token"),
		accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp" }),
		refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp" }),
		scope: text("scope"),
		idToken: text("id_token"),
		password: text("password"),
		createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp" }).notNull()
	},
	(table) => [
		index("idx_accounts_user_id").on(table.userId),
		uniqueIndex("idx_accounts_provider").on(table.providerId, table.accountId)
	]
);

export const verifications = sqliteTable(
	"verifications",
	{
		id: text("id").primaryKey(),
		identifier: text("identifier").notNull(),
		value: text("value").notNull(),
		expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
		createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
		updatedAt: integer("updated_at", { mode: "timestamp" }).notNull()
	},
	(table) => [index("idx_verifications_identifier").on(table.identifier)]
);

// Passkey / WebAuthn credentials (@better-auth/passkey). Pluralized to `passkeys` by the
// Drizzle adapter (`usePlural: true`). JS keys MUST match Better Auth's field names; SQL
// columns stay snake_case. This is the device-biometric store — Face ID / Touch ID / Android
// fingerprint register here as platform authenticators.
export const passkeys = sqliteTable(
	"passkeys",
	{
		id: text("id").primaryKey(),
		name: text("name"),
		publicKey: text("public_key").notNull(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		credentialID: text("credential_id").notNull(),
		counter: integer("counter").notNull(),
		deviceType: text("device_type").notNull(),
		backedUp: integer("backed_up", { mode: "boolean" }).notNull(),
		transports: text("transports"),
		createdAt: integer("created_at", { mode: "timestamp" }),
		aaguid: text("aaguid")
	},
	(table) => [index("idx_passkeys_user_id").on(table.userId)]
);

export const rateLimits = sqliteTable(
	"rate_limits",
	{
		id: text("id").primaryKey(),
		key: text("key").notNull(),
		count: integer("count").notNull(),
		lastRequest: integer("last_request").notNull()
	},
	(table) => [index("idx_rate_limits_key").on(table.key)]
);

// One row per user (PK = user_id). Holds the fixed sender identity plus the persisted
// selected-client UI state. selected_client_id is a soft reference (no FK) — a deleted client
// leaves a dangling id that the loader tolerates.
export const fixedSettings = sqliteTable("fixed_settings", {
	userId: text("user_id")
		.primaryKey()
		.references(() => users.id, { onDelete: "cascade" }),
	fromName: text("from_name").notNull().default(""),
	fromPhone: text("from_phone").notNull().default(""),
	fromEmail: text("from_email").notNull().default(""),
	fromAddress: text("from_address").notNull().default(""),
	selectedClientId: text("selected_client_id"),
	updatedAt: integer("updated_at", { mode: "timestamp" })
		.notNull()
		.$defaultFn(() => new Date())
});

export const paymentMethods = sqliteTable(
	"payment_methods",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		kind: text("kind").$type<PaymentMethodKind>().notNull(),
		label: text("label").notNull().default(""),
		values: text("values", { mode: "json" }).$type<Record<string, string>>().notNull().default({}),
		position: integer("position").notNull().default(0),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index("idx_payment_methods_user_id").on(table.userId),
		index("idx_payment_methods_user_position").on(table.userId, table.position)
	]
);

export const clients = sqliteTable(
	"clients",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => users.id, { onDelete: "cascade" }),
		name: text("name").notNull().default(""),
		invoicePrefix: text("invoice_prefix").notNull().default(""),
		phone: text("phone").notNull().default(""),
		email: text("email").notNull().default(""),
		address: text("address", { mode: "json" }).$type<string[]>().notNull().default([""]),
		serviceDescription: text("service_description").notNull().default(""),
		serviceAmount: integer("service_amount").notNull().default(0),
		serviceCurrency: text("service_currency").$type<Currency>().notNull().default("BDT"),
		year: integer("year").notNull(),
		expanded: integer("expanded", { mode: "boolean" }).notNull().default(true),
		isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
		position: integer("position").notNull().default(0),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: integer("updated_at", { mode: "timestamp" })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index("idx_clients_user_id").on(table.userId),
		index("idx_clients_user_position").on(table.userId, table.position)
	]
);

// Join table: ordered many-to-many between clients and payment_methods (composite PK).
// Cascade on both FKs means deleting either side removes the link. `position` carries the
// per-client display/PDF order.
export const clientPaymentMethods = sqliteTable(
	"client_payment_methods",
	{
		clientId: text("client_id")
			.notNull()
			.references(() => clients.id, { onDelete: "cascade" }),
		paymentMethodId: text("payment_method_id")
			.notNull()
			.references(() => paymentMethods.id, { onDelete: "cascade" }),
		position: integer("position").notNull().default(0)
	},
	(table) => [
		primaryKey({ columns: [table.clientId, table.paymentMethodId] }),
		index("idx_client_payment_methods_client").on(table.clientId),
		index("idx_client_payment_methods_method").on(table.paymentMethodId)
	]
);

export const invoiceEntries = sqliteTable(
	"invoice_entries",
	{
		id: text("id").primaryKey(),
		clientId: text("client_id")
			.notNull()
			.references(() => clients.id, { onDelete: "cascade" }),
		// The physical `month` column predates separate issue/due months; it holds
		// issueMonth (the invoice month used by the ID, {MONTH} token, and sorting).
		issueMonth: text("month").$type<MonthName>().notNull(),
		dueMonth: text("due_month").$type<MonthName>().notNull().default("January"),
		issueDay: text("issue_day").notNull().default("01"),
		dueDay: text("due_day").notNull().default("07"),
		isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
		position: integer("position").notNull().default(0),
		createdAt: integer("created_at", { mode: "timestamp" })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index("idx_invoice_entries_client_id").on(table.clientId),
		index("idx_invoice_entries_client_position").on(table.clientId, table.position)
	]
);

export const usersRelations = relations(users, ({ one, many }) => ({
	fixedSettings: one(fixedSettings, {
		fields: [users.id],
		references: [fixedSettings.userId]
	}),
	paymentMethods: many(paymentMethods),
	clients: many(clients),
	passkeys: many(passkeys)
}));

export const passkeysRelations = relations(passkeys, ({ one }) => ({
	user: one(users, { fields: [passkeys.userId], references: [users.id] })
}));

export const fixedSettingsRelations = relations(fixedSettings, ({ one }) => ({
	user: one(users, { fields: [fixedSettings.userId], references: [users.id] })
}));

export const paymentMethodsRelations = relations(paymentMethods, ({ one, many }) => ({
	user: one(users, { fields: [paymentMethods.userId], references: [users.id] }),
	clientLinks: many(clientPaymentMethods)
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
	user: one(users, { fields: [clients.userId], references: [users.id] }),
	invoices: many(invoiceEntries),
	paymentLinks: many(clientPaymentMethods)
}));

export const clientPaymentMethodsRelations = relations(clientPaymentMethods, ({ one }) => ({
	client: one(clients, {
		fields: [clientPaymentMethods.clientId],
		references: [clients.id]
	}),
	method: one(paymentMethods, {
		fields: [clientPaymentMethods.paymentMethodId],
		references: [paymentMethods.id]
	})
}));

export const invoiceEntriesRelations = relations(invoiceEntries, ({ one }) => ({
	client: one(clients, { fields: [invoiceEntries.clientId], references: [clients.id] })
}));
