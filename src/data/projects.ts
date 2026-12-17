import data from "./projects.json";

export type Photograph = {
  src: string;
  width: number;
  height: number;
  alt: string;
  preview?: string;
};

export type Project = {
  slug: string;
  title: string;
  description?: string;
  credits?: string[];
  cover: Photograph;
  images: Photograph[];
};

export const projects = data as Project[];
