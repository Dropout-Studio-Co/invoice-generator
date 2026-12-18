import type { PageServerLoad } from "./$types";
import { getDatabase } from "$lib/server/db";
import { loadAppState } from "$lib/server/repositories/state";
import type { AppState } from "$lib/server/dto";

/**
 * Home page load. Auth is OPTIONAL: logged-out visitors get the full builder (it
 * persists to localStorage client-side; the PDF pipeline is client-side anyway).
 * Signing in unlocks server storage + cross-device sync, and imports the guest
 * snapshot once. Server data is hydrated ONLY for an authenticated session;
 * anonymous visitors get empty shells and re-seed from localStorage on mount.
 *
 * CONTRACT:
 *  - inputs: locals.user (auth identity), platform.env.DB (D1).
 *  - outputs: { user, currentUser, appState }. appState defaults to an empty
 *    shell when D1/user is absent so the page still renders.
 *  - SIDE EFFECTS: read-only D1 queries.
 */
export const load: PageServerLoad = async ({ locals, platform }) => {
	const d1 = platform?.env?.DB;
	let appState: AppState = {
		fixed: { from: { name: "", phone: "", email: "", address: "" }, paymentMethods: [] },
		clients: [],
		selectedClientId: null,
		expandedClients: {}
	};

	if (d1 && locals.user) {
		const db = getDatabase(d1);
		appState = await loadAppState(db, locals.user.id);
	}

	return {
		user: locals.user,
		currentUser: locals.currentUser,
		appState
	};
};
