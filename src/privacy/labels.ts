/**
 * Labels (architecture, section 7). Every input carries one, and only "public" may reach Claude or the outbox. The test is
 * strict: a missing or odd label refuses. A refusal names the item's position and its label, never its text.
 */
export interface Labelled {
	label: unknown;
}

export interface LabelFailure {
	index: number;
	label: string;
}

/** The first item that may not leave the Mac, or undefined when every item is public. */
export function labelFailure(items: readonly Labelled[]): LabelFailure | undefined {
	const index = items.findIndex((item) => item.label !== "public");
	if (index === -1) return undefined;
	const label = items[index]?.label;
	return { index, label: typeof label === "string" ? label : "missing" };
}

export function describeFailure(failure: LabelFailure): string {
	return `item ${failure.index} is labelled ${failure.label}, not public`;
}
