import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { prepareHoverMosaics } from "./prepare-hover-mosaics.mjs";

// The optimized WebPs are losslessly stored in small ZIP bundles in Git.
// Extract them as ordinary public assets before each development/production build.
const root = fileURLToPath(new URL("..", import.meta.url));
const source = join(root, "media-packs");
const destination = join(root, "public", "photos");
await mkdir(destination, { recursive: true });
const bundles = (await readdir(source)).filter((name) => name.endsWith(".zip")).sort();
const seen = new Set();
for (const bundle of bundles) {
  const entries = unzipSync(new Uint8Array(await readFile(join(source, bundle))));
  for (const [name, bytes] of Object.entries(entries)) {
    if (name !== basename(name) || !/^[a-z0-9-]+\.webp$/.test(name)) throw new Error(`Invalid image name: ${name}`);
    if (seen.has(name)) throw new Error(`Duplicate image: ${name}`);
    seen.add(name);
    await writeFile(join(destination, name), bytes);
  }
}
const projects = JSON.parse(await readFile(join(root, "src", "data", "projects.json"), "utf8"));
const expected = new Set(projects.flatMap(({ cover, images }) => [cover.preview || cover.src, ...images.map((image) => image.src)].map((path) => basename(path))));
for (const image of expected) {
  if (!seen.has(image)) throw new Error(`Missing gallery asset: ${image}`);
}
console.log(`Prepared ${seen.size} photographs and previews for ${projects.length} projects.`);

const crops = JSON.parse(await readFile(join(root, "src", "data", "preview-crops.json"), "utf8"));
const layouts = await prepareHoverMosaics(projects, destination, crops);
await writeFile(join(root, "src", "data", "hover-layouts.json"), JSON.stringify(layouts) + "\n");
