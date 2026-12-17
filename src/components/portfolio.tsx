"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import type { Photograph, Project } from "@/data/projects";
import { profile } from "@/data/profile";
import { previewCrops } from "@/data/preview-crops";
import MobileProjectSelector from "./mobile-project-selector";
import PhotoLightbox from "./photo-lightbox";

type PhotoTile = { photo: Photograph; project?: Project; key: string; intro?: false };
type Tile = PhotoTile | { intro: true; key: string };
type PreviewActivity = (source: string) => void;

const getHash = () => window.location.hash.slice(1);
const subscribeHash = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  window.addEventListener("popstate", fn);
  return () => {
    window.removeEventListener("hashchange", fn);
    window.removeEventListener("popstate", fn);
  };
};

function ratio(tile: Tile) {
  if (tile.intro) return 0.72;
  const { photo, project } = tile;
  const crop = project && previewCrops[project.slug];
  return crop
    ? (photo.width * (1 - crop.left - crop.right)) / (photo.height * (1 - crop.top - crop.bottom))
    : photo.width / photo.height;
}

function ProjectPreview({ tile, eager, priority, onPreviewActivity }: {
  tile: PhotoTile & { project: Project };
  eager: boolean;
  priority: boolean;
  onPreviewActivity?: PreviewActivity;
}) {
  const { photo, project } = tile;
  const ref = useRef<HTMLAnchorElement>(null);
  const [entered, setEntered] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [mosaicLoaded, setMosaicLoaded] = useState(false);
  const crop = previewCrops[project.slug];
  const source = photo.preview || photo.src;
  const mosaicSource = `/photos/${project.slug}-hover.webp?v=2`;

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (!("IntersectionObserver" in window)) {
      const frame = requestAnimationFrame(() => setEntered(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setEntered(true);
        observer.disconnect();
      }
    }, { threshold: 0.04 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const horizontal = crop ? 1 - crop.left - crop.right : 1;
  const vertical = crop ? 1 - crop.top - crop.bottom : 1;


  return (
    <a
      ref={ref}
      className="project-tile"
      style={{ aspectRatio: ratio(tile) }}
      href={`#project/${project.slug}`}
      aria-label={`View ${project.title}`}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") onPreviewActivity?.(source);
      }}
      onPointerLeave={() => onPreviewActivity?.("")}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) onPreviewActivity?.(source);
      }}
      onBlur={() => onPreviewActivity?.("")}
      onClick={() => onPreviewActivity?.("")}
    >
      <Image
        src={source}
        alt={photo.alt}
        width={photo.width}
        height={photo.height}
        unoptimized
        loading={eager ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        onLoad={() => setLoaded(true)}
        className={`photograph${entered && loaded ? " is-revealed" : ""}`}
        style={crop ? {
          width: `${100 / horizontal}%`,
          height: `${100 / vertical}%`,
          left: `${-100 * crop.left / horizontal}%`,
          top: `${-100 * crop.top / vertical}%`,
        } : undefined}
      />
      {project.images.length > 1 && (
        <Image
          src={mosaicSource}
          alt=""
          aria-hidden="true"
          fill
          unoptimized
          loading="lazy"
          fetchPriority="low"
          onLoad={() => setMosaicLoaded(true)}
          className={`hover-mosaic${mosaicLoaded ? " is-ready" : ""}`}
        />
      )}
      <span className="project-label">{project.title}</span>
    </a>
  );
}

