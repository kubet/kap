import { expect, test } from "bun:test";

const on = (env: Record<string, string>) => Bun.spawnSync([process.execPath, "-e", `console.log((await import("${import.meta.dir}/../src/sources/index.ts")).WEB.join())`], { env: { PATH: process.env.PATH!, ...env } }).stdout.toString().trim().split(",");

test("paid sources are off unless the user turns them on", () => {
  for (const env of [{}, { KAP_SOURCES: "" }] as Record<string, string>[]) { expect(on(env)).toContain("wikipedia"); expect(on(env)).not.toContain("web"); expect(on(env)).not.toContain("x"); }
  expect(on({ KAP_WEB_SEARCH: "1" })).toEqual(expect.arrayContaining(["web", "x", "wikipedia"]));
  expect(on({ KAP_SOURCES: "web" })).toEqual(["web"]);
  expect(on({ KAP_SOURCES: "none" })).toEqual([""]);
});
