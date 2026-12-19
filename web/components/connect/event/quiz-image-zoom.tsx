"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X, ZoomIn, ZoomOut } from "lucide-react";

type Props = {
  open: boolean;
  src: string;
  onClose: () => void;
};

export function QuizImageZoom({ open, src, onClose }: Props) {
  const [scale, setScale] = React.useState(1);
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (open) setScale(1);
  }, [open, src]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!mounted || !open || !src) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-black/90 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quiz image preview"
      onClick={onClose}
      onWheel={(e) => {
        setScale((s) => Math.min(4, Math.max(1, Number((s + (e.deltaY < 0 ? 0.2 : -0.2)).toFixed(2)))));
      }}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white"
        aria-label="Close image"
      >
        <X className="h-5 w-5" />
      </button>
      <div className="absolute left-4 top-4 flex gap-2">
        <button
          type="button"
          className="rounded-full bg-white/15 p-2 text-white"
          aria-label="Zoom out"
          onClick={(e) => {
            e.stopPropagation();
            setScale((s) => Math.max(1, Number((s - 0.4).toFixed(2))));
          }}
        >
          <ZoomOut className="h-5 w-5" />
        </button>
        <button
          type="button"
          className="rounded-full bg-white/15 p-2 text-white"
          aria-label="Zoom in"
          onClick={(e) => {
            e.stopPropagation();
            setScale((s) => Math.min(4, Number((s + 0.4).toFixed(2))));
          }}
        >
          <ZoomIn className="h-5 w-5" />
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        className="max-h-[86vh] max-w-[92vw] cursor-zoom-in object-contain transition-transform"
        style={{ transform: `scale(${scale})` }}
        onClick={(e) => {
          e.stopPropagation();
          setScale((s) => (s > 1.05 ? 1 : 2.2));
        }}
      />
    </div>,
    document.body
  );
}
