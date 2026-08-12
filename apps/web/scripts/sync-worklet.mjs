/**
 * Keeps `public/spessasynth_processor.min.js` in sync with the installed
 * spessasynth_lib.
 *
 * The AudioWorklet processor cannot be imported like a normal module — it is
 * loaded at runtime by absolute URL (`ctx.audioWorklet.addModule(...)` in
 * `src/audio/audio-engine.ts`), so it has to sit in `public/` as a real file.
 *
 * It used to be copied there by hand, which meant the copy silently drifted
 * away from the installed package: before this script existed, the checked-in
 * file did not match ANY installed version. A stale worklet does not break the
 * build — it breaks audio at runtime, and only once the player actually
 * unmutes, which is the worst place to find out.
 *
 * Wired into `dev` and `build` in package.json (not as a `pre*` script — pnpm
 * does not run those by default).
 */
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");

const FILE = "spessasynth_processor.min.js";

const libEntry = require.resolve("spessasynth_lib", { paths: [webRoot] });
const source = join(dirname(libEntry), FILE);
const target = join(webRoot, "public", FILE);

const same = (() => {
  try {
    return readFileSync(source).equals(readFileSync(target));
  } catch {
    return false;
  }
})();

if (same) {
  process.stdout.write(`[worklet] ${FILE} up to date\n`);
} else {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  process.stdout.write(`[worklet] ${FILE} refreshed from spessasynth_lib\n`);
}
