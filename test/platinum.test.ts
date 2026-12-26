// platinum.json is what the Deploy to Platinum button runs: the image of this version, which image.yml tags on main.
import { expect, test } from "bun:test";
import pkg from "../package.json";
import manifest from "../platinum.json";

test("platinum.json runs the image of this version", () => {
  expect(manifest.image).toBe(`ghcr.io/kubet/kap:${pkg.version}`);
  expect(manifest.port).toBe(8080);
});
