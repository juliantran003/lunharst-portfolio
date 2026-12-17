// Fractional edge trims for the homepage only. Project galleries always
// display the complete photographs, including their original film borders.
export type PreviewCrop = { top: number; right: number; bottom: number; left: number };

export const previewCrops: Record<string, PreviewCrop> = {
  "maison-cleo": { top: 0, right: 0.009, bottom: 0, left: 0 },
  "darjeeling-summer-2026": { top: 0.012, right: 0.012, bottom: 0.015, left: 0.029 },
  "alice-x-pierre": { top: 0.036, right: 0.005, bottom: 0.018, left: 0.018 },
  "la-chambre-des-abeilles": { top: 0.015, right: 0.01, bottom: 0.012, left: 0.014 },
  "double-magazine": { top: 0.005, right: 0.015, bottom: 0, left: 0 },
  "lou-lampros-in-her-home-paris": { top: 0.018, right: 0.011, bottom: 0.009, left: 0.015 },
  "darjeeling-winter-2024": { top: 0.018, right: 0.018, bottom: 0.016, left: 0.014 },
  "rouje-ski-prune": { top: 0.004, right: 0.007, bottom: 0, left: 0.012 },
  "darjeeling-winter-2025": { top: 0.025, right: 0.028, bottom: 0.048, left: 0.08 },
  "vogue-scandinavia": { top: 0, right: 0.009, bottom: 0, left: 0 },
  "darjeeling-summer-2024": { top: 0.028, right: 0.028, bottom: 0.031, left: 0.032 },
  "portraits-2020-2026": { top: 0, right: 0, bottom: 0, left: 0.014 },
  "rouje-jean-ben": { top: 0.01, right: 0, bottom: 0, left: 0 },
  "darjeeling-summer-2025": { top: 0.024, right: 0.034, bottom: 0.042, left: 0.023 },
  "clergerie": { top: 0.04, right: 0, bottom: 0.042, left: 0.006 },
  "fruity-booty-underwear": { top: 0.043, right: 0.005, bottom: 0.041, left: 0.005 },
  "prune-milo": { top: 0.041, right: 0.042, bottom: 0.033, left: 0.043 },
  "alice-moireau-x-olivet": { top: 0.017, right: 0.011, bottom: 0.016, left: 0.014 },
  "prune-pauchet-in-the-south": { top: 0.022, right: 0.025, bottom: 0.02, left: 0.025 },
};
