import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import { twMergeConfig } from "$lib/ds/utils";

// Conditional class merge: clsx resolves truthiness, twMerge dedupes conflicting
// Tailwind utilities (last wins). The DS ships the twMerge config teaching the
// Dropout custom type scale so a class list mixing a custom text-* SIZE with a
// text-* COLOR keeps both — otherwise they collapse into one text-* group and the
// loser is dropped (the white-on-white button bug). Using the DS export keeps the
// app and the vendored primitives on one config.
const twMerge = extendTailwindMerge(twMergeConfig);

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export type WithElementRef<T, E extends HTMLElement = HTMLElement> = T & {
	ref?: E | null;
};

export type WithoutChildren<T> = T extends { children?: unknown } ? Omit<T, "children"> : T;

export type WithoutChild<T> = T extends { child?: unknown } ? Omit<T, "child"> : T;

export type WithoutChildrenOrChild<T> = WithoutChildren<WithoutChild<T>>;

// Triggers a browser download via a synthetic anchor click. Revoking the object
// URL immediately is safe — the browser captures it synchronously on click().
export const downloadBlob = (blob: Blob, fileName: string) => {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = fileName;
	a.click();
	URL.revokeObjectURL(url);
};
