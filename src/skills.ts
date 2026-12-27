// Skill files, the search ranking, the rule that loads a skill by itself, and `/skill:name`. Pure text functions; the
// ranking and both rules are pi-skills' own.
import type { Skill } from "../contract.ts";

type SkillInfo = Pick<Skill, "name" | "description">;

// biome-ignore format: one line per kind of word
const STOP_WORDS = new Set([
	"about", "after", "also", "and", "any", "are", "can", "could", "for", "from", "have", "help", "how", "into", "make", "need", "please", "that", "the", "this", "use", "using", "with", "work",
	"am", "an", "as", "at", "be", "by", "do", "he", "if", "in", "is", "it", "me", "my", "no", "of", "on", "or", "so", "to", "up", "us", "we",
	"bị", "là", "ra", "từ", "và", "về", "đã", "đi", "để", "ở",
	"các", "có", "cho", "giúp", "khi", "một", "này", "tôi", "trong", "với",
]);

/** A `/skill:name` token: at the start of the text, or after whitespace or an opening bracket. */
const SKILL_TOKEN = /(?<![^\s([{<])\/skill:([\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*)/gu;

const FRONTMATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/;

function split(text: string): { yaml: string; body: string } {
	const input = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
	const match = FRONTMATTER.exec(input);
	return { yaml: match?.[1] ?? "", body: input.slice(match?.[0].length ?? 0).trim() };
}

/** A top-level text field: plain, quoted, or a `|` or `>` block. Nested YAML is not read. */
function field(yaml: string, key: string): string {
	const match = new RegExp(`^${key}:[ \\t]*(.*(?:\\n(?:[ \\t]+.*|(?=\\n)))*)`, "m").exec(yaml);
	const [first = "", ...under] = (match?.[1] ?? "").split("\n").map((line) => line.trim());
	if (/^[|>][+-]?\d*$/.test(first)) return under.join(first.startsWith("|") ? "\n" : " ").trim();
	const value = [first, ...under].join(" ").trim();
	const double = /^"((?:[^"\\]|\\.)*)"/.exec(value);
	if (double) {
		try {
			return JSON.parse(double[0]);
		} catch {
			return double[1]!;
		}
	}
	const single = /^'((?:[^']|'')*)'/.exec(value);
	return single ? single[1]!.replaceAll("''", "'") : value.replace(/(^|\s)#.*$/, "");
}

/** The name of a file that gives none: its folder's for a `SKILL.md`, a loose file's own. */
function nameOf(path: string): string {
	const [folder, file] = path.split(/[\\/]/).slice(-2);
	return file === "SKILL.md" ? folder! : file!.replace(/\.md$/, "");
}

/** What a skill file says about itself; `undefined` without a description, as Pi leaves such a file out. */
export function parseSkill(text: string, path: string): Omit<Skill, "path" | "source"> | undefined {
	const { yaml } = split(text);
	const description = field(yaml, "description");
	if (description.trim() === "") return undefined;
	return {
		name: field(yaml, "name") || nameOf(path),
		description,
		mentionOnly: /^true$/i.test(field(yaml, "disable-model-invocation")),
	};
}

