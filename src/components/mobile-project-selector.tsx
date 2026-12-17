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
  projects, openSlug, resetKey,
}: {
  projects: Project[];
  openSlug?: string;
  resetKey: number;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLAnchorElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeRef = useRef(0);
  const frameRef = useRef(0);
  const resetSeen = useRef(resetKey);

  const selectNearest = useCallback(() => {
    const strip = stripRef.current;
    if (!strip || strip.clientHeight === 0) return;
    const center = strip.scrollTop + strip.clientHeight / 2;
    let closest = 0;
    let distance = Infinity;
    cards.current.forEach((card, index) => {
      if (!card) return;
      const delta = Math.abs(card.offsetTop + card.offsetHeight / 2 - center);
      if (delta < distance) {
        closest = index;
        distance = delta;
      }
    });
    if (activeRef.current !== closest) {
      activeRef.current = closest;
      setActiveIndex(closest);
    }
  }, []);

  const centerProject = useCallback((index: number, animate = false) => {
    const strip = stripRef.current;
    const card = cards.current[index];
    if (!strip || !card || !strip.clientHeight) return;
    const behavior = animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "smooth" : "auto";
    strip.scrollTo({
      top: card.offsetTop + card.offsetHeight / 2 - strip.clientHeight / 2,
      behavior,
    });
    if (!animate || behavior === "auto") selectNearest();
  }, [selectNearest]);

  const scheduleSelection = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      selectNearest();
    });
  }, [selectNearest]);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const first = cards.current[0];
    const last = cards.current[projects.length - 1];
    if (!first || !last) return;

    const sizeEnds = () => {
      if (!strip.clientHeight) return;
      // The first and last photograph must be able to reach the same
      // selection center as every project between them.
      strip.style.setProperty("--selector-start", `${Math.max(0, (strip.clientHeight - first.offsetHeight) / 2)}px`);
      strip.style.setProperty("--selector-end", `${Math.max(0, (strip.clientHeight - last.offsetHeight) / 2)}px`);
      centerProject(activeRef.current);
    };
    sizeEnds();
    const observer = new ResizeObserver(sizeEnds);
    observer.observe(strip);
    observer.observe(first);
    observer.observe(last);
    return () => {
      observer.disconnect();
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    };
  }, [projects.length, centerProject]);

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
    const target = event.key === "ArrowDown" ? activeRef.current + 1
      : event.key === "ArrowUp" ? activeRef.current - 1
      : event.key === "Home" ? 0
      : event.key === "End" ? projects.length - 1 : -1;
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    centerProject(Math.min(projects.length - 1, Math.max(0, target)), true);
  };

  const selected = projects[activeIndex];
  if (!selected) return null;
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
          <div className="selector-start" aria-hidden="true" />
          {projects.map((project, index) => {
            const photo = project.cover;
            const crop = previewCrops[project.slug];
            const ratio = coverRatio(project);
            const horizontal = crop ? 1 - crop.left - crop.right : 1;
            const vertical = crop ? 1 - crop.top - crop.bottom : 1;
            return (
              <a
                key={project.slug}
                ref={node => { cards.current[index] = node; }}
                className={`selector-card${activeIndex === index ? " is-selected" : ""}`}
                href={`#project/${project.slug}`}
                aria-label={`View ${project.title}`}
                aria-current={activeIndex === index ? "true" : undefined}
                onFocus={event => {
                  if (event.currentTarget.matches(":focus-visible")) centerProject(index);
                }}
              >
                <span className="selector-cover" style={{ aspectRatio: ratio, maxWidth: `${ratio * 60}cqh` }}>
                  <Image
                    src={photo.preview || photo.src}
                    alt={photo.alt}
                    width={photo.width}
                    height={photo.height}
                    loading={index < 2 ? "eager" : "lazy"}
                    fetchPriority={index === 0 ? "high" : "auto"}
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
          <div className="selector-end" aria-hidden="true" />
        </div>
      </div>

      <aside className="selector-information">
        <div className="selector-focus">
          <div className="selector-details" aria-live="polite" aria-atomic="true">
            <p className="selector-position">{String(activeIndex + 1).padStart(2, "0")} <span>/</span> {String(projects.length).padStart(2, "0")}</p>
            <h2>{selected.title}</h2>
            <p className="selector-count">{selected.images.length} {selected.images.length === 1 ? "photograph" : "photographs"}</p>
          </div>
          <a className="selector-open" href={`#project/${selected.slug}`}>View project <span aria-hidden="true">↗</span></a>
          <div className="selector-controls" aria-label="Project navigation">
            <button type="button" title="Previous project" aria-label="Previous project" disabled={activeIndex === 0} onClick={() => centerProject(activeIndex - 1, true)}><span aria-hidden="true">↑</span></button>
            <button type="button" title="Next project" aria-label="Next project" disabled={activeIndex === projects.length - 1} onClick={() => centerProject(activeIndex + 1, true)}><span aria-hidden="true">↓</span></button>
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
