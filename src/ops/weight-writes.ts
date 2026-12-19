/**
 * The writes and the words of the weight reader (ticket 50), shared by the act step, the reply step and the answer step: each checked
 * log, change and removal is written through the effects, and each question or write has its line. Pure helpers stay here, so
 * weight-reader.ts and weight-answer.ts stay small.
 */
import { CONFIG } from "../config.ts";
import { dayWord, localDay } from "../core/day.ts";
import { dayText } from "../core/past-day.ts";
import type { Effects } from "../core/effects.ts";
import type { Checked } from "../intake/weight-check.ts";
import type { WorkflowDeps } from "../workflows/deps.ts";
import { fill, formatKg } from "../workflows/text.ts";
import type { ReaderInput, Shown } from "./weight-reader.ts";

/** A write the act step made, as the reply says it. */
export interface Saved {
	do: "log" | "change" | "remove";
	kg: string;
	day: string;
}

/** Writes each checked log, change and removal through the effects, and returns what each one said. Asks and nones write nothing. */
export function writeAll(deps: WorkflowDeps, effects: Effects, input: ReaderInput, checked: readonly Checked[], shown: readonly Shown[]): Saved[] {
	const saved: Saved[] = [];
	for (const item of checked) {
		if (item.do === "log") {
			const at = item.at ?? input.sentAt;
			const kg = effects.storeWeight(item.kg, "kg", at);
			saved.push({ do: "log", kg, day: dayText(localDay(at, deps.zone), localDay(deps.now().toISOString(), deps.zone), CONFIG.time.locale) });
			continue;
		}
		if (item.do !== "change" && item.do !== "remove") continue;
		const row = shown.find((found) => found.number === item.record);
		if (row === undefined) continue;
		const day = dayWord(row.at, deps.now(), deps.zone);
		if (item.do === "change") {
			effects.supersedeWeight(row.rowTask, { kg: item.kg, at: item.at ?? row.at });
			saved.push({ do: "change", kg: formatKg(item.kg), day });
		} else {
			effects.supersedeWeight(row.rowTask, undefined);
			saved.push({ do: "remove", kg: formatKg(row.kg), day });
		}
	}
	return saved;
}

/** One line for a write the act step made. */
export function lineOf(saved: Saved): string {
	const values = { kg: saved.kg, day: saved.day };
	if (saved.do === "log") return fill(CONFIG.weight.storedLine, values);
	return saved.do === "change" ? fill(CONFIG.weight.changedLine, values) : fill(CONFIG.weight.removedLine, values);
}

/** The kilograms of a which question, as the person reads them: "70.0 kg", "70.0 kg or 72.0 kg", "70.0 kg, 71.0 kg or 72.0 kg". */
export function optionsOf(kgs: readonly number[]): string {
	const options = kgs.map((kg) => `${formatKg(kg)} kg`);
	if (options.length <= 1) return options.join("");
	return `${options.slice(0, -1).join(", ")} or ${options[options.length - 1]}`;
}

/** The question for an ask, from config. Undefined for a weight that is not shown. */
export function askTextOf(item: Checked, shown: readonly Shown[], deps: WorkflowDeps): string | undefined {
	if (item.do !== "ask") return undefined;
	if (item.kind === "body") return fill(CONFIG.weight.askBodyText, { kg: formatKg(item.kg) });
	if (item.kind === "unit") return fill(CONFIG.weight.askUnitText, { value: String(item.value) });
	if (item.kind === "which") return fill(CONFIG.weight.askWhichText, { options: optionsOf(item.kgs) });
	if (item.kind === "day") return fill(CONFIG.weight.askDayText, { words: item.words, kg: formatKg(item.kg) });
	const row = shown.find((found) => found.number === item.record);
	if (row === undefined) return undefined;
	const day = dayWord(row.at, deps.now(), deps.zone);
	if (item.kind === "change") return fill(CONFIG.weight.askChangeText, { old: formatKg(row.kg), day, kg: formatKg(item.kg) });
	return fill(CONFIG.weight.askRemoveText, { kg: formatKg(row.kg), day });
}
