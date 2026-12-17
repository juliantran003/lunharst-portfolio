import sharp from "sharp";
import { basename, join } from "node:path";

// Sharp is already installed by Next.js for its image pipeline. Build the
// contact sheets from the existing WebPs, without touching gallery originals.
function selections(images) {
  if (images.length <= 6) return images;
  return Array.from({ length: 6 }, (_, index) =>
    images[Math.round(index * (images.length - 1) / 5)]
  );
}

function partitions(images) {
  if (!images.length) return [[]];
  return Array.from({ length: Math.min(3, images.length) }, (_, index) => index + 1)
    .flatMap((count) => partitions(images.slice(count)).map((rows) => [images.slice(0, count), ...rows]));
}

function plan(images, width, height, gap) {
  let best;
  for (const rows of partitions(images)) {
    const sums = rows.map((row) => row.reduce((sum, image) => sum + image.width / image.height, 0));
    const naturalHeights = rows.map((row, index) => (width - gap * (row.length - 1)) / sums[index]);
    const available = height - gap * (rows.length - 1);
    const scale = available / naturalHeights.reduce((sum, h) => sum + h, 0);
    const sizes = naturalHeights.map((h) => h * scale);
    // Prefer an evenly balanced contact sheet with minimal cropping.
    let score = Math.abs(Math.log(scale)) * 2;
    for (const size of sizes) {
      const share = size / height;
      if (share > 0.62) score += (share - 0.62) * 5;
      if (share < 0.16) score += (0.16 - share) * 5;
    }
    if (rows.length === 1 && images.length > 2) score += 1;
    if (!best || score < best.score) best = { rows, sums, sizes, score };
  }
  const cells = [];
  let top = 0;
  for (let r = 0; r < best.rows.length; r++) {
    const row = best.rows[r];
    const h = r === best.rows.length - 1 ? height - top : Math.round(best.sizes[r]);
    const available = width - gap * (row.length - 1);
    let left = 0;
    for (let i = 0; i < row.length; i++) {
      const image = row[i];
      const w = i === row.length - 1 ? width - left : Math.round(available * (image.width / image.height) / best.sums[r]);
      cells.push({ image, top, left, width: w, height: h });
      left += w + gap;
    }
    top += h + gap;
  }
  return cells;
}

// Identify only short, nearly uniform white or black edge bands ending at an
// abrupt transition. Do not trim broad studio backgrounds or dark scenes.
async function scanBorder(path) {
  const { data, info } = await sharp(path).resize({ width: 320, height: 320, fit: "inside" })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const trim = (vertical, reverse) => {
    const depth = vertical ? width : height;
    const span = vertical ? height : width;
    const max = Math.floor(depth * 0.045);
    const edgeTone = (offset) => {
      let light = 0, dark = 0;
      for (let i = Math.floor(span * 0.12); i < Math.ceil(span * 0.88); i++) {
        const position = reverse ? depth - 1 - offset : offset;
        const x = vertical ? position : i;
        const y = vertical ? i : position;
        const pixel = (y * width + x) * channels;
        const r = data[pixel], g = data[pixel + 1], b = data[pixel + 2];
        if (Math.min(r, g, b) > 232) light++;
        if (Math.max(r, g, b) < 27) dark++;
      }
      const count = Math.ceil(span * 0.88) - Math.floor(span * 0.12);
      return light / count >= 0.96 ? "light" : dark / count >= 0.96 ? "dark" : "";
    };
    const tone = edgeTone(0);
    if (!tone) return 0;
    let edge = 1;
    while (edge <= max && edgeTone(edge) === tone) edge++;
    // A line that continues deep into the image is likely part of the subject.
    return edge >= 2 && edge <= max ? (edge + 1) / depth : 0;
  };
  return { top: trim(false, false), right: trim(true, true), bottom: trim(false, true), left: trim(true, false) };
}

function withCrop(image, crop) {
  const left = Math.round(image.width * crop.left);
  const top = Math.round(image.height * crop.top);
  const width = image.width - left - Math.round(image.width * crop.right);
  const height = image.height - top - Math.round(image.height * crop.bottom);
  return { ...image, width, height, extract: { left, top, width, height } };
}

// Scan annotations and irregular borders need individual trims rather than
// the uniform-band detector. These values affect only the tiny contact sheets.
const scanCrops = {
  "darjeeling-winter-2025-03.webp": { top: .035, right: .055, bottom: .015, left: .044 },
  "darjeeling-winter-2025-05.webp": { top: .028, right: .052, bottom: .031, left: .018 },
  "darjeeling-winter-2025-08.webp": { top: .065, right: .067, bottom: .065, left: .061 },
  "darjeeling-winter-2025-10.webp": { top: .02, right: .008, bottom: .023, left: .008 },
  "darjeeling-summer-2024-06.webp": { top: .012, right: .009, bottom: .016, left: .014 },
  "darjeeling-summer-2024-09.webp": { top: .025, right: .022, bottom: .027, left: .065 },
  "darjeeling-summer-2024-11.webp": { top: .018, right: .025, bottom: .022, left: .02 },
  "darjeeling-summer-2024-14.webp": { top: .02, right: .018, bottom: .012, left: .012 },
};

export async function prepareHoverMosaics(projects, destination, crops) {
  const layouts = {};
  for (const project of projects) {
    if (!project.images.length) continue;
    const coverCrop = crops[project.slug];
    const cover = coverCrop ? withCrop(project.cover, coverCrop) : project.cover;
    const aspect = cover.width / cover.height;
    const width = Math.round(1000 * Math.min(1, aspect));
    const height = Math.round(1000 * Math.min(1, 1 / aspect));
    const gap = 4;
    const selected = await Promise.all(selections(project.images).map(async (image) => {
      const path = join(destination, basename(image.src));
      const crop = image.src === project.cover.src && coverCrop
        ? coverCrop : scanCrops[basename(image.src)] ?? await scanBorder(path);
      return withCrop(image, crop);
    }));
    const cells = plan(selected, width, height, gap);
    layouts[project.slug] = { width, height, cells: cells.map(({ left, top, width, height }) => ({ left, top, width, height })) };
    const layers = await Promise.all(cells.map(async (cell) => ({
      input: await sharp(join(destination, basename(cell.image.src)))
        .extract(cell.image.extract)
        .resize(cell.width, cell.height, {
          fit: "cover",
          // Keep heads in frame when portrait photographs become shorter cells.
          position: cell.image.height > cell.image.width &&
            cell.height / cell.width < cell.image.height / cell.image.width ? "north" : "centre",
        })
        .toBuffer(),
      left: cell.left,
      top: cell.top,
    })));
    await sharp({ create: { width, height, channels: 3, background: "#ddd9d3" } })
      .composite(layers)
      .webp({ quality: 79 })
      .toFile(join(destination, `${project.slug}-hover.webp`));
  }
  console.log(`Prepared ${projects.length} lightweight hover mosaics.`);
  return layouts;
}
