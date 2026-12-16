/**
 * Code's check of each weight in a message, before the local model reads it (architecture, section 4). Each number with a unit is
 * scored by the words around it. For each kind of word (a weight word, a word about you, one about someone else, one about an
 * object) the nearest word of that kind counts, and counts less the further it is from the number: 1 / log2(2 + distance), where
 * distance is the number of words between them. Punctuation, "and", "then" and "but" end the count, so a clause is scored alone.
 * A number below the cut-off is not checked as your weight. The cut-off is below zero, so a number with weak evidence either way
 * is still checked and asked about: a question is cheaper than a missed weight. The word lists, points and cut-off are in
 * config.json. This file is pure.
 */
import type { DraftWeight } from "./draft.ts";

export interface WordLists {
	weight: string[];
	self: string[];
	other: string[];
	object: string[];
}

export interface ScorePoints {
	weight: number;
	self: number;
	other: number;
	object: number;
	/** A weight is a candidate, one to check and ask about, when its score is at least this. */
	candidateAt: number;
}

export interface ScoredDraft extends DraftWeight {
	score: number;
	candidate: boolean;
	/** The nearest listed word of each kind that counted, in the order of the kinds: weight, self, other, object. */
	matched: string[];
}

interface Kind {
	list: string[];
	points: number;
}

interface Sides {
	/** The words before the number in its clause, the nearest first. */
	before: string[];
	/** The words after the number in its clause, the nearest first. */
	after: string[];
}

interface Nearest {
	word: string;
	distance: number;
}

/** Where a clause ends: punctuation (but not a point or comma between two digits), "and", "then" or "but". */
const CLAUSE_BREAK = /(?<!\d)[.,;:!?\n]+|[.,;:!?\n]+(?!\d)|\s+(?:and|then|but)\s+/iu;

/** The words of a piece of text, lower-cased, in order. */
function wordsOf(text: string): string[] {
	return text.toLowerCase().match(/\p{L}+/gu) ?? [];
}

/** How much a word counts at a distance of so many words: all of it next to the number, then less and less. */
export function weightAt(distance: number): number {
	return 1 / Math.log2(2 + distance);
}

/** The words on each side of a draft's number, within its clause. */
function sidesOf(text: string, found: string): Sides {
	const clause = text.split(CLAUSE_BREAK).find((piece) => piece.includes(found)) ?? text;
	const at = clause.indexOf(found);
	return { before: wordsOf(clause.slice(0, at)).reverse(), after: wordsOf(clause.slice(at + found.length)) };
}

/** The nearest word of a list on either side of the number, or none is near. */
function nearest(sides: Sides, list: string[]): Nearest | undefined {
	const hits: Nearest[] = [];
	for (const words of [sides.before, sides.after]) {
		const distance = words.findIndex((word) => list.includes(word));
		if (distance >= 0) hits.push({ word: words[distance] ?? "", distance });
	}
	return hits.sort((a, b) => a.distance - b.distance)[0];
}

/** The score of one number: each kind of word counts once, through its nearest word. */
function scoreOf(sides: Sides, kinds: Kind[]): { score: number; matched: string[] } {
	let score = 0;
	const matched: string[] = [];
	for (const kind of kinds) {
		const near = nearest(sides, kind.list);
		if (near === undefined) continue;
		score += kind.points * weightAt(near.distance);
		matched.push(near.word);
	}
	return { score, matched };
}

function kindsOf(lists: WordLists, points: ScorePoints): Kind[] {
	return [
		{ list: lists.weight, points: points.weight },
		{ list: lists.self, points: points.self },
		{ list: lists.other, points: points.other },
		{ list: lists.object, points: points.object },
	];
}

/** Scores each draft in the message. A draft is a candidate when its score is at least the cut-off. */
export function scoreDrafts(text: string, drafts: readonly DraftWeight[], lists: WordLists, points: ScorePoints): ScoredDraft[] {
	const kinds = kindsOf(lists, points);
	return drafts.map((draft) => {
		const { score, matched } = scoreOf(sidesOf(text, draft.text), kinds);
		return { ...draft, score: Math.round(score * 100) / 100, candidate: score >= points.candidateAt, matched };
	});
}
