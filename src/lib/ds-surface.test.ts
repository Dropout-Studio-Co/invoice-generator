/**
 * Contract for the vendored Dropout DS surface this app is allowed to consume.
 *
 * ds-design-system 4.0.0 ships an 11-file payload: the signature primitives, the
 * `styles/*` CSS, `tv.ts` and `utils.ts`. The legacy root barrel (and its recipes)
 * is gone as of this sync, so surfaces import from the deep entries — otherwise
 * `sync-ds` breaks the build.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC_DIR = fileURLToPath(new URL("..", import.meta.url));
const DS_DIR = join(SRC_DIR, "lib", "ds");
const SOURCE_EXTENSIONS = [".ts", ".js", ".svelte"];

/** Legacy barrel that 4.0.0 removes. */
const LEGACY_BARREL = "$lib/ds";

/** Deep entries that survive the 4.0.0 sync. */
const ALLOWED_DS_ENTRIES = ["$lib/ds/signature", "$lib/ds/utils", "$lib/ds/tv"];
const ALLOWED_DS_PREFIX = "$lib/ds/styles/";

const IMPORT_FROM_RE = /\bfrom\s+["']([^"']+)["']/g;
const IMPORT_BARE_RE = /\bimport\s+["']([^"']+)["']/g;
const NAMED_IMPORT_RE = /\bimport\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g;

const listSources = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			return path === DS_DIR ? [] : listSources(path);
		}
		if (!entry.isFile()) return [];
		return SOURCE_EXTENSIONS.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
	});

const collectImports = (source: string): string[] => {
	const specifiers = new Set<string>();
	for (const match of source.matchAll(IMPORT_FROM_RE)) specifiers.add(match[1]);
	for (const match of source.matchAll(IMPORT_BARE_RE)) specifiers.add(match[1]);
	return [...specifiers];
};

const isDsSpecifier = (specifier: string): boolean =>
	specifier === LEGACY_BARREL || specifier.startsWith(`${LEGACY_BARREL}/`);

const isAllowedDsSpecifier = (specifier: string): boolean =>
	ALLOWED_DS_ENTRIES.includes(specifier) || specifier.startsWith(ALLOWED_DS_PREFIX);

describe("vendored DS surface", () => {
	const sources = listSources(SRC_DIR).map((path) => ({
		path: relative(SRC_DIR, path),
		source: readFileSync(path, "utf8")
	}));

	it("no surface imports from the legacy root barrel", () => {
		const offenders = sources
			.filter((file) => collectImports(file.source).includes(LEGACY_BARREL))
			.map((file) => file.path);

		expect(offenders).toEqual([]);
	});

	it("every deep DS import stays on the 4.0.0 payload", () => {
		const offenders = sources.flatMap((file) =>
			collectImports(file.source)
				.filter((specifier) => isDsSpecifier(specifier) && !isAllowedDsSpecifier(specifier))
				.map((specifier) => `${file.path} → ${specifier}`)
		);

		expect(offenders).toEqual([]);
	});

	it("imports `cn` from the app utility, never from the DS", () => {
		const offenders = sources.flatMap((file) => {
			const hits: string[] = [];
			for (const match of file.source.matchAll(NAMED_IMPORT_RE)) {
				const [, bindings, specifier] = match;
				if (!isDsSpecifier(specifier)) continue;
				const importsCn = bindings
					.split(",")
					.map(
						(binding) =>
							binding
								.trim()
								.replace(/^type\s+/, "")
								.split(/\s+as\s+/)[0]
					)
					.includes("cn");
				if (importsCn) hits.push(`${file.path} → ${specifier}`);
			}
			return hits;
		});

		expect(offenders).toEqual([]);
	});
});

describe("app.css forward compatibility", () => {
	const css = readFileSync(join(SRC_DIR, "app.css"), "utf8");

	it("does not reference the ink-600 token the DS no longer ships", () => {
		expect(css).not.toContain("--color-ink-600");
	});

	it("drives the select content motion from the 4.0.0 ease token", () => {
		const blocks = [...css.matchAll(/\[data-slot="select-content"\]\s*\{([^}]*)\}/g)].map(
			(match) => match[1]
		);

		expect(blocks.length).toBeGreaterThan(0);
		expect(blocks.some((block) => block.includes("var(--ease)"))).toBe(false);
	});

	it("imports the 4.0.0 theme before the brand layer that derives from it", () => {
		const themeIndex = css.indexOf('@import "./lib/ds/styles/theme.css";');
		const brandIndex = css.indexOf('@import "./lib/ds/styles/brand.css";');

		expect(themeIndex).toBeGreaterThanOrEqual(0);
		expect(brandIndex).toBeGreaterThanOrEqual(0);
		expect(themeIndex).toBeLessThan(brandIndex);
	});

	it("no longer imports the retired tokens.css payload", () => {
		expect(css).not.toContain("./lib/ds/styles/tokens.css");
	});

	it("defines --glass-blur-soft for the surfaces that still blur their scrim", () => {
		expect(css).toMatch(/--glass-blur-soft:\s*4px;/);
	});

	it("resets the brand fill-focus inversion on non-DS controls to transparent/inherit", () => {
		const rule = css.match(/:where\([^)]*\):focus-visible:not\(([^)]*)\)\s*\{([^}]*)\}/);

		expect(rule).not.toBeNull();
		const excepted = rule?.[1] ?? "";
		const body = rule?.[2] ?? "";
		expect(excepted).toContain(".field-control");
		expect(excepted).toContain(".surface-control");
		expect(excepted).toContain(".primary-fill-wipe");
		// Tailwind v4 preflight also lives in @layer base, so `revert-layer` would
		// roll back to the UA ButtonFace gray instead of the control's own surface.
		expect(body).toContain("background-color: transparent;");
		expect(body).toContain("color: inherit;");
		expect(body).not.toContain("revert-layer");
	});

	it("keeps the focused nova control text on the foreground after the button reset", () => {
		const buttonResetIndex = css.indexOf(":focus-visible:not(.field-control");
		const controlColorIndex = css.indexOf('[data-slot="select-trigger"]:focus-visible');

		expect(buttonResetIndex).toBeGreaterThanOrEqual(0);
		expect(controlColorIndex).toBeGreaterThanOrEqual(0);
		expect(controlColorIndex).toBeGreaterThan(buttonResetIndex);
	});

	it("leaves the popover color pair to the DS theme instead of redeclaring it", () => {
		const themeBlock = css.match(/@theme inline \{([\s\S]*?)\n\}/)?.[1] ?? "";

		expect(themeBlock).not.toMatch(/--color-popover(?:-foreground)?\s*:/);
	});
});

describe("vendored DS manifest", () => {
	const manifest = JSON.parse(
		readFileSync(join(SRC_DIR, "..", "vendor", "ds-design-system", "manifest.json"), "utf8")
	) as { dsVersion?: string; fileCount?: number };

	it("pins the 4.0.0 payload", () => {
		expect(manifest.dsVersion).toBe("4.0.0");
		expect(manifest.fileCount).toBe(11);
	});
});
