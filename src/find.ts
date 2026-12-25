// Finds the skills of a working folder in the folders Pi and Pi Roam read, project ones first, in name order.
import { type Context, parentPath } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/pi-roam/v1/server";
import type { Skill } from "../contract.ts";
import { parseSkill } from "./skills.ts";

/** `loose`: where `.md` files without a folder count, in Pi's folders at the top, in `.agents/skills` below it. */
type Root = { path: string; source: Skill["source"]; loose: "top" | "below" };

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
	const roots: Root[] = [{ path: await join(folder, ".pi", "skills"), source: "project", loose: "top" }];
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

	/** The skill files below `dir`; `above` are the real folders on the way, so a link back into them is not followed. */
	async function filesIn(dir: string, loose: Root["loose"], above: readonly string[]): Promise<string[]> {
		const real = present(await env.canonicalPath(dir, context));
		if (real === undefined || above.includes(real)) return [];
		const listed = present(await env.listDir(dir, context)) ?? [];
		const entries = await Promise.all(
			listed
				.toSorted((a, b) => (a.name < b.name ? -1 : 1))
				.map(async ({ name, path, kind }) => {
					if (kind !== "symlink") return { name, path, kind };
					const target = present(await env.canonicalPath(path, context));
					return { name, path, kind: target && present(await env.fileInfo(target, context))?.kind };
				}),
		);
		const own = entries.find(({ name, kind }) => name === "SKILL.md" && kind === "file");
		if (own) return [own.path];
		const looseHere = loose === (above.length === 0 ? "top" : "below");
		const found = await Promise.all(
			entries.map(async ({ name, path, kind }) => {
				if (name.startsWith(".") || name === "node_modules") return [];
				if (kind === "directory") return filesIn(path, loose, [...above, real]);
				return looseHere && kind === "file" && name.endsWith(".md") ? [path] : [];
			}),
		);
		return found.flat();
	}

	const found = await Promise.all(
		roots.map(async ({ path, source, loose }) =>
			Promise.all(
				(await filesIn(path, loose, [])).map(async (file): Promise<Skill[]> => {
					const text = present(await env.readTextFile(file, context));
					const skill = text === undefined ? undefined : parseSkill(text, file);
					return skill === undefined ? [] : [{ ...skill, path: file, source }];
				}),
			),
		),
	);
	return found.flat(2);
}
