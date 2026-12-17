"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import type { Photograph, Project } from "@/data/projects";
import { profile } from "@/data/profile";
import { previewCrops } from "@/data/preview-crops";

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
          src={`/photos/${project.slug}-hover.webp`}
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

function Mosaic({ tiles, detail = false, onPreviewActivity }: {
  tiles: Tile[];
  detail?: boolean;
  onPreviewActivity?: PreviewActivity;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(detail ? 950 : 1280);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const measure = () => setWidth(Math.max(1, Math.round(node.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const rows = makeRows(tiles, width, detail);

  return (
    <div className={detail ? "mosaic detail-mosaic" : "mosaic"} ref={root}>
      {rows.map((row, rowIndex) => (
        <div
          className="mosaic-row"
          key={row.map(({ key }) => key).join("|")}
          style={{ gridTemplateColumns: row.map((tile) => `${ratio(tile)}fr`).join(" ") }}
        >
          {row.map((tile, index) => {
            if (tile.intro) return (
              <section className="intro-tile" key={tile.key} aria-label="About Luna Harst">
                <p className="intro-bio">{profile.bio}</p>
                <p className="intro-attribution">{profile.attribution}</p>
              </section>
            );
            const { photo, project, key } = tile;
            const introInOwnRow = tiles[0].intro === true && rows[0].length === 1;
            const eager = rowIndex === (introInOwnRow ? 1 : 0);
            const priority = eager && index === (tiles[0].intro && !introInOwnRow ? 1 : 0);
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
          })}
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
