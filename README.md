# Luna Harst — Photography Portfolio

A responsive Next.js photography portfolio with 40 projects and 306 photographs.

## Local development

Use Node.js 22 and npm:

```sh
npm ci
npm run dev
```

Open http://localhost:3000.

## Editing the portfolio

- `src/data/projects.json` — project titles, first-image previews, ordered galleries, and optional descriptions/credits.
- `src/data/profile.ts` — photographer name, biography, contact email and Instagram.
- `media-packs/` — small ZIP archives containing optimized WebP photographs and previews. The prebuild/predev script extracts them into `public/photos/` and checks every referenced image. To replace or add a photograph, update its archive and project data.
- `src/app/globals.css` — typography, spacing, responsive layout and transitions.

The gallery order follows the photographer's filenames; the first numbered photograph is the cover. Project URLs use shareable hash links, so the overlays can be linked directly.

## Checks

```sh
npm run lint
npm run build
```

## Deployment

Netlify builds the production site from the repository's `main` branch using `netlify.toml`.
