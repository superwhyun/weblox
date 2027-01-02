import type { AddressInfo } from "node:net";
import express from "express";
import { expect, test } from "vitest";
import { versionApi } from "../src/server/version.ts";
import { describeBuild, VERSION_PATH } from "../src/shared/build.ts";

const BUILD = { commit: "dbfe9bb", at: Date.UTC(2027, 0, 2, 15, 5) };

test("the time of the update is shown in Korean time", () => {
  expect(describeBuild(BUILD)).toBe("버전 dbfe9bb · 2027-01-03 00:05 업데이트");
  expect(describeBuild(null)).toBe("개발 서버");
});

test.each([[BUILD, BUILD], [undefined, null]])("the server tells which build it runs", async (build, wanted) => {
  const server = express().use(versionApi(build)).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${VERSION_PATH}`);
  server.close();
  expect(answer.headers.get("cache-control")).toBe("no-store");
  expect(await answer.json()).toEqual({ build: wanted });
});
