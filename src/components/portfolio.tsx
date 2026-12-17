"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type CSSProperties } from "react";
import type { Photograph, Project } from "@/data/projects";
import { profile } from "@/data/profile";
import { previewCrops } from "@/data/preview-crops";
import hoverLayouts from "@/data/hover-layouts.json";

type PhotoTile = { photo: Photograph; project?: Project; key: string; intro?: false };
type Tile = PhotoTile | { intro: true; key: string };
type PreviewActivity = (source: string) => void;
type HoverCell = { left: number; top: number; width: number; height: number };
type HoverLayout = { width: number; height: number; cells: HoverCell[] };
const layouts: Record<string, HoverLayout> = hoverLayouts;
const percent = (numerator: number, denominator: number) => `${100 * numerator / denominator}%`;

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
  const layout = layouts[project.slug];
  const firstCell = layout?.cells[0];
  const mosaicSource = `/photos/${project.slug}-hover.webp`;
  const canAnimate = Boolean(layout && layout.cells.length > 1 && mosaicLoaded && loaded && entered);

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
  const tileStyle: CSSProperties = { aspectRatio: ratio(tile) };
  if (layout && firstCell) {
    Object.assign(tileStyle, {
      "--cover-left": percent(firstCell.left, layout.width),
      "--cover-top": percent(firstCell.top, layout.height),
      "--cover-width": percent(firstCell.width, layout.width),
      "--cover-height": percent(firstCell.height, layout.height),
      "--cover-position-y": ratio(tile) < 1 && firstCell.width / firstCell.height > ratio(tile) ? "0%" : "50%",
    });
  }

  return (
    <a
      ref={ref}
      className={`project-tile${canAnimate ? " mosaic-ready" : ""}`}
      style={tileStyle}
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
      <span className="cover-frame">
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
      </span>
      {layout && layout.cells.length > 1 && (
        <>
          <Image
            src={mosaicSource}
            alt=""
            aria-hidden="true"
            fill
            unoptimized
            loading="lazy"
            fetchPriority="low"
            onLoad={() => setMosaicLoaded(true)}
            className="hover-mosaic-preloader"
          />
          {mosaicLoaded && layout.cells.slice(1).map((cell, index) => (
            <span
              className="hover-mosaic-cell"
              aria-hidden="true"
              key={index}
              style={{
                left: percent(cell.left, layout.width),
                top: percent(cell.top, layout.height),
                width: percent(cell.width, layout.width),
                height: percent(cell.height, layout.height),
                backgroundImage: `url("${mosaicSource}")`,
                backgroundSize: `${percent(layout.width, cell.width)} ${percent(layout.height, cell.height)}`,
                backgroundPosition: `${layout.width === cell.width ? "0%" : percent(cell.left, layout.width - cell.width)} ${layout.height === cell.height ? "0%" : percent(cell.top, layout.height - cell.height)}`,
                "--reveal-delay": `${330 + index * 68}ms`,
              } as CSSProperties}
            />
          ))}
        </>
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

type MosaicColumn = { tiles: Tile[]; width: number };
type MosaicBand = MosaicColumn[];

// Build flush, interlocking bands of tall photographs and shorter stacks.
// A stack's height is width × the sum of inverse aspect ratios, plus its
// gutters; solving for a common band height keeps every cover undistorted.
function makeBands(tiles: Tile[], width: number, gap: number): MosaicBand[] {
  if (!tiles.length) return [];
  if (width < 560 && tiles[0].intro) {
    return [[{ tiles: [tiles[0]], width }], ...makeBands(tiles.slice(1), width, gap)];
  }
  const patterns = width < 560
    ? [[1, 2], [2, 1], [1, 1], [1]]
    : width < 940
      ? [[1, 2], [2, 1], [1, 2, 1], [2, 1, 1], [1, 1, 2], [1, 1, 1], [1, 1], [1]]
      : [[1, 2, 1], [2, 1, 1], [1, 1, 2], [1, 2, 2], [2, 1, 2], [2, 2, 1],
          [1, 2, 1, 1], [1, 1, 2, 1], [1, 1, 1, 2], [2, 1, 1, 1], [1, 2, 1, 2],
          [2, 1, 2, 1], [1, 1, 1], [1, 1], [1]];
  const target = width < 560 ? width * .78 : width < 940 ? width * .53 : Math.min(630, width * .415);
  const minWidth = Math.min(width * .25, width < 940 ? 138 : 170);
  const n = tiles.length;
  const costs = Array<number>(n + 1).fill(Infinity);
  const choices: { band: MosaicBand; next: number }[] = [];
  costs[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    for (let patternIndex = 0; patternIndex < patterns.length; patternIndex++) {
      const pattern = patterns[patternIndex];
      const count = pattern.reduce((sum, num) => sum + num, 0);
      if (i + count > n || (tiles[i].intro && pattern[0] !== 1)) continue;
      let cursor = i;
      const groups = pattern.map((num) => {
        const group = tiles.slice(cursor, cursor + num);
        cursor += num;
        return group;
      });
      const sums = groups.map((group) => group.reduce((sum, tile) => sum + 1 / ratio(tile), 0));
      const available = width - gap * (groups.length - 1);
      const height = (available + groups.reduce((sum, group, j) => sum + (group.length - 1) * gap / sums[j], 0))
        / sums.reduce((sum, value) => sum + 1 / value, 0);
      const columns = groups.map((group, j) => ({
        tiles: group,
        width: (height - (group.length - 1) * gap) / sums[j],
      }));
      if (columns.some((column) => column.width <= 0)) continue;
      const rhythm = width >= 940 ? [1.22, .90, 1.08, .86, 1.16][i % 5] : 1;
      const desired = tiles[i].intro ? target * (width >= 940 ? 1.25 : 1.1) : target * rhythm;
      let cost = Math.pow(Math.log(height / desired), 2);
      if (!pattern.some((num) => num > 1)) cost += .28;
      if (width >= 940 && pattern.length !== (rhythm > 1.05 ? 3 : 4)) cost += .10;
      if (pattern.length === 1 && n > 1) cost += .65;
      for (const column of columns) {
        if (column.width < minWidth) cost += 1.4 * Math.pow((minWidth - column.width) / minWidth, 2);
        if (width >= 940 && column.width > width * .49) cost += .35;
      }
      // Deterministic variation breaks ties without reshuffling projects.
      cost += .025 * ((i * 17 + patternIndex * 31) % 11) / 11;
      if (cost + costs[i + count] < costs[i]) {
        costs[i] = cost + costs[i + count];
        choices[i] = { band: columns, next: i + count };
      }
    }
  }
  const bands: MosaicBand[] = [];
  for (let i = 0; i < n; i = choices[i].next) bands.push(choices[i].band);
  return bands;
}

function Mosaic({ tiles, detail = false, onPreviewActivity }: {
  tiles: Tile[];
  detail?: boolean;
  onPreviewActivity?: PreviewActivity;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(detail ? 950 : 1280);
  const [gap, setGap] = useState(12);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const measure = () => {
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
      </figure>
    );
  };

  if (detail) {
    const rows = makeRows(tiles, width, true);
    return (
      <div className="mosaic detail-mosaic" ref={root}>
        {rows.map((row, rowIndex) => (
          <div
            className="mosaic-row"
            key={row.map(({ key }) => key).join("|")}
            style={{ gridTemplateColumns: row.map((tile) => `${ratio(tile)}fr`).join(" ") }}
          >
            {row.map((tile, index) => renderTile(tile, rowIndex === 0, rowIndex === 0 && index === 0))}
          </div>
        ))}
      </div>
    );
  }

  const bands = makeBands(tiles, width, gap);
  const firstPhoto = tiles.find((tile) => !tile.intro)?.key;
  const firstImageBand = bands.findIndex((band) => band.some((column) => column.tiles.some((tile) => !tile.intro)));
  return (
    <div className="mosaic landing-mosaic" ref={root}>
      {bands.map((band, bandIndex) => (
        <div
          className="mosaic-band"
          key={band.flatMap((column) => column.tiles.map(({ key }) => key)).join("|")}
          style={{ gridTemplateColumns: band.map((column) => `minmax(0,${column.width}fr)`).join(" ") }}
        >
          {band.map((column) => (
            <div className="mosaic-stack" key={column.tiles.map(({ key }) => key).join("|")}>
              {column.tiles.map((tile) => renderTile(tile, bandIndex === firstImageBand, tile.key === firstPhoto))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function closeOverlay() {
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  window.dispatchEvent(new Event("hashchange"));
}

function returnToPortfolio(event: MouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  closeOverlay();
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

  const updateWordmark = (source: string) => {
    if (source) setWordmarkImage(source);
    setWordmarkActive(Boolean(source));
  };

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
        <Link className="wordmark" href="/" onClick={returnToPortfolio} aria-label="Luna Harst — portfolio">
          <span>Luna Harst</span>
          <span
            aria-hidden="true"
            className={`wordmark-texture${wordmarkActive && !isOpen ? " is-active" : ""}`}
            style={wordmarkImage ? { backgroundImage: `url("${wordmarkImage}")` } : undefined}
          >Luna Harst</span>
        </Link>
        <nav aria-label="Main navigation" className="navigation">
          <Link href="/" onClick={returnToPortfolio} aria-current={!isOpen ? "page" : undefined}>Portfolio</Link>
          <a href="#contact">Contact</a>
        </nav>
      </header>

      <main id="portfolio" className="portfolio">
        <h1 className="sr-only">Luna Harst — Photography portfolio</h1>
        <Mosaic tiles={coverTiles} onPreviewActivity={updateWordmark} />
      </main>

      <footer className="site-footer">
        <span>© {new Date().getFullYear()} Luna Harst</span>
        <a href="#contact">Contact</a>
      </footer>

      <dialog
        ref={dialogRef}
        className="overlay"
        aria-labelledby="overlay-title"
        onCancel={(event) => { event.preventDefault(); closeOverlay(); }}
      >
        {isOpen && (
          <div className="overlay-shell">
            <header className="overlay-header">
              <Link href="/" className="overlay-brand" onClick={returnToPortfolio}>Luna Harst</Link>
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
                    <Mosaic key={project.slug} detail tiles={project.images.map((photo) => ({ photo, key: photo.src }))} />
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
