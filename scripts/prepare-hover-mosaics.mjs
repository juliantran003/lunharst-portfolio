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

// A slicing layout is composed of adjacent horizontal or vertical groups.
// Every node has an affine height H(W) = aW + b, accounting for its gutters.
// This lets us pack photos without stretching them or cutting into subjects.
function packingTrees(images, gap) {
  if (images.length === 1) {
    const image = images[0];
    return [{ image, a: image.height / image.width, b: 0 }];
  }
  const trees = [];
  for (let split = 1; split < images.length; split++) {
    for (const first of packingTrees(images.slice(0, split), gap)) {
      for (const second of packingTrees(images.slice(split), gap)) {
        trees.push({ first, second, axis: "vertical", a: first.a + second.a, b: first.b + second.b + gap });
        const a = 1 / (1 / first.a + 1 / second.a);
        trees.push({
          first, second, axis: "horizontal", a,
          b: a * (first.b / first.a + second.b / second.a - gap),
        });
      }
    }
  }
  return trees;
}

function place(tree, left, top, width, gap, cells) {
  const height = tree.a * width + tree.b;
  if (width <= 0 || height <= 0) return false;
  if (tree.image) {
    cells.push({ image: tree.image, left, top, width, height });
    return true;
  }
  if (tree.axis === "vertical") {
    const firstHeight = tree.first.a * width + tree.first.b;
    return place(tree.first, left, top, width, gap, cells)
      && place(tree.second, left, top + firstHeight + gap, width, gap, cells);
  }
  const firstWidth = (height - tree.first.b) / tree.first.a;
  return place(tree.first, left, top, firstWidth, gap, cells)
    && place(tree.second, left + firstWidth + gap, top, width - firstWidth - gap, gap, cells);
}

function plan(images, width, height, gap) {
  let best;
  // Keep the original cover and numbered order; a smaller selection is allowed
  // only when it makes an appreciably better composition.
  for (let mask = 0; mask < 2 ** (images.length - 1); mask++) {
    const chosen = [images[0], ...images.slice(1).filter((_, index) => mask & (1 << index))];
    if (chosen.length < Math.min(3, images.length)) continue;
    for (const tree of packingTrees(chosen, gap)) {
      const fitWidth = Math.min(width, (height - tree.b) / tree.a);
      const fitHeight = tree.a * fitWidth + tree.b;
      if (fitWidth <= 0 || fitHeight <= 0) continue;
      const cells = [];
      if (!place(tree, (width - fitWidth) / 2, (height - fitHeight) / 2, fitWidth, gap, cells)) continue;
      // Favor layouts close to the cover aspect ratio so edge-to-edge
      // placement needs as little cropping as possible.
      const occupied = fitWidth * fitHeight / (width * height);
      let score = 6 * (1 - Math.min(1, occupied)) + .11 * (images.length - chosen.length);
      for (const cell of cells) {
        const area = cell.width * cell.height / (width * height);
        score += .055 * Math.pow(Math.log(Math.max(.001, area * chosen.length)), 2) / chosen.length;
        if (area < .055) score += 4 * (.055 - area);
        if (cell.width < width * .13 || cell.height < height * .13) score += .23;
      }
      if (!best || score < best.score) best = { cells, score, fitWidth, fitHeight };
    }
  }
  if (!best) throw new Error("Could not arrange hover photographs");
  // Snap shared boundaries to the same pixel and expand the composed layout
  // to the entire canvas. The photo itself will use proportional cover scaling,
  // never a stretched resize. Start with a complete edge-to-edge partition;
  // the rendering step reserves narrow gutters only on shared internal edges.
  const { cells, fitWidth, fitHeight } = best;
  const leftOffset = (width - fitWidth) / 2;
  const topOffset = (height - fitHeight) / 2;
  const x = (value) => Math.round((value - leftOffset) * width / fitWidth);
  const y = (value) => Math.round((value - topOffset) * height / fitHeight);
  return cells.map(cell => {
    const left = x(cell.left), top = y(cell.top);
    return { image: cell.image, left, top,
      width: x(cell.left + cell.width) - left,
      height: y(cell.top + cell.height) - top };
  });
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
    const gap = 8; // Eight pixels in a 1000px contact sheet (a thin gutter on screen).
    const selected = await Promise.all(selections(project.images).map(async (image) => {
      const path = join(destination, basename(image.src));
      const crop = image.src === project.cover.src
        ? coverCrop ?? { top: 0, right: 0, bottom: 0, left: 0 }
        : scanCrops[basename(image.src)] ?? await scanBorder(path);
      return withCrop(image, crop);
    }));
    // Keep the original slicing arrangement, including its full-bleed outer
    // perimeter. Split the gutter evenly between adjacent photos, never between
    // a photograph and the outer boundary.
    const packed = plan(selected, width, height, 0);
    const coverage = new Uint8Array(width * height);
    for (const cell of packed) {
      if (cell.left < 0 || cell.top < 0 || cell.left + cell.width > width || cell.top + cell.height > height) {
        throw new Error(`Hover mosaic cell outside canvas: ${project.slug}`);
      }
      for (let y = cell.top; y < cell.top + cell.height; y++) {
        for (let x = cell.left; x < cell.left + cell.width; x++) coverage[y * width + x]++;
      }
    }
    if (coverage.some(pixel => pixel !== 1)) throw new Error(`Hover mosaic partition has gaps or overlaps: ${project.slug}`);

    const half = gap / 2;
    const cells = packed.map(cell => {
      const leftInset = cell.left > 0 ? half : 0;
      const topInset = cell.top > 0 ? half : 0;
      const rightInset = cell.left + cell.width < width ? half : 0;
      const bottomInset = cell.top + cell.height < height ? half : 0;
      const box = {
        ...cell,
        left: cell.left + leftInset,
        top: cell.top + topInset,
        width: cell.width - leftInset - rightInset,
        height: cell.height - topInset - bottomInset,
      };
      if (box.width <= 0 || box.height <= 0) throw new Error(`Hover gutter leaves an empty cell: ${project.slug}`);
      return box;
    });
    const prepared = await Promise.all(cells.map(async (cell) => {
      const boxWidth = cell.width;
      const boxHeight = cell.height;
      const { data: input, info } = await sharp(join(destination, basename(cell.image.src)))
        .extract(cell.image.extract)
        .resize(boxWidth, boxHeight, { fit: "cover", position: "centre" })
        .png({ compressionLevel: 1 })
        .toBuffer({ resolveWithObject: true });
      return {
        input,
        left: cell.left,
        top: cell.top,
        width: info.width,
        height: info.height,
        image: basename(cell.image.src),
        sourceWidth: cell.image.width,
        sourceHeight: cell.image.height,
      };
    }));
    const layers = prepared.map(({ input, left, top }) => ({ input, left, top }));
    layouts[project.slug] = {
      width, height, gap,
      cells: prepared.map(({ left, top, width, height, image, sourceWidth, sourceHeight }) =>
        ({ left, top, width, height, image, sourceWidth, sourceHeight })),
    };
    await sharp({ create: { width, height, channels: 3, background: "#ddd9d3" } })
      .composite(layers)
      .webp({ quality: 79 })
      .toFile(join(destination, `${project.slug}-hover.webp`));
  }
  console.log(`Prepared ${projects.length} lightweight hover mosaics.`);
  return layouts;
}
