/**
 * Every workflow, in order. Each folder's index.ts declares what it runs (its plans and ops) and how a message reaches it (its
 * commands, the router's parts it takes, and its amendments); the shared files read this list. A new workflow is its folder and one
 * line here, plus its route rule and texts in config.json, and, when it has tables of its own, a store file, a migration and an effect.
 */
import type { WorkflowModule } from "./core/module.ts";
import { foodWorkflow } from "./food/index.ts";
import { trainingWorkflow } from "./training/index.ts";
import { weightWorkflow } from "./weight/index.ts";

export const WORKFLOWS: readonly WorkflowModule[] = [weightWorkflow, foodWorkflow, trainingWorkflow];
