"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Project } from "@/data/projects";

/** A full-viewport photo viewer. The identical outer runs are scroll buffers;
 * after crossing an end, the track silently re-centers on the middle run. */
export default function PhotoLightbox({ project, initialIndex, onClose }: {
  project: Project;
  initialIndex: number;
  onClose: () => void;
}) {
  const count = project.images.length;
  const cyclic = count > 1;
  const total = cyclic ? count * 3 : count;
  const base = cyclic ? count : 0;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const activeSlot = useRef(base + initialIndex);
  const activeRef = useRef(initialIndex);
  const pendingSlot = useRef<number | null>(null);
  const ready = useRef(false);
  const frame = useRef(0);
  const settle = useRef<number | null>(null);
  const lastWheel = useRef(0);
  const drag = useRef<{ pointer: number; x: number; scroll: number; slot: number } | null>(null);
  const [activeIndex, setActiveIndex] = useState(initialIndex);

  const selectNearest = useCallback(() => {
    const track = trackRef.current;
    if (!track || !track.clientWidth || !count || !ready.current) return;
    const slot = Math.min(total - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)));
    activeSlot.current = slot;
    const index = slot % count;
    if (activeRef.current !== index) {
      activeRef.current = index;
      setActiveIndex(index);
    }
  }, [count, total]);

  const centerSlot = useCallback((slot: number, animate = false) => {
    const track = trackRef.current;
    if (!track || !track.clientWidth || !total) return;
    const targetSlot = Math.min(total - 1, Math.max(0, slot));
    const behavior = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto";
    pendingSlot.current = behavior === "smooth" ? targetSlot : null;
    track.scrollTo({ left: targetSlot * track.clientWidth, behavior });
    if (behavior === "auto") selectNearest();
  }, [selectNearest, total]);

  const normalize = useCallback(() => {
    const track = trackRef.current;
    if (!track || !ready.current || !track.clientWidth || drag.current) return;
    selectNearest();
    pendingSlot.current = null;
    const canonical = base + activeRef.current;
    const target = canonical * track.clientWidth;
    if (Math.abs(track.scrollLeft - target) <= 1) return;
    // Rebase a repeated run instantly; only a small in-run adjustment is animated.
    centerSlot(canonical, activeSlot.current === canonical);
  }, [base, centerSlot, selectNearest]);

  const schedule = useCallback(() => {
    if (!frame.current) {
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        selectNearest();
        if (cyclic && !drag.current && (activeSlot.current === 0 || activeSlot.current === total - 1)) normalize();
      });
    }
    if (settle.current !== null) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(normalize, 170);
  }, [cyclic, normalize, selectNearest, total]);

  const step = useCallback((direction: number) => {
    if (!cyclic) return;
    let slot = (pendingSlot.current ?? activeSlot.current) + direction;
    if (slot < 0 || slot >= total) {
      // This is only reachable with an unusually rapid burst of input.
      const index = (activeRef.current + direction + count) % count;
      slot = base + index;
      centerSlot(slot);
      return;
    }
    centerSlot(slot, true);
  }, [base, centerSlot, count, cyclic, total]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const track = trackRef.current;
    if (!dialog || !track || !count) return;
    dialog.showModal();
    closeRef.current?.focus({ preventScroll: true });

    const resize = () => {
      if (!track.clientWidth) return;
      ready.current = true;
      centerSlot(base + activeRef.current);
      track.dataset.viewerReady = "true";
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(track);
    track.addEventListener("scrollend", normalize);

    // Native horizontal trackpad gestures remain untouched. A regular vertical
    // mouse wheel steps horizontally, so desktop mouse users can scroll too.
    const wheel = (event: WheelEvent) => {
      if (!cyclic || event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) < 3) return;
      const now = performance.now();
      if (now - lastWheel.current < 260) return;
      lastWheel.current = now;
      step(event.deltaY > 0 ? 1 : -1);
    };
    track.addEventListener("wheel", wheel, { passive: false });

    return () => {
      observer.disconnect();
      track.removeEventListener("scrollend", normalize);
      track.removeEventListener("wheel", wheel);
      if (frame.current) cancelAnimationFrame(frame.current);
      if (settle.current !== null) window.clearTimeout(settle.current);
      if (dialog.open) dialog.close();
    };
  }, [base, centerSlot, count, cyclic, normalize, step]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Home" || event.key === "End") {
      centerSlot(base + (event.key === "Home" ? 0 : count - 1));
    } else {
      step(event.key === "ArrowLeft" ? -1 : 1);
    }
  };

  const beginDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!cyclic || event.pointerType !== "mouse" || event.button !== 0) return;
    const track = event.currentTarget;
    drag.current = { pointer: event.pointerId, x: event.clientX, scroll: track.scrollLeft, slot: activeSlot.current };
    pendingSlot.current = null;
    track.dataset.dragging = "true";
    track.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    event.currentTarget.scrollLeft = current.scroll + current.x - event.clientX;
  };
  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const track = event.currentTarget;
    const displacement = current.x - event.clientX;
    let slot = Math.round(track.scrollLeft / track.clientWidth);
    if (Math.abs(displacement) < 35) slot = current.slot;
    else if (slot === current.slot) slot += Math.sign(displacement);
    drag.current = null;
    delete track.dataset.dragging;
    if (track.hasPointerCapture(event.pointerId)) track.releasePointerCapture(event.pointerId);
    centerSlot(slot, true);
  };

  if (!count) return null;
  const slides = cyclic ? [...project.images, ...project.images, ...project.images] : project.images;

  return (
    <dialog
      ref={dialogRef}
      className="photo-viewer"
      aria-labelledby="photo-viewer-title"
      onKeyDown={handleKeyDown}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="photo-viewer-shell">
        <header className="photo-viewer-header">
          <h2 id="photo-viewer-title">{project.title}</h2>
          <span className="photo-viewer-count" aria-live="polite" aria-atomic="true">
            {String(activeIndex + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
          </span>
          <button type="button" ref={closeRef} className="photo-viewer-close" onClick={onClose} aria-label="Close fullscreen photo viewer">
            <span>Close</span><span className="close-icon" aria-hidden="true" />
          </button>
        </header>
        <div className="photo-viewer-stage">
          <div
            ref={trackRef}
            className="photo-viewer-track"
            role="region"
            aria-label="Scroll horizontally to browse photographs"
            tabIndex={0}
            onScroll={schedule}
            onPointerDown={beginDrag}
            onPointerMove={moveDrag}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onLostPointerCapture={finishDrag}
          >
            {slides.map((photo, slot) => {
              const index = slot % count;
              const canonical = slot >= base && slot < base + count;
              return (
                <figure
                  className="photo-viewer-slide"
                  key={`${slot}-${photo.src}`}
                  data-photo-index={index}
                  aria-hidden={!canonical ? true : undefined}
                  aria-current={canonical && index === activeIndex ? "true" : undefined}
                >
                  <Image
                    src={photo.src}
                    alt={canonical ? photo.alt : ""}
                    width={photo.width}
                    height={photo.height}
                    unoptimized
                    draggable={false}
                    loading={Math.abs(slot - (base + initialIndex)) <= 1 ? "eager" : "lazy"}
                    fetchPriority={slot === base + initialIndex ? "high" : "auto"}
                    className="photo-viewer-image"
                  />
                </figure>
              );
            })}
          </div>
          {cyclic && (
            <>
              <button type="button" className="photo-viewer-arrow photo-viewer-prev" aria-label="Previous photograph" onClick={() => step(-1)}>
                <span aria-hidden="true">←</span>
              </button>
              <button type="button" className="photo-viewer-arrow photo-viewer-next" aria-label="Next photograph" onClick={() => step(1)}>
                <span aria-hidden="true">→</span>
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
