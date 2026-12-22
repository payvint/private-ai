/** The median of values (ticket 18): the middle one, or the mean of the two middle ones. Undefined for no values. The input is not reordered. */
export function median(values: readonly number[]): number | undefined {
	if (values.length === 0) return undefined;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) return sorted[middle];
	return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