// Pack consecutive photographs into justified rows. Images retain their original
// aspect ratios; the row heights alternate naturally with the subject matter.
function makeRows(tiles: Tile[], width: number, detail = false): Tile[][] {
  if (!tiles.length) return [];
  if (width < 560 && tiles[0].intro) return [[tiles[0]], ...makeRows(tiles.slice(1), width, detail)];
  const gap = width < 600 ? 8 : 12;
  const maxCount = width < 560 ? 2 : width < 940 ? 3 : detail ? 3 : 5;
  const target = width < 560 ? 215 : width < 940 ? 260 : detail ? 320 : Math.min(420, width * 0.29);
  const n = tiles.length;
  const costs = Array<number>(n + 1).fill(Infinity);
  const next = Array<number>(n + 1).fill(n);
  costs[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    let sum = 0;
    // An editorial 3/5/4 tile cadence creates a mix of generous and compact
    // rows without cropping photographs, while the optimizer adjusts to their ratios.
    const editorial = width >= 940 && !detail;
    const phase = i % 12;
    const idealCount = phase < 3 ? 3 : phase < 8 ? 5 : 4;
    const rowTarget = editorial
      ? Math.min(640, width * (idealCount === 3 ? 0.40 : idealCount === 5 ? 0.24 : 0.30))
      : target;
    for (let count = 1; count <= maxCount && i + count <= n; count++) {
      sum += ratio(tiles[i + count - 1]);
      const h = (width - gap * (count - 1)) / sum;
      const heightPenalty = Math.pow(Math.log(Math.max(h, 1) / rowTarget), 2);
      let penalty = heightPenalty + (editorial ? 0.035 * Math.pow(count - idealCount, 2) : 0);
      if (width >= 940 && count === 1 && ratio(tiles[i]) < 1.3) penalty += 1.2;
      if (width < 560 && count === 1 && ratio(tiles[i]) < 0.9) penalty += 0.16;
      if (h < rowTarget * 0.57) penalty += 0.2;
      if (h > rowTarget * 1.6) penalty += 0.35;
      if (i + count === n && count === 1 && width > 560) penalty += 0.22;
      if (penalty + costs[i + count] < costs[i]) {
        costs[i] = penalty + costs[i + count];
        next[i] = i + count;
      }
    }
  }
  const rows: Tile[][] = [];
  for (let i = 0; i < n; i = next[i]) rows.push(tiles.slice(i, next[i]));
  return rows;
}

type Placement = { tile: Tile; left: number; top: number; width: number; height: number };
type Masonry = { placements: Placement[]; height: number };

// Assign consecutive projects to independent waterfall lanes, then solve for
// balanced lane widths so they share an occasional seam without cropping any
// image or creating tiny filler photographs. The next group shifts its lanes.
function laneCount(width: number) {
  return width >= 1140 ? 4 : width >= 820 ? 3 : 2;
}

function arrangeGroup(tiles: Tile[], width: number, gap: number, group: number): Masonry {
  const count = laneCount(width);
  const available = width - gap * (count - 1);
  const wideProfiles = [[.22, .29, .25, .24], [.27, .22, .28, .23], [.245, .29, .21, .255], [.23, .26, .29, .22]];
  const desktopProfiles = [[.29, .38, .33], [.37, .29, .34], [.34, .37, .29], [.31, .33, .36]];
  const mobileProfiles = [[.46, .54], [.54, .46], [.48, .52], [.52, .48]];
  const profiles = count === 4 ? wideProfiles : count === 3 ? desktopProfiles : mobileProfiles;
  const desired = profiles[group % profiles.length];
  let best: { lanes: Tile[][]; widths: number[]; height: number; score: number } | undefined;

  // Try closely related proportions, choosing a layout with substantial,
  // balanced tiles and a distinct lane arrangement in each section.
  for (let trial = 0; trial < 48; trial++) {
    const raw = desired.map((share, lane) =>
      share + (trial === 0 ? 0 : .034 * Math.sin((trial + 1) * 5.73 + lane * 3.31)));
    const total = raw.reduce((sum, share) => sum + share, 0);
    const estimates = raw.map((share) => available * share / total);
    const lanes: Tile[][] = Array.from({ length: count }, () => []);
    const heights = Array<number>(count).fill(0);
    for (let index = 0; index < tiles.length; index++) {
      // Begin with a different project in each lane, then use the shortest.
      let lane = index < count ? index : 0;
      if (index >= count) {
        for (let j = 1; j < count; j++) if (heights[j] < heights[lane]) lane = j;
      }
      lanes[lane].push(tiles[index]);
      heights[lane] += estimates[lane] / ratio(tiles[index]) + gap;
    }
    if (lanes.some((lane) => !lane.length)) continue;
    const sums = lanes.map((lane) => lane.reduce((sum, tile) => sum + 1 / ratio(tile), 0));
    const offsets = lanes.map((lane) => (lane.length - 1) * gap);
    const height = (available + offsets.reduce((sum, offset, i) => sum + offset / sums[i], 0))
      / sums.reduce((sum, value) => sum + 1 / value, 0);
    const widths = sums.map((sum, i) => (height - offsets[i]) / sum);
    const minShare = count === 4 ? .205 : count === 3 ? .27 : .43;
    const maxShare = count === 4 ? .30 : count === 3 ? .41 : .57;
    const score = widths.reduce((sum, column, i) => {
      const share = column / available;
      return sum + Math.pow(share - desired[i], 2)
        + 12 * Math.pow(Math.max(0, minShare - share), 2)
        + 12 * Math.pow(Math.max(0, share - maxShare), 2);
    }, 0);
    if (!best || score < best.score) best = { lanes, widths, height, score };
  }

  // A short final section is rare, but still uses substantial natural-ratio tiles.
  if (!best) {
    const height = (width - gap * (tiles.length - 1)) / tiles.reduce((sum, tile) => sum + ratio(tile), 0);
    let left = 0;
    return { height, placements: tiles.map(tile => {
      const tileWidth = height * ratio(tile);
      const placement = { tile, left, top: 0, width: tileWidth, height };
      left += tileWidth + gap;
      return placement;
    }) };
  }

  const placements: Placement[] = [];
  let left = 0;
  for (let laneIndex = 0; laneIndex < count; laneIndex++) {
    const laneWidth = best.widths[laneIndex];
    let top = 0;
    for (const tile of best.lanes[laneIndex]) {
      const height = laneWidth / ratio(tile);
      placements.push({ tile, left, top, width: laneWidth, height });
      top += height + gap;
    }
    left += laneWidth + gap;
  }
  return { placements, height: best.height };
}

