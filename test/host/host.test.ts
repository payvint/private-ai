import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "../../src/config.ts";
import { checkRelease, entry, hostOptions, main, releaseRoot, runService } from "../../src/host/host.ts";
import { liveFolder, packageVersion, switchCurrent } from "../../src/host/release.ts";

let home: string;

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "private-ai-host-home-"));
});

afterEach(() => {
	rmSync(home, { recursive: true, force: true });
});

describe("the service's entry", () => {
	it("checks a release on a copy of the database, and leaves no copy behind", async () => {
		const before = readdirSync(tmpdir()).filter((name) => name.startsWith("private-ai-check-")).length;
		await checkRelease();
		const after = readdirSync(tmpdir()).filter((name) => name.startsWith("private-ai-check-")).length;
		expect(after).toBe(before);
	});

	it("builds the host's options from config.json and the live copy under your home folder", () => {
		const options = hostOptions("20261214000000-0.1.0", "0.1.0", home);
		expect(options.paths.live).toBe(join(home, CONFIG.folders.aiWork, CONFIG.folders.live));
		expect(options.paths.adopted.endsWith(CONFIG.files.adopted)).toBe(true);
		expect(options.model.id).toBe(CONFIG.models.local.text);
		expect(options.model.compactAt).toBe(CONFIG.models.local.contextWindow - CONFIG.models.local.reserveTokens);
		expect(options.queuePort).toBe(CONFIG.network.localQueuePort);
		expect(options.release).toBe("20261214000000-0.1.0");
		expect(options.now()).toBeInstanceOf(Date);
	});

	it("reads the version from the release it runs from", () => {
		expect(packageVersion(releaseRoot())).toBe("0.1.0");
	});

	it("runs the check when given --check, and nothing else", async () => {
		await expect(main(["--check"], home)).resolves.toBe(0);
	});

	it("refuses to start when no release is live", async () => {
		mkdirSync(join(home, CONFIG.folders.aiWork), { recursive: true });
		await expect(main([], home)).rejects.toThrow(/no release is live/);
	});
	it("reports a failed start as one short line, with exit code 1", async () => {
		const lines: string[] = [];
		await expect(entry(["--check"], home, (line) => lines.push(line))).resolves.toBe(0);
		await expect(entry([], home, (line) => lines.push(line))).resolves.toBe(1);
		expect(lines).toEqual(["private-ai host: stopped at start, see the app log\n"]);
	});

	it("writes that line to standard error when no reporter is given", async () => {
		const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
		try {
			await expect(entry([], home)).resolves.toBe(1);
			expect(write).toHaveBeenCalledWith("private-ai host: stopped at start, see the app log\n");
		} finally {
			write.mockRestore();
		}
	});

	it("runs the service on the given options until a signal stops it", async () => {
		const options = { ...hostOptions("20261214000000-0.1.0", "0.1.0", home), queuePort: 0 };
		const done = runService(options);
		const status = join(options.paths.outbox, CONFIG.service.statusFile);
		for (let i = 0; i < 300 && !existsSync(status); i++) await new Promise((resolve) => setTimeout(resolve, 10));
		expect(existsSync(status)).toBe(true);
		process.emit("SIGTERM");
		await expect(done).resolves.toBe("signal");
	});

	it("starts the release that the code was loaded from, when current points at it", async () => {
		const releases = join(liveFolder(home), CONFIG.folders.releases);
		const code = join(releases, "20261214000000-0.1.0");
		mkdirSync(code, { recursive: true });
		writeFileSync(join(code, "package.json"), '{"version":"0.1.0"}\n');
		switchCurrent(releases, "20261214000000-0.1.0");
		const seen: string[] = [];
		await expect(
			main([], home, async (options) => {
				seen.push(options.release);
			}, code),
		).resolves.toBe(0);
		expect(seen).toEqual(["20261214000000-0.1.0"]);
	});

	it("refuses to run code that is not the live release, when a deploy moved current while it loaded", async () => {
		const releases = join(liveFolder(home), CONFIG.folders.releases);
		const code = join(releases, "20261214000000-0.1.0");
		const other = join(releases, "20261215000000-0.2.0");
		mkdirSync(code, { recursive: true });
		mkdirSync(other, { recursive: true });
		writeFileSync(join(code, "package.json"), '{"version":"0.1.0"}\n');
		switchCurrent(releases, "20261215000000-0.2.0");
		const seen: string[] = [];
		await expect(
			main([], home, async (options) => {
				seen.push(options.release);
			}, code),
		).rejects.toThrow(/not the live release/);
		expect(seen).toEqual([]);
	});
});
