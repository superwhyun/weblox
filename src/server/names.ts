import { MAX_NAME_LENGTH } from "../shared/constants.ts";

/** Turns whatever the client sent into a short, printable display name. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") { return "플레이어"; }
  const text = raw.replace(/[\p{C}\p{Z}]+/gu, " ").trim();
  return [...text].slice(0, MAX_NAME_LENGTH).join("").trim() || "플레이어";
}