function makeMasonry(tiles: Tile[], width: number, gap: number): Masonry {
  if (!tiles.length) return { placements: [], height: 0 };
  const count = laneCount(width);
  const cadence = count === 4 ? [13, 15, 13] : count === 3 ? [11, 10, 12, 9] : [10, 9, 11, 8];
  const placements: Placement[] = [];
  let top = 0;
  let cursor = 0;
  for (let group = 0; cursor < tiles.length; group++) {
    const remaining = tiles.length - cursor;
    let size = Math.min(cadence[group % cadence.length], remaining);
    if (remaining - size > 0 && remaining - size < count * 2) size = remaining;
    const section = arrangeGroup(tiles.slice(cursor, cursor + size), width, gap, group);
    placements.push(...section.placements.map(p => ({ ...p, top: p.top + top })));
    top += section.height + gap;
    cursor += size;
  }
  const order = new Map(tiles.map((tile, i) => [tile.key, i]));
  placements.sort((a, b) => (order.get(a.tile.key) ?? 0) - (order.get(b.tile.key) ?? 0));
  return { placements, height: top - gap };
}

function Mosaic({ tiles, detail = false, onPreviewActivity, onPhotoOpen }: {
  tiles: Tile[];
  detail?: boolean;
  onPreviewActivity?: PreviewActivity;
  onPhotoOpen?: (photo: Photograph, trigger: HTMLButtonElement) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(detail ? 950 : 1280);
  const [gap, setGap] = useState(12);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const measure = () => {
      if (!node.clientWidth) return;
      setWidth(Math.max(1, Math.round(node.clientWidth)));
      setGap(parseFloat(getComputedStyle(node).rowGap) || 12);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const renderTile = (tile: Tile, eager: boolean, priority: boolean) => {
    if (tile.intro) return (
      <section className="intro-tile" key={tile.key} aria-label="About Luna Harst">
        <p className="intro-bio">{profile.bio}</p>
        <p className="intro-attribution">{profile.attribution}</p>
      </section>
    );
    const { photo, project, key } = tile;
    return project ? (
      <ProjectPreview key={key} tile={{ ...tile, project }} eager={eager} priority={priority} onPreviewActivity={onPreviewActivity} />
    ) : (
      <figure className="gallery-tile" key={key}>
        <button
          type="button"
          className="gallery-photo-button"
          aria-label={`Enlarge ${photo.alt}`}
          onClick={event => onPhotoOpen?.(photo, event.currentTarget)}
        >
          <Image
            src={photo.src}
            alt={photo.alt}
            width={photo.width}
            height={photo.height}
            unoptimized
            loading={eager ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : "auto"}
            className="photograph"
          />
        </button>
      </figure>
    );
  };

  if (detail) {
    const rows = makeRows(tiles, width, true);
    return (
      <div className="mosaic detail-mosaic" ref={root}>
        {rows.map((row, rowIndex) => {
          // Fractional tracks totaling less than 1fr only fill part of the
          // available width (e.g. one portrait image). Normalize the weights
          // so every row fills its container without cropping photographs.
          const totalRatio = row.reduce((sum, tile) => sum + ratio(tile), 0);
          const columns = row.map((tile) => `minmax(0, ${100 * ratio(tile) / totalRatio}fr)`).join(" ");
          return (
            <div
              className="mosaic-row"
              key={row.map(({ key }) => key).join("|")}
              style={{ gridTemplateColumns: columns }}
            >
              {row.map((tile, index) => renderTile(tile, rowIndex === 0, rowIndex === 0 && index === 0))}
            </div>
          );
        })}
      </div>
    );
  }

  const mobileIntro = width < 560 && tiles[0]?.intro ? tiles[0] : undefined;
  const landingTiles = mobileIntro ? tiles.slice(1) : tiles;
  const masonry = makeMasonry(landingTiles, width, gap);
  const firstPhoto = tiles.find((tile) => !tile.intro)?.key;
  return (
    <div className="mosaic landing-mosaic" ref={root}>
      {mobileIntro && renderTile(mobileIntro, false, false)}
      <div className="masonry-field" style={{ height: masonry.height }}>
        {masonry.placements.map(({ tile, left, top, width: tileWidth }) => (
          <div className="masonry-item" key={tile.key} style={{ left, top, width: tileWidth }}>
            {renderTile(tile, top < 700, tile.key === firstPhoto)}
          </div>
        ))}
      </div>
    </div>
  );
}

function ProjectGallery({ project }: { project: Project }) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const closeViewer = () => {
    setViewerIndex(null);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  return (
    <>
      <Mosaic
        detail
        tiles={project.images.map(photo => ({ photo, key: photo.src }))}
        onPhotoOpen={(photo, button) => {
          const index = project.images.findIndex(image => image.src === photo.src);
          if (index < 0) return;
          trigger.current = button;
          setViewerIndex(index);
        }}
      />
      {viewerIndex !== null && (
        <PhotoLightbox project={project} initialIndex={viewerIndex} onClose={closeViewer} />
      )}
    </>
  );
}

function closeOverlay() {
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  window.dispatchEvent(new Event("hashchange"));
}

function returnToPortfolio(event: MouseEvent<HTMLAnchorElement>, resetSelector: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  closeOverlay();
  resetSelector();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "auto" }));
  });
}