function tokenize(value: string): string[] {
	return value.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** The spellings `term` may have in the singular, itself first: "queries" is also "query", "boxes" also "box". */
function singulars(term: string): string[] {
	if (term.length < 4 || !term.endsWith("s") || term.endsWith("ss")) return [term];
	const more = term.endsWith("ies") ? [`${term.slice(0, -3)}y`] : term.endsWith("es") ? [term.slice(0, -2)] : [];
	return [term, term.slice(0, -1), ...more];
}

export function matchSkills<T extends SkillInfo>(query: string, skills: readonly T[]) {
	const queryTerms: string[][] = [];
	for (const term of tokenize(query)) {
		if (term.length < 2 || STOP_WORDS.has(term)) continue;
		// "form" and "forms" are one term, so a query naming both does not count twice.
		const spellings = singulars(term);
		if (!queryTerms.some((known) => known.some((spelling) => spellings.includes(spelling))))
			queryTerms.push(spellings);
	}
	return skills
		.map((skill) => {
			const nameTerms = new Set(tokenize(skill.name).flatMap(singulars));
			const terms = new Set([...nameTerms, ...tokenize(skill.description).flatMap(singulars)]);
			const matchedTerms = queryTerms.filter((spellings) => spellings.some((term) => terms.has(term))).length;
			const nameMatches = queryTerms.filter((spellings) => spellings.some((term) => nameTerms.has(term))).length;
			return { skill, score: matchedTerms + nameMatches * 2, matchedTerms, nameMatches };
		})
		.filter((match) => match.matchedTerms > 0)
		.sort((left, right) => right.score - left.score || left.skill.name.localeCompare(right.skill.name));
}

/**
 * Each query's matches ranked on their own, then taken rank by rank across the queries: a skill matching many words of
 * one query cannot push out the best match of another. `best`: how many skills come first in some query.
 */
export function searchSkills<T extends SkillInfo>(queries: readonly string[], skills: readonly T[]) {
	const rankings = queries.map((query) => matchSkills(query, skills));
	const merged = new Map<string, { skill: T; score: number }>();
	for (let rank = 0; rank < Math.max(0, ...rankings.map((ranking) => ranking.length)); rank++) {
		for (const ranking of rankings) {
			const match = ranking[rank];
			// A later set keeps the skill's first position, only raising its score.
			if (match && match.score > (merged.get(match.skill.name)?.score ?? 0)) merged.set(match.skill.name, match);
		}
	}
	const best = new Set(rankings.flatMap((ranking) => ranking.slice(0, 1).map(({ skill }) => skill.name))).size;
	return { ranked: [...merged.values()], best };
}

/** The skill `message` clearly asks for: at least two of its words match, one of them in the skill's name. */
export function autoloadSkill<T extends SkillInfo>(message: string, skills: readonly T[]): T | undefined {
	if (message.search(SKILL_TOKEN) >= 0 || message.trimStart().startsWith("/")) return undefined;
	return matchSkills(message, skills).find((match) => match.matchedTerms >= 2 && match.nameMatches > 0)?.skill;
}

/** The first skill of each name. */
export function firstOfName<T extends SkillInfo>(skills: readonly T[]): T[] {
	const names = new Set<string>();
	return skills.filter(({ name }) => !names.has(name) && names.add(name));
}

/** The names `message` gives as `/skill:name`, outside fenced code; none when it starts with another command. */
export function namedSkills(message: string): string[] {
	const input = message.trimStart();
	if (input.startsWith("/") && !input.startsWith("/skill:")) return [];
	let fence: string | undefined;
	const names: string[] = [];
	for (const line of input.split("\n")) {
		const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
		if (fence === undefined && mark && !(mark[1]!.startsWith("`") && mark[2]!.includes("`"))) fence = mark[1]!;
		else if (fence !== undefined) {
			if (mark && mark[1]!.startsWith(fence) && mark[2]!.trim() === "") fence = undefined;
		} else for (const [, name] of line.matchAll(SKILL_TOKEN)) names.push(name!);
	}
	return [...new Set(names)];
}

const escaped = (value: string) =>
	value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** The tags around a skill's text, which that text may not open or close itself. */
const FRAME = /<(?=\/?(?:skill|loaded_skills)[\s>])/gi;

/** The block a skill's text reaches the agent in, cut at `max` characters. */
export function skillBlock({ name, path }: Pick<Skill, "name" | "path">, text: string, max = Infinity): string {
	const body = split(text).body.replace(FRAME, "&lt;");
	const shown =
		body.length <= max
			? body
			: `${body.slice(0, max).replace(/[\uD800-\uDBFF]$/, "")}\n[Cut here. Read the rest from the file.]`;
	const folder = path.replace(/[\\/][^\\/]*$/, "");
	return `<skill name="${escaped(name)}" location="${escaped(path)}">\nReferences are relative to ${escaped(folder)}.\n\n${shown}\n</skill>`;
}

/** Whether `section` already holds `skill`'s block. */
export function hasSkill(section: string, { name, path }: Pick<Skill, "name" | "path">): boolean {
	return section.includes(`<skill name="${escaped(name)}" location="${escaped(path)}">`);
}

/** The list Pi puts in the prompt, in its own format. */
export function skillsList(skills: readonly Skill[]): string {
	return [
		"The following skills provide specialized instructions for specific tasks.",
		"Use the read tool to load a skill's file when the task matches its description.",
		"Resolve relative paths against the skill's directory (parent of SKILL.md). Use absolute paths in tool calls.",
		"",
		"<available_skills>",
		...skills.flatMap(({ name, description, path }) => [
			"  <skill>",
			`    <name>${escaped(name)}</name>`,
			`    <description>${escaped(description)}</description>`,
			`    <location>${escaped(path)}</location>`,
			"  </skill>",
		]),
		"</available_skills>",
	].join("\n");
}
