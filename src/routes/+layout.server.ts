import type { LayoutServerLoad } from "./$types";

/**
 * Root layout load. Surfaces the auth identity populated by `hooks.server.ts`
 * (`locals.user/session/currentUser`) into every page's data.
 *
 * @returns user, session, currentUser
 */
export const load: LayoutServerLoad = async ({ locals }) => {
	return {
		user: locals.user,
		session: locals.session,
		currentUser: locals.currentUser
	};
};
