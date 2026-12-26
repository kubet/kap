import { expect, test } from "bun:test";

const on = (env: Record<string, string>) => Bun.spawnSync([process.execPath, "-e", `console.log((await import("${import.meta.dir}/../src/sources/index.ts"))[process.env.LIST ?? "WEB"].join())`], { env: { PATH: process.env.PATH!, ...env } }).stdout.toString().trim().split(",");

test("paid sources stay out of the first plan and can be turned off", () => {
  expect(on({ KAP_SOURCES: "" })).toEqual(expect.arrayContaining(["web", "x", "wikipedia"]));
  expect(on({ LIST: "FREE" })).toContain("wikipedia");
  expect(on({ LIST: "FREE" })).not.toContain("web");
  expect(on({ KAP_WEB_SEARCH: "0" })).not.toContain("web");
  expect(on({ KAP_SOURCES: "none" })).toEqual([""]);
});
