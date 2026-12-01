'use client';

import { useId, useRef, type ReactNode } from 'react';
import { useOverlay } from '../useOverlay';

// A small centred question with its answers stacked underneath. For choices
// that cannot be undone or that contact a customer. Escape and the backdrop
// both mean "cancel".
export default function Dialog({ open, onClose, title, children, actions }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  /** Buttons, most likely answer first. Include the cancel button. */
  actions: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlay(open, onClose, ref, ref);

  return (
    <div className="adm-overlay adm-overlay--top" data-open={open} inert={!open}>
      <div className="adm-overlay-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        className="adm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ outline: 'none' }}
      >
        <h2 id={titleId} className="adm-dialog-title">{title}</h2>
        {children}
        <div className="adm-dialog-actions">{actions}</div>
      </div>
    </div>
  );
}
