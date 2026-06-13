import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function pct(num: number, den: number): number {
  if (den <= 0) return 0;
  return Math.round((num / den) * 100);
}

// Map an internal rating to a human-readable tier (LeetCode-style bands).
export function ratingTier(rating: number): { label: string; color: string } {
  if (rating >= 4000) return { label: "Elite", color: "text-fuchsia-400" };
  if (rating >= 3000) return { label: "Master", color: "text-amber-400" };
  if (rating >= 2500) return { label: "Expert", color: "text-violet-400" };
  if (rating >= 2000) return { label: "Advanced", color: "text-sky-400" };
  if (rating >= 1500) return { label: "Proficient", color: "text-emerald-400" };
  if (rating >= 1000) return { label: "Developing", color: "text-lime-400" };
  return { label: "Beginner", color: "text-zinc-400" };
}
