"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** Native dialogs provide focus containment, Escape, and focus restoration. */
export default function OverlayDialog({
  open,
  title,
  onClose,
  children,
  sheet = false,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  sheet?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`overlay-dialog ${sheet ? "mobile-sheet" : "guide-dialog"}`}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-surface">
        {sheet && <span className="sheet-handle" aria-hidden="true" />}
        <div className="dialog-heading">
          <h2 id={heading}>{title}</h2>
          <button
            autoFocus
            className="close-button"
            onClick={onClose}
            aria-label={`Close ${title}`}
          >
            <X size={20} />
            <span>{sheet ? "Back to map" : "Close"}</span>
          </button>
        </div>
        <div className="dialog-content">{children}</div>
      </div>
    </dialog>
  );
}
