'use client';

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// How many overlays currently hold the page scroll lock. A counter rather
// than a boolean so closing one overlay never unlocks the page under another.
let locks = 0;

/**
 * Behaviour every dialog-like surface on the storefront shares: the bag
 * drawer, the search overlay, the size guide.
 *
 * While open: Escape closes, Tab stays inside, the page behind does not
 * scroll, and focus moves in. On close, focus returns to whatever opened it.
 * The caller still renders `role="dialog"`, `aria-modal` and `inert` itself.
 */
export function useOverlay(
  open: boolean,
  onClose: () => void,
  containerRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>,
) {
  // Latest onClose without re-running the effect when the parent re-renders.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const opener = document.activeElement as HTMLElement | null;
    const container = containerRef.current;

    locks += 1;
    document.body.style.overflow = 'hidden';

    // preventScroll: the panel is already positioned; focusing must not make
    // the browser scroll it into view mid-transition.
    const target = initialFocusRef?.current ?? container?.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !container) return;
      const items = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter(el => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !container.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !container.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
      locks = Math.max(0, locks - 1);
      if (locks === 0) document.body.style.overflow = '';
      // Only hand focus back if it is still inside the surface that closed;
      // if the visitor navigated, focus belongs to the new page.
      if (opener && (!document.activeElement || container?.contains(document.activeElement) || document.activeElement === document.body)) {
        opener.focus?.({ preventScroll: true });
      }
    };
  }, [open, containerRef, initialFocusRef]);
}
