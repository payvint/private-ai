/**
 * The command line of the checks (`npm run check`): runs them in the current directory with the given arguments, and
 * exits with their code. run.ts holds the checks; importing it starts nothing.
 */
import { main, nodeDeps } from "./run.ts";

try {
	process.exitCode = main(process.argv.slice(2), nodeDeps(process.cwd()));
} catch (error) {
	console.error((error as Error).message);
	process.exitCode = 2;
}
