// The look for skill files, on real folders.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { findSkills } from "../src/find.ts";

let home: string;
before(async () => {
	home = await realpath(await mkdtemp(join(tmpdir(), "config-roam-find-")));
});
after(() => rm(home, { recursive: true, force: true }));

async function skill(file: string, description: string) {
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, `---\ndescription: ${description}\n---\n`);
}

it("ends for a folder that is no full path, and for one with a separator at its end", { timeout: 5_000 }, async () => {
	await skill(join(home, "work/.agents/skills/build/SKILL.md"), "Build.");
	const env = new NodeExecutionEnv({ cwd: home });
	for (const folder of ["work", ".", "..", join(home, "work/")]) await findSkills(env, home, folder, context);
	const found = await findSkills(env, home, `${join(home, "work/app")}/`, context);
	assert.deepEqual(
		found.map(({ name }) => name),
		["build"],
	);
});
