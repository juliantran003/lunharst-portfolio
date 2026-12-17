import data from "./preview-crops.json";

// Fractional edge trims for the homepage only. Project galleries always
// display the complete photographs, including their original film borders.
export type PreviewCrop = { top: number; right: number; bottom: number; left: number };
export const previewCrops: Record<string, PreviewCrop> = data;
