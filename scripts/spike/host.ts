/**
 * The spike's host: the program launchd starts (ticket 04, architecture section 3). It serves the localhost stubs and
 * the spike's API, keeps the Python server of the live release running, and holds the spike's pi-durable tasks.
 * Run by hand, it does the same.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG, paths } from "../../src/config.ts";
import { openSpikeFile } from "../../src/host/durable.ts";
import { serveSpike, SPIKE_PORT } from "../../src/host/spike-routes.ts";
import { realTarget, supervise } from "../../src/host/supervise.ts";
import { QUEUE_PORT, REPORT_PORT, serveStub } from "../../src/host/stubs.ts";
import { privateFolder } from "../../src/store/files.ts";

/** launchd has no PATH, so the interpreter is given by absolute path. */
const PYTHON = CONFIG.system.python;

const config = paths();
privateFolder(config.root);
privateFolder(config.data);
mkdirSync(config.logs, { recursive: true });
const live = dirname(config.outbox);
const current = join(live, CONFIG.folders.releases, CONFIG.folders.currentRelease);

const spike = await openSpikeFile(join(config.data, CONFIG.spike.dataFolder, CONFIG.files.tasks));
const servers = [
	await serveStub("report", REPORT_PORT),
	await serveStub("queue", QUEUE_PORT),
	await serveSpike(spike, SPIKE_PORT),
];
const supervisor = supervise({
	link: current,
	readTarget: realTarget,
	command: (release) => [PYTHON, "-I", join(release, CONFIG.spike.releaseServer)],
	spawn: (command) => {
		const child = spawn(command[0] ?? PYTHON, command.slice(1), { stdio: "inherit" });
		return { kill: (signal) => child.kill(signal), on: (_event, listener) => child.on("exit", listener) };
	},
});
console.log(`host: started; live release link ${current}`);

function stop(): void {
	supervisor.stop();
	for (const server of servers) server.close();
	void spike.close().then(() => process.exit(0));
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
