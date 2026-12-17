"use client";

import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Photograph, Project } from "@/data/projects";
import { profile } from "@/data/profile";

type Tile = { photo: Photograph; project?: Project; key: string };

const getHash = () => window.location.hash.slice(1);
const subscribeHash = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  window.addEventListener("popstate", fn);
  return () => {
    window.removeEventListener("hashchange", fn);
    window.removeEventListener("popstate", fn);
  };
};

function ratio(photo: Photograph) {
  return photo.width / photo.height;
}

// Pack consecutive photographs into justified rows. Images retain their original
// aspect ratios; the row heights alternate naturally with the subject matter.
function makeRows(tiles: Tile[], width: number, detail = false): Tile[][] {
  if (!tiles.length) return [];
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
      sum += ratio(tiles[i + count - 1].photo);
      const h = (width - gap * (count - 1)) / sum;
      const heightPenalty = Math.pow(Math.log(Math.max(h, 1) / rowTarget), 2);
      let penalty = heightPenalty + (editorial ? 0.035 * Math.pow(count - idealCount, 2) : 0);
      if (width >= 940 && count === 1 && ratio(tiles[i].photo) < 1.3) penalty += 1.2;
      if (width < 560 && count === 1 && ratio(tiles[i].photo) < 0.9) penalty += 0.16;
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

function Mosaic({ tiles, detail = false }: { tiles: Tile[]; detail?: boolean }) {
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
          style={{ gridTemplateColumns: row.map(({ photo }) => `${ratio(photo)}fr`).join(" ") }}
        >
          {row.map(({ photo, project, key }, index) => {
            const source = project ? photo.preview || photo.src : photo.src;
            const image = (
              <Image
                src={source}
                alt={photo.alt}
                width={photo.width}
                height={photo.height}
                unoptimized
                loading={rowIndex < 1 && index < 3 ? "eager" : "lazy"}
                fetchPriority={rowIndex === 0 && index === 0 ? "high" : "auto"}
                className="photograph"
              />
            );
            return project ? (
              <a
                key={key}
                className="project-tile"
                href={`#project/${project.slug}`}
                aria-label={`View ${project.title}`}
              >
                {image}
                <span className="project-label">{project.title}</span>
              </a>
            ) : (
              <figure className="gallery-tile" key={key}>{image}</figure>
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

export default function Portfolio({ projects }: { projects: Project[] }) {
  const hash = useSyncExternalStore(subscribeHash, getHash, () => "");
  const project = hash.startsWith("project/") ? projects.find((p) => p.slug === hash.slice(8)) : undefined;
  const section = hash === "about" || hash === "contact" ? hash : undefined;
  const isOpen = Boolean(project || section);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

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

  const coverTiles = projects.map((p) => ({ photo: p.cover, project: p, key: p.slug }));
  const projectIndex = project ? projects.indexOf(project) : -1;
  const previous = projectIndex > 0 ? projects[projectIndex - 1] : undefined;
  const next = projectIndex >= 0 && projectIndex < projects.length - 1 ? projects[projectIndex + 1] : undefined;

  return (
    <>
      <header className="site-header">
        <a className="wordmark" href="#" aria-label="Luna Harst — portfolio">Luna Harst</a>
        <nav aria-label="Main navigation" className="navigation">
          <a href="#" aria-current={!isOpen ? "page" : undefined}>Portfolio</a>
          <a href="#about">About</a>
          <a href="#contact">Contact</a>
        </nav>
      </header>

      <main id="portfolio" className="portfolio">
        <h1 className="sr-only">Luna Harst — Photography portfolio</h1>
        {projects.length ? <Mosaic tiles={coverTiles} /> : null}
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
              <a href="#" className="overlay-brand" onClick={(event) => { event.preventDefault(); closeOverlay(); }}>Luna Harst</a>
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
              ) : section === "about" ? (
                <div className="information-page">
                  <h2 id="overlay-title">About</h2>
                  <div className="information-body">
                    <p className="intro-name">{profile.name}</p>
                    <p>{profile.profession}</p>
                    {profile.bio && <p className="bio">{profile.bio}</p>}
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
