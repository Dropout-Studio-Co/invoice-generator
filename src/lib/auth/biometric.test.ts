import { afterEach, describe, expect, it, vi } from "vitest";
import {
	biometricLabel,
	biometricLabelFor,
	detectPlatform,
	isPlatformAuthenticatorAvailable,
	type Platform
} from "$lib/auth/biometric";

const IPHONE_UA =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPOD_UA =
	"Mozilla/5.0 (iPod touch; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1";
const IPAD_UA =
	"Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const MAC_UA =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const ANDROID_UA =
	"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const WINDOWS_UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const CHROME_OS_UA =
	"Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0";

/** Pin `navigator.userAgent` so the UA fallback is deterministic. */
function stubUserAgent(userAgent: string) {
	vi.stubGlobal("navigator", { userAgent });
}

/** Pin `window` so UVPAA availability is deterministic in the node test env. */
function stubWindow(value: unknown) {
	vi.stubGlobal("window", value);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("detectPlatform", () => {
	it("classifies an iPhone as ios despite its 'like Mac OS X' token", () => {
		stubUserAgent("Node.js/22");
		expect(detectPlatform(IPHONE_UA)).toBe("ios");
	});

	it("classifies an iPod touch as ios", () => {
		stubUserAgent("Node.js/22");
		expect(detectPlatform(IPOD_UA)).toBe("ios");
	});

	it("classifies iPad and Macintosh as macos", () => {
		stubUserAgent("Node.js/22");
		expect(detectPlatform(IPAD_UA)).toBe("macos");
		expect(detectPlatform(MAC_UA)).toBe("macos");
	});

	it("classifies an Android user agent as android, not linux", () => {
		stubUserAgent("Node.js/22");
		expect(detectPlatform(ANDROID_UA)).toBe("android");
	});

	it("classifies Windows, Chrome OS and X11 Linux user agents", () => {
		stubUserAgent("Node.js/22");
		expect(detectPlatform(WINDOWS_UA)).toBe("windows");
		expect(detectPlatform(CHROME_OS_UA)).toBe("linux");
		expect(detectPlatform(LINUX_UA)).toBe("linux");
	});

	it("accepts Sec-CH-UA-Platform short tokens", () => {
		stubUserAgent("Node.js/22");
		expect(detectPlatform("iOS")).toBe("ios");
		expect(detectPlatform("macOS")).toBe("macos");
		expect(detectPlatform("Windows")).toBe("windows");
		expect(detectPlatform("Android")).toBe("android");
		expect(detectPlatform("Linux")).toBe("linux");
		expect(detectPlatform("Chrome OS")).toBe("linux");
	});

	it("falls back to navigator.userAgent for a null, empty or unknown hint", () => {
		stubUserAgent(IPHONE_UA);
		expect(detectPlatform(null)).toBe("ios");
		expect(detectPlatform(undefined)).toBe("ios");
		expect(detectPlatform("")).toBe("ios");
		expect(detectPlatform("Some Unknown Platform")).toBe("ios");
	});

	it("returns unknown when neither the hint nor the user agent is classifiable", () => {
		stubUserAgent("");
		expect(detectPlatform(null)).toBe("unknown");
		expect(detectPlatform("Some Unknown Platform")).toBe("unknown");
		stubUserAgent("Node.js/22");
		expect(detectPlatform()).toBe("unknown");
	});
});

describe("biometricLabel", () => {
	it("names the device-accurate biometric per platform", () => {
		expect(biometricLabel("ios")).toBe("Face ID");
		expect(biometricLabel("macos")).toBe("Touch ID");
		expect(biometricLabel("windows")).toBe("Windows Hello");
		expect(biometricLabel("android")).toBe("Fingerprint");
	});

	it("falls back to generic device biometrics for linux and unknown", () => {
		expect(biometricLabel("linux")).toBe("device biometrics");
		expect(biometricLabel("unknown")).toBe("device biometrics");
	});

	it("never returns an empty label for any platform", () => {
		const platforms: Platform[] = ["ios", "macos", "windows", "android", "linux", "unknown"];
		for (const platform of platforms) {
			expect(biometricLabel(platform).length).toBeGreaterThan(0);
		}
	});
});

describe("biometricLabelFor", () => {
	it("resolves the label straight from a server hint", () => {
		stubUserAgent("Node.js/22");
		expect(biometricLabelFor("Macintosh")).toBe("Touch ID");
		expect(biometricLabelFor("iPhone")).toBe("Face ID");
		expect(biometricLabelFor("Windows")).toBe("Windows Hello");
	});

	it("falls back to the user agent and then to the generic label", () => {
		stubUserAgent(ANDROID_UA);
		expect(biometricLabelFor(undefined)).toBe("Fingerprint");
		stubUserAgent("Node.js/22");
		expect(biometricLabelFor(null)).toBe("device biometrics");
	});
});

describe("isPlatformAuthenticatorAvailable", () => {
	it("returns false during SSR when window is undefined", async () => {
		expect(await isPlatformAuthenticatorAvailable()).toBe(false);
	});

	it("returns false when PublicKeyCredential is missing", async () => {
		stubWindow({});
		expect(await isPlatformAuthenticatorAvailable()).toBe(false);
	});

	it("returns the resolved availability flag", async () => {
		stubWindow({
			PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: async () => true }
		});
		expect(await isPlatformAuthenticatorAvailable()).toBe(true);

		stubWindow({
			PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: async () => false }
		});
		expect(await isPlatformAuthenticatorAvailable()).toBe(false);
	});

	it("fails closed when the availability probe rejects", async () => {
		stubWindow({
			PublicKeyCredential: {
				isUserVerifyingPlatformAuthenticatorAvailable: async () => {
					throw new Error("NotAllowedError");
				}
			}
		});
		expect(await isPlatformAuthenticatorAvailable()).toBe(false);
	});

	it("fails closed when the availability probe throws synchronously", async () => {
		stubWindow({
			PublicKeyCredential: {
				isUserVerifyingPlatformAuthenticatorAvailable: () => {
					throw new TypeError("UVPAA unavailable");
				}
			}
		});
		expect(await isPlatformAuthenticatorAvailable()).toBe(false);
	});
});
