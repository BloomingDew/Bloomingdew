'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useOverlay } from '../useOverlay';
import Icon from './icons';

type Props = {
  open: boolean;
  /** Called with `true` when the keyboard asked for the close (Escape, or
   *  Enter/Space on the close button), so the caller can skip the animation. */
  onClose: (viaKeyboard: boolean) => void;
  title: ReactNode;
  /** Extra controls in the header, before the close button. */
  headerActions?: ReactNode;
  /** Pinned below the scrolling body. */
  footer?: ReactNode;
  /** 'panel': right-hand slide-over on a laptop, full-screen sheet on a phone.
   *  'sheet': short sheet that rises from the bottom edge. */
  variant?: 'panel' | 'sheet';
  /** Skip the slide for this open/close (keyboard-initiated). */
  instant?: boolean;
  /** Changes when the panel shows a different record: scrolls back to the top. */
  contentKey?: string | null;
  /** A dialog is open on top: stay visible, but hand over Escape and focus. */
  suspended?: boolean;
  children: ReactNode;
};

// One dialog surface for the whole admin. While open: Escape closes, Tab stays
// inside, the page behind does not scroll, and focus returns to whatever
// opened it. The surface stays mounted when closed so it can slide back out;
// `inert` keeps it out of reach until it is opened again.
export default function SlideOver({
  open, onClose, title, headerActions, footer, variant = 'panel', instant = false, contentKey, suspended = false, children,
}: Props) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // A newly opened record starts at its top, not where the last one was left.
  useEffect(() => {
    if (open && bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [open, contentKey]);

  useOverlay(open && !suspended, () => onClose(true), surfaceRef, surfaceRef);

  const isSheet = variant === 'sheet';

  return (
    <div className="adm-overlay" data-open={open} data-instant={instant} inert={!open || suspended}>
      <div className="adm-overlay-backdrop" onClick={() => onClose(false)} aria-hidden="true" />
      <div
        ref={surfaceRef}
        className={isSheet ? 'adm-sheet' : 'adm-slideover'}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ outline: 'none' }}
      >
        <div className={isSheet ? 'adm-sheet-head' : 'adm-slideover-head'}>
          <h2 id={titleId} className="adm-slideover-title adm-truncate">{title}</h2>
          {headerActions}
          <button
            type="button"
            className="adm-btn adm-btn--quiet adm-btn--icon44"
            aria-label="Close"
            // detail is 0 when the click came from the keyboard.
            onClick={e => onClose(e.detail === 0)}
          >
            <Icon name="close" />
          </button>
        </div>
        <div ref={bodyRef} className={isSheet ? 'adm-sheet-body' : 'adm-slideover-body'}>{children}</div>
        {footer && <div className="adm-slideover-foot">{footer}</div>}
      </div>
    </div>
  );
}
