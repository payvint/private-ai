/**
 * CRAP per function (ADR 22): complexity² × (1 − coverage)³ + complexity.
 *
 * - Complexity is 1 plus one for each decision: if, ?:, case, each loop, catch, &&, ||, ?? and their assignments.
 *   A nested function is counted on its own, not in its parent.
 * - Coverage is the share of the function's own statements that the tests ran (nested functions excluded). A function
 *   with no statement of its own (a one-line arrow) is covered when the tests called it.
 *
 * A function passes when its score is below the threshold.
 */
import ts from "typescript";
import { type CheckVerdict, type FileCoverage, type Finding, round1 } from "./types.ts";

export interface FunctionRow {
	file: string;
	line: number;
	name: string;
	/** `file::name`, with `#n` added when a name repeats in a file. */
	key: string;
	complexity: number;
	/** 0 to 1. */
	coverage: number;
	crap: number;
}

const DECISIONS = new Set<ts.SyntaxKind>([
	ts.SyntaxKind.IfStatement,
	ts.SyntaxKind.ConditionalExpression,
	ts.SyntaxKind.CaseClause,
	ts.SyntaxKind.ForStatement,
	ts.SyntaxKind.ForInStatement,
	ts.SyntaxKind.ForOfStatement,
	ts.SyntaxKind.WhileStatement,
	ts.SyntaxKind.DoStatement,
	ts.SyntaxKind.CatchClause,
]);

const LOGICAL = new Set<ts.SyntaxKind>([
	ts.SyntaxKind.AmpersandAmpersandToken,
	ts.SyntaxKind.BarBarToken,
	ts.SyntaxKind.QuestionQuestionToken,
	ts.SyntaxKind.AmpersandAmpersandEqualsToken,
	ts.SyntaxKind.BarBarEqualsToken,
	ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

type FunctionNode = ts.FunctionLikeDeclaration & { body: ts.Node };

export function isFunctionNode(node: ts.Node): node is FunctionNode {
	return ts.isFunctionLike(node) && "body" in node && node.body !== undefined;
}

function isDecision(node: ts.Node): boolean {
	return DECISIONS.has(node.kind) || (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind));
}

/** Cyclomatic complexity of one function, without the functions nested in it. */
export function complexityOf(fn: ts.Node): number {
	let count = 1;
	const visit = (node: ts.Node): void => {
		if (node !== fn && isFunctionNode(node)) return;
		if (isDecision(node)) count += 1;
		ts.forEachChild(node, visit);
	};
	visit(fn);
	return count;
}

/** Every function with a body, in source order. */
export function functionsOf(sf: ts.SourceFile): FunctionNode[] {
	const found: FunctionNode[] = [];
	const visit = (node: ts.Node): void => {
		if (isFunctionNode(node)) found.push(node);
		ts.forEachChild(node, visit);
	};
	visit(sf);
	return found;
}

/** `callee("first argument")` for a call, or the callee alone. */
function callLabel(call: ts.CallExpression, sf: ts.SourceFile): string {
	const first = call.arguments[0];
	const label = first && ts.isStringLiteral(first) ? `("${first.text}")` : "";
	return `${call.expression.getText(sf).slice(0, 40)}${label}`;
}

/** The label of an object literal that is a call's argument, as a prefix: `pi.registerCommand("models").`. */
function ownerPrefix(node: ts.Node, sf: ts.SourceFile): string {
	const parent = node.parent;
	return ts.isObjectLiteralExpression(node) && ts.isCallExpression(parent) ? `${callLabel(parent, sf)}.` : "";
}

function className(node: ts.Node): string | undefined {
	return ts.isClassLike(node) ? node.name?.text : undefined;
}

/** A readable name for a function: its own name, the variable or property it is assigned to, or its call. */
export function nameOf(fn: FunctionNode, sf: ts.SourceFile): string {
	const parent = fn.parent;
	const owner = className(parent);
	if (fn.name) return (owner === undefined ? ownerPrefix(parent, sf) : `${owner}.`) + fn.name.getText(sf);
	if (ts.isConstructorDeclaration(fn)) return `${owner ?? "class"}.constructor`;
	return contextName(parent, sf);
}

/** The name of a function without its own: from the variable, property or call it belongs to. */
function contextName(parent: ts.Node, sf: ts.SourceFile): string {
	if (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent)) return parent.name.getText(sf);
	if (ts.isPropertyAssignment(parent)) return ownerPrefix(parent.parent, sf) + parent.name.getText(sf);
	if (ts.isCallExpression(parent)) return `${callLabel(parent, sf)} callback`;
	return "(anonymous)";
}

