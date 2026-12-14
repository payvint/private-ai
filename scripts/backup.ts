/**
 * `npm run backup`: copies your database and task file into a new backup folder, and keeps the last 7 runs. The nightly
 * run calls the same function. The logic lives in src/store/backup.ts, where the tests cover it.
 */
import { paths } from "../src/config.ts";
import { backup } from "../src/store/backup.ts";

const p = paths();
const result = backup({ database: p.database, tasks: p.tasks, backups: p.backups, now: new Date() });
console.log(
	`Backed up ${result.files.join(" and ")} to ${result.folder}; removed ${result.removed.length} older run(s).`,
);
