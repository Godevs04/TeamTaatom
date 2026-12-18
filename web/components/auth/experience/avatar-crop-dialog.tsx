"use client";

import * as React from "react";
import Cropper, { type Area } from "react-easy-crop";
import { AnimatePresence, motion } from "framer-motion";
import { ImageIcon, Minus, Move, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { blobToImageFile, getCroppedImageBlob } from "@/lib/image-crop";
import { EASE_OUT } from "./data";
import { BodyPortal } from "./ui";

function CirclePreview({
  src,
  area,
  natural,
  size,
}: {
  src: string;
  area: Area | null;
  natural: { w: number; h: number } | null;
  size: number;
}) {
  if (!area || !natural || area.width <= 0) {
    return <div className="rounded-full bg-slate-200 dark:bg-white/10" style={{ width: size, height: size }} />;
  }
  const scale = size / area.width;
  return (
    <div
      className="shrink-0 rounded-full bg-slate-200 ring-2 ring-white shadow-sm dark:ring-zinc-800"
      style={{
        width: size,
        height: size,
        backgroundImage: `url(${src})`,
        backgroundSize: `${natural.w * scale}px ${natural.h * scale}px`,
        backgroundPosition: `${-area.x * scale}px ${-area.y * scale}px`,
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}

export function AvatarCropDialog({
  open,
  src,
  fileName,
  displayName,
  onCancel,
  onSave,
}: {
  open: boolean;
  src: string | null;
  fileName: string;
  displayName: string;
  onCancel: () => void;
  onSave: (file: File, previewUrl: string) => void;
}) {
  const [crop, setCrop] = React.useState({ x: 0, y: 0 });
  const [zoom, setZoom] = React.useState(1.2);
  const [area, setArea] = React.useState<Area | null>(null);
  const [natural, setNatural] = React.useState<{ w: number; h: number } | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (open) {
      setCrop({ x: 0, y: 0 });
      setZoom(1.2);
      setArea(null);
      setSaving(false);
    }
  }, [open, src]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  const save = async () => {
    if (!src || !area || saving) return;
    setSaving(true);
    try {
      const blob = await getCroppedImageBlob(src, area, 0.9);
      const file = blobToImageFile(blob, fileName.replace(/\.[^.]+$/, "") || "profile");
      onSave(file, URL.createObjectURL(blob));
    } catch {
      toast.error("We couldn't crop this photo. Try another one.");
      setSaving(false);
    }
  };

  const first = displayName.trim().split(/\s+/)[0] || "You";

  return (
    <BodyPortal>
    <AnimatePresence>
      {open && src ? (
        <motion.div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[6px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          onClick={onCancel}
          role="dialog"
          aria-modal="true"
          aria-labelledby="avatar-crop-title"
        >
          <motion.div
            className="w-full max-w-[640px] overflow-hidden rounded-[24px] bg-white shadow-[0_40px_100px_-30px_rgba(2,20,40,0.6)] dark:bg-zinc-900"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ duration: 0.45, ease: EASE_OUT }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between px-6 pb-2 pt-5">
              <div>
                <h2 id="avatar-crop-title" className="font-display text-xl font-semibold text-slate-950 dark:text-white">
                  Edit your photo
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">Drag to reposition, zoom to frame your face.</p>
              </div>
              <button
                type="button"
                onClick={onCancel}
                className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-5 px-6 pb-5 pt-2 sm:grid-cols-[1fr_170px]">
              <div>
                <div className="relative h-[300px] overflow-hidden rounded-2xl bg-slate-900">
                  <Cropper
                    image={src}
                    crop={crop}
                    zoom={zoom}
                    aspect={1}
                    cropShape="round"
                    showGrid={false}
                    minZoom={1}
                    maxZoom={4}
                    onCropChange={setCrop}
                    onZoomChange={setZoom}
                    onCropComplete={(_a, px) => setArea(px)}
                    onMediaLoaded={(m) => setNatural({ w: m.naturalWidth, h: m.naturalHeight })}
                    style={{ cropAreaStyle: { border: "2px solid rgba(255,255,255,.9)", boxShadow: "0 0 0 9999em rgba(2,12,27,.55)" } }}
                  />
                  <span className="pointer-events-none absolute bottom-3 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/50 px-3 py-1 text-[11px] font-medium text-white backdrop-blur">
                    <Move className="h-3 w-3" aria-hidden />
                    Drag to reposition
                  </span>
                </div>
                <div className="mt-4 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(1, +(z - 0.2).toFixed(2)))}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                    aria-label="Zoom out"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={0.01}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-slate-200 accent-[#1C73B4] dark:bg-white/15"
                    aria-label="Zoom"
                  />
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(4, +(z + 0.2).toFixed(2)))}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
                    aria-label="Zoom in"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <span className="w-10 text-right text-xs tabular-nums text-slate-500">{zoom.toFixed(1)}×</span>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50 p-4 dark:bg-white/[0.04]">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Preview</p>
                <div className="mt-3 flex items-center gap-3">
                  <CirclePreview src={src} area={area} natural={natural} size={56} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{first}</p>
                    <p className="text-[11px] text-slate-500">Profile</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2.5">
                  <CirclePreview src={src} area={area} natural={natural} size={34} />
                  <div className="space-y-1">
                    <div className="h-2 w-16 rounded-full bg-slate-200 dark:bg-white/10" />
                    <p className="text-[11px] text-slate-500">Posts</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2.5">
                  <CirclePreview src={src} area={area} natural={natural} size={24} />
                  <div className="space-y-1">
                    <div className="h-1.5 w-12 rounded-full bg-slate-200 dark:bg-white/10" />
                    <p className="text-[11px] text-slate-500">Comments</p>
                  </div>
                </div>
                <div className="mt-4 flex items-center gap-1.5 truncate rounded-xl bg-white px-2.5 py-2 text-[11px] text-slate-500 ring-1 ring-slate-200 dark:bg-zinc-900 dark:ring-white/10">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{fileName}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-6 py-4 dark:border-white/10">
              <p className="text-xs text-slate-400">Only the circle is saved.</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="h-10 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={!area || saving}
                  className="h-10 rounded-xl bg-[#1C73B4] px-5 text-sm font-semibold text-white shadow-md shadow-sky-900/20 transition hover:bg-[#18669f] disabled:opacity-60"
                >
                  {saving ? "Saving…" : "Save photo"}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
    </BodyPortal>
  );
}
