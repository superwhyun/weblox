import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const ROOT = new URL("../src/", import.meta.url);
const files = readdirSync(ROOT, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
const importsOf = (file: string): string[] =>
  [...readFileSync(new URL(file, ROOT), "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]!);
const inThree = (file: string): boolean => file.startsWith("client/three/");

test("only the Three.js folder depends on Three.js", () => {
  const offenders = files.filter((f) => !inThree(f) && importsOf(f).some((i) => /^three(\/|$)/.test(i)));
  expect(files.some(inThree)).toBe(true);
  expect(offenders).toEqual([]);
});

test("only main.ts chooses the graphics engine", () => {
  const users = files.filter((f) => !inThree(f) && importsOf(f).some((i) => i.includes("/three/")));
  expect(users).toEqual(["client/main.ts"]);
});

test("game rules depend on neither the client nor the server", () => {
  const offenders = files.filter((f) => f.startsWith("shared/") && importsOf(f).some((i) => /\/(client|server)\//.test(i)));
  expect(offenders).toEqual([]);
});
