"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Project } from "@/data/projects";
import { previewCrops } from "@/data/preview-crops";
import { profile } from "@/data/profile";

function coverRatio(project: Project) {
  const crop = previewCrops[project.slug];
  return project.cover.width * (crop ? 1 - crop.left - crop.right : 1)
    / (project.cover.height * (crop ? 1 - crop.top - crop.bottom : 1));
}

export default function MobileProjectSelector({
  projects, openSlug, resetKey, onSelectionChange,
}: {
  projects: Project[];
  openSlug?: string;
  resetKey: number;
  onSelectionChange: (source: string) => void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLAnchorElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeRef = useRef(0);
  // Three identical runs let us move across either end without a blank space.
  // Only the middle run participates in normal keyboard / screen reader navigation.
  const activeSlot = useRef(projects.length);
  const ready = useRef(false);
  const frameRef = useRef(0);
  const settleTimer = useRef<number | null>(null);
  const resetSeen = useRef(resetKey);

  const selectNearest = useCallback(() => {
    const strip = stripRef.current;
    if (!strip || !strip.clientHeight || !projects.length || !ready.current) return;
    const center = strip.scrollTop + strip.clientHeight / 2;
    let closest = activeSlot.current;
    let distance = Infinity;
    cards.current.forEach((card, slot) => {
      if (!card) return;
      const delta = Math.abs(card.offsetTop + card.offsetHeight / 2 - center);
      if (delta < distance) {
        closest = slot;
        distance = delta;
      }
    });
    activeSlot.current = closest;
    const index = closest % projects.length;
    if (activeRef.current !== index) {
      activeRef.current = index;
      setActiveIndex(index);
      const cover = projects[index]?.cover;
      if (cover) onSelectionChange(cover.preview || cover.src);
    }
  }, [projects, onSelectionChange]);

  const centerSlot = useCallback((slot: number, animate = false) => {
    const strip = stripRef.current;
    const card = cards.current[slot];
    if (!strip || !card || !strip.clientHeight) return;
    const behavior = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "smooth" : "auto";
    strip.scrollTo({
      top: card.offsetTop + card.offsetHeight / 2 - strip.clientHeight / 2,
      behavior,
    });
    if (behavior === "auto") selectNearest();
  }, [selectNearest]);

  const centerProject = useCallback((index: number) => {
    centerSlot(projects.length + index);
  }, [centerSlot, projects.length]);

  // Once a scroll into an outer run settles, shift by one complete run.
  // The visible photographs and the selected center are identical at both
  // positions, so this reset is imperceptible.
  const normalizeLoop = useCallback(() => {
    const strip = stripRef.current;
    const count = projects.length;
    if (!strip || !ready.current || !count || !strip.clientHeight) return;
    selectNearest();
    const slot = activeSlot.current;
    const middle = cards.current[count + slot % count];
    if (!middle) return;
    const target = middle.offsetTop + middle.offsetHeight / 2 - strip.clientHeight / 2;
    // The virtual run reset and the final snap must also land at the exact
    // card center (some browsers report scrollend between snap positions).
    if (Math.abs(strip.scrollTop - target) <= 1) return;
    const inMiddle = slot >= count && slot < count * 2;
    const behavior = inMiddle && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "smooth" : "auto";
    strip.scrollTo({ top: target, behavior });
    if (behavior === "auto") selectNearest();
  }, [projects.length, selectNearest]);

  const scheduleSelection = useCallback(() => {
    if (!frameRef.current) {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = 0;
        selectNearest();
        // Extremely long flings should never reach a physical end of the track.
        if (activeSlot.current < 3 || activeSlot.current >= projects.length * 3 - 3) normalizeLoop();
      });
    }
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(normalizeLoop, 160);
  }, [selectNearest, normalizeLoop, projects.length]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !projects.length) return;

    const measure = () => {
      if (!strip.clientHeight) return;
      ready.current = true;
      centerProject(activeRef.current);
      strip.dataset.loopReady = "true";
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    strip.addEventListener("scrollend", normalizeLoop);
    return () => {
      observer.disconnect();
      strip.removeEventListener("scrollend", normalizeLoop);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
      frameRef.current = 0;
    };
  }, [projects.length, centerProject, normalizeLoop]);

  // Opening any gallery (including "next project" inside an overlay) quietly
  // brings that project into focus behind the overlay. Closing preserves it.
  useEffect(() => {
    if (!openSlug) return;
    const index = projects.findIndex(project => project.slug === openSlug);
    if (index < 0) return;
    const frame = requestAnimationFrame(() => centerProject(index));
    return () => cancelAnimationFrame(frame);
  }, [openSlug, projects, centerProject]);

  useEffect(() => {
    if (resetSeen.current === resetKey) return;
    resetSeen.current = resetKey;
    const frame = requestAnimationFrame(() => centerProject(0));
    return () => cancelAnimationFrame(frame);
  }, [resetKey, centerProject]);

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Home" || event.key === "End") {
      centerProject(event.key === "Home" ? 0 : projects.length - 1);
      return;
    }
    const slot = activeSlot.current + (event.key === "ArrowDown" ? 1 : -1);
    if (slot < 0 || slot >= projects.length * 3) {
      centerProject((slot + projects.length) % projects.length);
      return;
    }
    centerSlot(slot, true);
  };

  const selected = projects[activeIndex];
  if (!selected) return null;
  // Use one shared width for the entire strip. Cap it using the tallest cover
  // so even on short viewports its neighbors remain visible above and below.
  const sharedMaxWidth = Math.min(...projects.map(coverRatio)) * 72;
  return (
    <section className="mobile-project-selector" aria-label="Browse photography projects">
      <div className="selector-viewport">
        <div
          ref={stripRef}
          className="selector-strip"
          role="region"
          aria-label="Scroll to select a project"
          tabIndex={0}
          onScroll={scheduleSelection}
          onKeyDown={handleKeys}
        >
          {[...projects, ...projects, ...projects].map((project, slot) => {
            const index = slot % projects.length;
            const copy = Math.floor(slot / projects.length);
            const photo = project.cover;
            const crop = previewCrops[project.slug];
            const ratio = coverRatio(project);
            const horizontal = crop ? 1 - crop.left - crop.right : 1;
            const vertical = crop ? 1 - crop.top - crop.bottom : 1;
            return (
              <a
                key={`${copy}-${project.slug}`}
                ref={node => { cards.current[slot] = node; }}
                data-loop-copy={copy}
                className={`selector-card${activeIndex === index ? " is-selected" : ""}`}
                href={`#project/${project.slug}`}
                aria-label={`View ${project.title}`}
                aria-current={copy === 1 && activeIndex === index ? "true" : undefined}
                aria-hidden={copy !== 1 ? true : undefined}
                tabIndex={copy !== 1 ? -1 : undefined}
                onFocus={event => {
                  if (copy === 1 && event.currentTarget.matches(":focus-visible")) centerSlot(slot);
                }}
              >
                <span className="selector-cover" style={{ aspectRatio: ratio, maxWidth: `${sharedMaxWidth}cqh` }}>
                  <Image
                    src={photo.preview || photo.src}
                    alt={photo.alt}
                    width={photo.width}
                    height={photo.height}
                    loading={Math.abs(slot - projects.length) <= 1 ? "eager" : "lazy"}
                    fetchPriority={slot === projects.length ? "high" : "auto"}
                    unoptimized
                    className="selector-image"
                    style={crop ? {
                      width: `${100 / horizontal}%`,
                      height: `${100 / vertical}%`,
                      left: `${-100 * crop.left / horizontal}%`,
                      top: `${-100 * crop.top / vertical}%`,
                    } : undefined}
                  />
                </span>
              </a>
            );
          })}
        </div>
      </div>

      <aside className="selector-information">
        <div className="selector-focus">
          <div className="selector-details" aria-live="polite" aria-atomic="true">
            <p className="selector-position">{String(activeIndex + 1).padStart(2, "0")} <span>/</span> {String(projects.length).padStart(2, "0")}</p>
            <h2>{selected.title}</h2>
            <p className="selector-count">{selected.images.length} {selected.images.length === 1 ? "photograph" : "photographs"}</p>
          </div>
        </div>
      </aside>

      <div className="selector-bio">
        <p>{profile.bio}</p>
        <p>{profile.attribution}</p>
      </div>
    </section>
  );
}
