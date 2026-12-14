/**
 * Local typography recipes — one canonical class list per prose role.
 *
 * These four were the only style-string helpers this app consumed from the
 * vendored DS; the 4.0.0 payload no longer exports them, so the app owns them
 * here. Only DS 4.0.0 tokens are used (text-micro / text-caption / text-body,
 * leading-body / leading-relaxed, text-foreground / text-muted-foreground), so
 * they survive the next `sync-ds`. Compose layout with `cn()`.
 */

/** Field label — uppercase, micro. */
export const labelBase = "mb-2.5 block text-micro text-muted-foreground uppercase";

/** Body copy / paragraphs / page intros. */
export const bodyBase = "text-body leading-body text-foreground";

/** Muted helper / hint / description text (under a field or section header). */
export const helperBase = "text-caption leading-relaxed text-muted-foreground text-pretty";

/** Quiet metadata — timestamps, counts, secondary table data. */
export const metaBase = "text-caption text-muted-foreground tabular-nums";
