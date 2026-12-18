/// <reference types="@sveltejs/kit" />
/// <reference types="@cloudflare/workers-types" />

import type { CurrentUser } from "$lib/types";
import type { Auth } from "$lib/server/auth";

/**
 * SvelteKit App namespace augmentation.
 * - Locals: populated per-request by hooks.server.ts (null when unauthenticated/D1 absent).
 * - Platform.env: the Cloudflare Worker bindings (see wrangler.jsonc). Optional members
 *   (E2E_BYPASS_AUTH) degrade gracefully when unset; DB is required at runtime for auth + sync.
 * - Error.errorId: UUID correlation id surfaced by both handleError hooks.
 */
declare global {
	namespace App {
		interface Locals {
			user: Auth["$Infer"]["Session"]["user"] | null;
			session: Auth["$Infer"]["Session"]["session"] | null;
			currentUser: CurrentUser | null;
		}

		interface Platform {
			env: {
				DB: D1Database;
				BETTER_AUTH_SECRET: string;
				BETTER_AUTH_URL: string;
				GOOGLE_CLIENT_ID: string;
				GOOGLE_CLIENT_SECRET: string;
				E2E_BYPASS_AUTH?: string;
			};
			cf: CfProperties;
			ctx: ExecutionContext;
		}

		interface PageData {
			user: Locals["user"];
			session: Locals["session"];
			currentUser: CurrentUser | null;
		}

		interface Error {
			message: string;
			errorId?: string;
		}
	}
}

export {};
