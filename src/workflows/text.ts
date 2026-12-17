/** Filling the lines the workflows show you, from the templates in config.json. Numbers are formatted here, in one place. */

/** Replaces each {name} in a template with its value. A name the template lacks is left out. */
export function fill(template: string, values: Readonly<Record<string, string | number>>): string {
	return template.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

/** A weight in kilograms, to one decimal. */
export function formatKg(kg: number): string {
	return kg.toFixed(1);
}

/** A change with its sign, to one decimal: "+0.3" or "-0.3". */
export function signed(value: number): string {
	return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}
