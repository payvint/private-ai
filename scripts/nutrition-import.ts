/**
 * `npm run nutrition:import`: downloads the USDA sources in config.json, unzips each into a temporary folder, and builds
 * nutrition.db in the live folder. The logic lives in src/workflows/food/nutrition, where the tests cover it. This script only
 * fetches and unzips.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG, paths } from "../src/config.ts";
import { type BuildSource, buildNutrition, findFoodDir } from "../src/workflows/food/nutrition/build.ts";

const out = paths().nutrition;
const work: string[] = [];
const sources: BuildSource[] = [];
try {
	for (const source of CONFIG.nutrition.sources) {
		const folder = mkdtempSync(join(tmpdir(), `nutrition-${source.name}-`));
		work.push(folder);
		const response = await fetch(source.url);
		if (!response.ok) throw new Error(`${source.name}: the download failed with HTTP ${response.status}`);
		const zip = join(folder, "download.zip");
		writeFileSync(zip, Buffer.from(await response.arrayBuffer()));
		const unpacked = join(folder, "unpacked");
		mkdirSync(unpacked);
		execFileSync(CONFIG.system.unzip, ["-q", zip, "-d", unpacked]);
		sources.push({ name: source.name, dataType: source.dataType, dir: findFoodDir(unpacked), nutrientNumbers: source.nutrientNumbers });
	}
	console.log("Install finished")
	const summary = buildNutrition(sources, out);
	for (const source of sources) console.log(`${source.name}: ${summary.foods[source.name] ?? 0} foods`);
	console.log(`Wrote ${out}: ${summary.portions} portions, ${(summary.bytes / 1_000_000).toFixed(1)} MB`);
} finally {
	for (const folder of work) rmSync(folder, { recursive: true, force: true });
}
