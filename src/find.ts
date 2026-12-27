// Finds the skills of a working folder in the folders Pi and Pi Roam read, project ones first, in name order.
import { type Context, parentPath } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/pi-roam/v1/server";
import type { Skill } from "../contract.ts";
import { parseSkill } from "./skills.ts";

/** `loose`: where `.md` files without a folder count, in Pi's folders at the top, in `.agents/skills` below it. */
type Root = { path: string; source: Skill["source"]; loose: "top" | "below" };

/** What one skills folder may cost, whatever its links lead to: the rest is left out, the deepest first. */
const MAX_FOLDERS = 1_000;
const MAX_FILES = 1_000;
const MAX_BYTES = 256 * 1024;
/** How many folders, links or files are read at once. */
const AT_ONCE = 32;

async function inTurns<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
	const results: R[] = [];
	for (let at = 0; at < items.length; at += AT_ONCE)
		results.push(...(await Promise.all(items.slice(at, at + AT_ONCE).map(run))));
	return results;
}

/** A folder looked into: its skill files and the folders in it, in name order. */
type Folder = { path: string; holds: (string | Folder)[] };

const filesOf = ({ holds }: Folder): string[] =>
	holds.flatMap((held) => (typeof held === "string" ? [held] : filesOf(held)));

const ABSENT = new Set<FileError["code"]>(["not_found", "not_directory", "permission_denied"]);

/** The value, `undefined` when nothing is there. A machine that can't answer throws, so it never looks empty. */
function present<T>(result: Result<T, FileError>): T | undefined {
	if (result.ok) return result.value;
	if (ABSENT.has(result.error.code)) return undefined;
	throw result.error;
}

export async function findSkills(env: ExecutionEnv, home: string, folder: string, context: Context): Promise<Skill[]> {
	const join = async (...parts: string[]) => {
		const joined = await env.joinPath(parts, context);
		if (!joined.ok) throw joined.error;
		return joined.value;
	};
	const userAgents = await join(home, ".agents", "skills");
	const own = await join(folder, ".pi", "skills");
	// Whoever works in the home folder itself has no project there.
	const ownSource = own === (await join(home, ".pi", "skills")) ? "user" : "project";
	const roots: Root[] = [{ path: own, source: ownSource, loose: "top" }];
	for (let at = folder; ; ) {
		const path = await join(at, ".agents", "skills");
		if (path !== userAgents) roots.push({ path, source: "project", loose: "below" });
		const parent = parentPath(at);
		// A folder that is no full path has no parent.
		if (
			parent === undefined ||
			parent === at ||
			present(await env.fileInfo(await join(at, ".git"), context)) !== undefined
		)
			break;
		at = parent;
	}
	roots.push(
		{ path: await join(home, ".config", "pi", "skills"), source: "user", loose: "top" },
		{ path: await join(home, ".pi", "agent", "skills"), source: "user", loose: "top" },
		{ path: userAgents, source: "user", loose: "below" },
	);

	/** What is in `dir`, by name, a link as what it leads to, and `dir`'s real path. */
	async function look(dir: string) {
		const real = present(await env.canonicalPath(dir, context));
		if (real === undefined) return undefined;
		const listed = present(await env.listDir(dir, context)) ?? [];
		const entries = await inTurns(
			listed.toSorted((a, b) => (a.name < b.name ? -1 : 1)),
			async ({ name, path, kind, size }) => {
				if (kind !== "symlink") return { name, path, kind, size };
				const target = present(await env.canonicalPath(path, context));
				const info = target === undefined ? undefined : present(await env.fileInfo(target, context));
				return { name, path, kind: info?.kind, size: info?.size ?? 0 };
			},
		);
		return { real, entries };
	}

	/** The skill files below `root`, in name order. A real folder counts once, however many links lead to it. */
	async function filesIn(root: string, loose: Root["loose"]): Promise<string[]> {
		const top: Folder = { path: root, holds: [] };
		const seen = new Set<string>();
		let folders = 1;
		let files = 0;
		for (let level = [top]; level.length > 0; ) {
			const looseHere = loose === (level[0] === top ? "top" : "below");
			const looks = await inTurns(level, ({ path }) => look(path));
			const next: Folder[] = [];
			for (const [index, { holds }] of level.entries()) {
				const looked = looks[index];
				const own = looked?.entries.find(({ name, kind }) => name === "SKILL.md" && kind === "file");
				if (own && own.size <= MAX_BYTES && files++ < MAX_FILES) holds.push(own.path);
				if (!looked || own || seen.has(looked.real)) continue;
				seen.add(looked.real);
				for (const { name, path, kind, size } of looked.entries) {
					if (name.startsWith(".") || name === "node_modules") continue;
					if (kind === "directory") {
						if (folders++ >= MAX_FOLDERS) continue;
						const below: Folder = { path, holds: [] };
						holds.push(below);
						next.push(below);
					} else if (looseHere && kind === "file" && name.endsWith(".md") && size <= MAX_BYTES) {
						if (files++ < MAX_FILES) holds.push(path);
					}
				}
			}
			level = next;
		}
		return filesOf(top);
	}

	const found: Skill[][] = [];
	for (const { path, source, loose } of roots)
		found.push(
			...(await inTurns(await filesIn(path, loose), async (file): Promise<Skill[]> => {
				const text = present(await env.readTextFile(file, context));
				const skill = text === undefined ? undefined : parseSkill(text, file);
				return skill === undefined ? [] : [{ ...skill, path: file, source }];
			})),
		);
	return found.flat();
}
