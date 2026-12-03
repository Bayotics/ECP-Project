import type Lenis from "lenis";

/* Scrolling to a place on the page, with Lenis in the way.
 *
 * Lenis takes over the window's scrolling and caches how far the page may
 * go. Calling `window.scrollTo` behind its back either fights the easing
 * mid-animation or lands against a stale limit, so anything that needs to
 * move the page programmatically has to go through the live instance.
 *
 * `SmoothScroll` registers it here when it mounts. If it is ever absent —
 * a page rendered without it, or an environment where it failed to start —
 * the native scroll is used instead, so callers never have to care.
 */

let active: Lenis | null = null;

export function registerSmoothScroll(instance: Lenis | null): void {
  active = instance;
}

/** The sticky header's height, so a target does not land underneath it. */
function headerOffset(): number {
  if (typeof document === "undefined") return 0;
  const header = document.querySelector("header");
  /* Measured rather than taken from HEADER_OFFSET, which is a set of
     Tailwind classes spanning three breakpoints, not a number. */
  return header ? Math.round(header.getBoundingClientRect().height) : 0;
}

/**
 * Brings an element to the top of the viewport, below the header.
 *
 * Waits a frame first: callers are usually reacting to a render that
 * changed the page's height, and measuring before the browser has laid
 * that out gives the old position. `resize` is called for the same
 * reason — when a tall form collapses into a short panel, Lenis is still
 * holding the taller page's scroll limit, and without this the page is
 * left clamped somewhere past the new end of the content, which is how
 * you end up looking at the footer.
 */
export function scrollToElement(
  target: Element | null,
  options: { extraOffset?: number } = {},
): void {
  if (!target || typeof window === "undefined") return;

  requestAnimationFrame(() => {
    const offset = -(headerOffset() + (options.extraOffset ?? 16));

    if (active) {
      active.resize();
      active.scrollTo(target as HTMLElement, { offset, duration: 0.7 });
      return;
    }

    const top = target.getBoundingClientRect().top + window.scrollY + offset;
    window.scrollTo({ top: Math.max(top, 0), behavior: "smooth" });
  });
}
