// What the settings page's cases do on their server's machine: skill files, and where new sessions start.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT as context, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { type LocationChoice, type SessionDefaultsId, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, owner } from "@earendil-works/pi-roam/v1/testing";

/** Writes a skill below `folder` of This device's home; the folder's full path. */
export async function skill(folder: string, name: string, description: string, more = ""): Promise<string> {
	const at = join(caseServer().home, folder);
	const file = join(at, ".agents/skills", name, "SKILL.md");
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, `---\nname: ${name}\ndescription: ${description}\n${more}---\nBody\n`);
	return at;
}

/** Lets new sessions start in `location` from now on, as the machine's owner. */
export async function startIn(workspace: WorkspaceId, thing: SessionDefaultsId, location: LocationChoice) {
	const server = caseServer();
	await server.host.root(
		async (ctx) => {
			const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace, thing });
			await withTicks(defaults, "edit")!.setFields({ location }, ctx);
		},
		context,
		{ principal: await owner(server, context) },
	);
}