export function crapScore(complexity: number, coverage: number): number {
	return complexity ** 2 * (1 - coverage) ** 3 + complexity;
}

interface Span {
	start: number;
	end: number;
}

function inside(position: number, span: Span): boolean {
	return position >= span.start && position < span.end;
}

/** The share of the function's own statements that ran, or undefined when it has none. */
function statementShare(fn: Span, nested: Span[], statements: Array<{ at: number; hits: number }>): number | undefined {
	const own = statements.filter((statement) => inside(statement.at, fn) && !nested.some((span) => inside(statement.at, span)));
	if (own.length === 0) return undefined;
	return own.filter((statement) => statement.hits > 0).length / own.length;
}

/** Whether the tests called a function, from the coverage's function map: matched by the position of its name or start. */
function calledShare(fn: FunctionNode, sf: ts.SourceFile, data: FileCoverage): number | undefined {
	const at = sf.getLineAndCharacterOfPosition((fn.name ?? fn).getStart(sf));
	const entry = Object.entries(data.fnMap).find(([, item]) => item.decl.start.line === at.line + 1 && item.decl.start.column === at.character);
	if (!entry) return undefined;
	return (data.f[entry[0]] ?? 0) > 0 ? 1 : 0;
}

/** One row per function of one file. A function whose coverage cannot be read is left out. */
export function fileRows(file: string, source: string, data: FileCoverage): FunctionRow[] {
	const sf = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true);
	const fns = functionsOf(sf);
	const spans = fns.map((fn) => ({ start: fn.getStart(sf), end: fn.getEnd() }));
	const statements = Object.entries(data.statementMap).map(([id, range]) => ({
		at: sf.getPositionOfLineAndCharacter(range.start.line - 1, range.start.column ?? 0),
		hits: data.s[id] ?? 0,
	}));
	const rows: FunctionRow[] = [];
	fns.forEach((fn, index) => {
		const span = spans[index] as Span;
		// Functions are nested or apart, never overlapping: a function that starts inside this one ends inside it too.
		const nested = spans.filter((other, j) => j !== index && inside(other.start, span));
		const coverage = statementShare(span, nested, statements) ?? calledShare(fn, sf, data);
		if (coverage === undefined) return;
		const complexity = complexityOf(fn);
		const name = nameOf(fn, sf);
		const line = sf.getLineAndCharacterOfPosition(span.start).line + 1;
		rows.push({ file, line, name, key: `${file}::${name}`, complexity, coverage, crap: crapScore(complexity, coverage) });
	});
	return withUniqueKeys(rows);
}

/** Adds `#2`, `#3`, ... to the key of a name that repeats in a file, in source order. */
export function withUniqueKeys(rows: FunctionRow[]): FunctionRow[] {
	const seen = new Map<string, number>();
	return rows.map((row) => {
		const count = (seen.get(row.key) ?? 0) + 1;
		seen.set(row.key, count);
		return count === 1 ? row : { ...row, key: `${row.key}#${count}` };
	});
}

/** The finding for one function, or undefined when it passes. */
export function crapRowFinding(row: FunctionRow, threshold: number): Finding | undefined {
	if (row.crap < threshold) return undefined;
	return {
		file: row.file,
		line: row.line,
		rule: "crap",
		message: `${row.name}: CRAP ${round1(row.crap)} (complexity ${row.complexity}, coverage ${Math.round(row.coverage * 100)}%); must be below ${threshold}`,
	};
}

export function crapCheck(rows: FunctionRow[], threshold: number): CheckVerdict {
	const findings = rows.flatMap((row) => crapRowFinding(row, threshold) ?? []);
	return {
		check: "crap",
		ok: findings.length === 0,
		summary: `${rows.length} functions; ${findings.length} at or above ${threshold}`,
		findings,
	};
}
