"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Native <dialog>: Esc closes it and focus stays inside. */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="row">
        <h2>{title}</h2>
        <button type="button" className="link" aria-label="关闭" onClick={onClose}>
          ✕
        </button>
      </div>
      {children}
    </dialog>
  );
}
