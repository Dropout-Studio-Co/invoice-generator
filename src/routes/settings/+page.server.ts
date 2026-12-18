import type { PageServerLoad } from "./$types";
import { redirect } from "@sveltejs/kit";

/**
 * Settings page server module — passkey management for the signed-in account.
 *   load → redirects guests to /login; returns the OS platform hint so the
 *          device-accurate biometric label renders without a first-paint flash.
 */
export const load: PageServerLoad = async ({ locals, request }) => {
	const userId = locals.user?.id;
	if (!userId) throw redirect(303, "/login");

	// OS hint for the device-accurate biometric label (avoids a wrong-name flash on first paint).
	const platformHint =
		request.headers.get("sec-ch-ua-platform")?.replace(/^"|"$/g, "") ||
		request.headers.get("user-agent") ||
		"";

	return { platformHint };
};