export default function Portfolio({ projects }: { projects: Project[] }) {
  const hash = useSyncExternalStore(subscribeHash, getHash, () => "");
  const project = hash.startsWith("project/") ? projects.find((p) => p.slug === hash.slice(8)) : undefined;
  const section = hash === "contact" ? hash : undefined;
  const isOpen = Boolean(project || section);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [wordmarkImage, setWordmarkImage] = useState("");
  const [wordmarkActive, setWordmarkActive] = useState(false);
  const [mobileWordmarkImage, setMobileWordmarkImage] = useState(projects[0]?.cover.preview || projects[0]?.cover.src || "");
  const [selectorReset, setSelectorReset] = useState(0);
  const goToPortfolio = (event: MouseEvent<HTMLAnchorElement>) => {
    returnToPortfolio(event, () => setSelectorReset(value => value + 1));
  };

  const updateWordmark = (source: string) => {
    if (source) setWordmarkImage(source);
    setWordmarkActive(Boolean(source));
  };

  // Native focus is still needed for modal focus restoration and keyboard
  // navigation. Track input modality so touch taps and scrolls don't paint a
  // browser focus ring on a scroll region or an automatically focused button.
  useEffect(() => {
    const root = document.documentElement;
    const pointerMode = () => { delete root.dataset.keyboardNavigation; };
    const keyboardMode = (event: KeyboardEvent) => {
      if (["Tab", "Enter", " ", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
        root.dataset.keyboardNavigation = "true";
      }
    };
    document.addEventListener("pointerdown", pointerMode, { capture: true, passive: true });
    document.addEventListener("touchstart", pointerMode, { capture: true, passive: true });
    document.addEventListener("keydown", keyboardMode, true);
    return () => {
      document.removeEventListener("pointerdown", pointerMode, true);
      document.removeEventListener("touchstart", pointerMode, true);
      document.removeEventListener("keydown", keyboardMode, true);
      pointerMode();
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
      closeRef.current?.focus({ preventScroll: true });
    }
    if (!isOpen && dialog.open) dialog.close();
    if (isOpen) {
      const previous = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => { document.body.style.overflow = previous; };
    }
  }, [isOpen]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [hash]);

  const coverTiles: Tile[] = [{ intro: true, key: "intro" }, ...projects.map((p) => ({ photo: p.cover, project: p, key: p.slug }))];
  const projectIndex = project ? projects.indexOf(project) : -1;
  const previous = projectIndex > 0 ? projects[projectIndex - 1] : undefined;
  const next = projectIndex >= 0 && projectIndex < projects.length - 1 ? projects[projectIndex + 1] : undefined;

  return (
    <>
      <header className="site-header">
        <Link className="wordmark" href="/" onClick={goToPortfolio} aria-label="Luna Harst — portfolio">
          <span>Luna Harst</span>
          <span
            aria-hidden="true"
            className={`wordmark-texture desktop-wordmark-texture${wordmarkActive && !isOpen ? " is-active" : ""}`}
            style={wordmarkImage ? { backgroundImage: `url("${wordmarkImage}")` } : undefined}
          >Luna Harst</span>
          <span
            aria-hidden="true"
            className={`wordmark-texture mobile-wordmark-texture${mobileWordmarkImage && !isOpen ? " is-active" : ""}`}
            style={mobileWordmarkImage ? { backgroundImage: `url("${mobileWordmarkImage}")` } : undefined}
          >Luna Harst</span>
        </Link>
        <nav aria-label="Main navigation" className="navigation">
          <Link href="/" onClick={goToPortfolio} aria-current={!isOpen ? "page" : undefined}>Portfolio</Link>
          <a href="#contact">Contact</a>
        </nav>
      </header>

      <main id="portfolio" className="portfolio">
        <h1 className="sr-only">Luna Harst — Photography portfolio</h1>
        <div className="desktop-portfolio">
          <Mosaic tiles={coverTiles} onPreviewActivity={updateWordmark} />
        </div>
        <MobileProjectSelector projects={projects} openSlug={project?.slug} resetKey={selectorReset} onSelectionChange={setMobileWordmarkImage} />
      </main>

      <footer className="site-footer">
        <span>© {new Date().getFullYear()} Luna Harst</span>
        <a href="#contact">Contact</a>
      </footer>

      <dialog
        ref={dialogRef}
        className="overlay"
        aria-labelledby="overlay-title"
        onCancel={(event) => { if (event.target !== event.currentTarget) return; event.preventDefault(); closeOverlay(); }}
      >
        {isOpen && (
          <div className="overlay-shell">
            <header className="overlay-header">
              <Link href="/" className="overlay-brand" onClick={goToPortfolio}>Luna Harst</Link>
              <button ref={closeRef} className="close-button" onClick={closeOverlay} aria-label="Close and return to portfolio">
                <span>Close</span>
                <span className="close-icon" aria-hidden="true" />
              </button>
            </header>
            <div className="overlay-scroll" ref={scrollRef}>
              {project ? (
                <div className="project-detail">
                  <aside className="project-information">
                    <h2 id="overlay-title">{project.title}</h2>
                    {project.description && <p className="project-description">{project.description}</p>}
                    {project.credits?.length ? (
                      <div className="project-credits">{project.credits.map((credit) => <p key={credit}>{credit}</p>)}</div>
                    ) : null}
                    <p className="image-count">{project.images.length} {project.images.length === 1 ? "image" : "images"}</p>
                  </aside>
                  <div className="project-gallery">
                    <ProjectGallery key={project.slug} project={project} />
                    <nav className="project-navigation" aria-label="Browse projects">
                      {previous ? <a href={`#project/${previous.slug}`}><span>Previous project</span>{previous.title}</a> : <span />}
                      {next ? <a href={`#project/${next.slug}`}><span>Next project</span>{next.title}</a> : <span />}
                    </nav>
                  </div>
                </div>
              ) : (
                <div className="information-page">
                  <h2 id="overlay-title">Contact</h2>
                  <div className="information-body">
                    {profile.email && <p><a href={`mailto:${profile.email}`}>{profile.email}</a></p>}
                    {profile.instagram && <p><a href={profile.instagram} target="_blank" rel="noreferrer">Instagram</a></p>}
                    {!profile.email && !profile.instagram && <p>Contact details coming soon.</p>}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
