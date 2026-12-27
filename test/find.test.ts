// The look for skill files, on real folders.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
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

it("goes through a folder that many links reach only once", { timeout: 30_000 }, async () => {
	const at = join(home, "links");
	const level = (n: number) => join(at, "levels", String(n));
	for (let n = 0; n < 10; n++) {
		await mkdir(level(n), { recursive: true });
		for (const name of ["a", "b"]) await symlink(level(n + 1), join(level(n), name));
	}
	await skill(join(level(10), "deep/SKILL.md"), "Deep.");
	await mkdir(join(at, ".pi"));
	await symlink(level(0), join(at, ".pi/skills"));
	const env = new NodeExecutionEnv({ cwd: home });
	const list = env.listDir.bind(env);
	let looks = 0;
	env.listDir = (...args) => {
		looks++;
		return list(...args);
	};
	const found = await findSkills(env, home, at, context);
	assert.deepEqual(
		found.map(({ name }) => name),
		["deep"],
	);
	assert.ok(looks < 100, `${looks} folders read`);
});

it("keeps a skill under each name its links give it, in name order", async () => {
	const at = join(home, "names");
	await skill(join(at, "shared/SKILL.md"), "Shared.");
	await skill(join(at, ".pi/skills/m/inner/SKILL.md"), "Inner.");
	await skill(join(at, ".pi/skills/top.md"), "Loose.");
	for (const name of ["a", "z"]) await symlink(join(at, "shared"), join(at, ".pi/skills", name));
	const found = await findSkills(new NodeExecutionEnv({ cwd: home }), home, at, context);
	assert.deepEqual(
		found.map(({ name }) => name),
		["a", "inner", "top", "z"],
	);
});

it("takes the skills of the home folder itself as home ones, and those of a folder below as a project's", async () => {
	const own = join(home, "person");
	await skill(join(own, ".pi/skills/a.md"), "A.");
	await skill(join(own, ".agents/skills/b/SKILL.md"), "B.");
	await skill(join(own, "app/.pi/skills/c.md"), "C.");
	const env = new NodeExecutionEnv({ cwd: own });
	const sources = async (folder: string) =>
		(await findSkills(env, own, folder, context)).map(({ name, source }) => [name, source]);
	assert.deepEqual(await sources(own), [
		["a", "user"],
		["b", "user"],
	]);
	assert.deepEqual(await sources(join(own, "app")), [
		["c", "project"],
		["b", "user"],
	]);
});

it("names each loose file without a name by its own file name", async () => {
	const at = join(home, "loose");
	await skill(join(at, ".pi/skills/one.md"), "One.");
	await skill(join(at, ".pi/skills/two.md"), "Two.");
	await skill(join(at, ".agents/skills/group/three.md"), "Three.");
	const found = await findSkills(new NodeExecutionEnv({ cwd: home }), home, at, context);
	assert.deepEqual(
		found.map(({ name }) => name),
		["one", "two", "three"],
	);
});

it("reads a bounded part of a huge folder, and still every other skills folder", { timeout: 60_000 }, async () => {
	const at = join(home, "huge");
	const big = join(at, "big");
	for (let n = 0; n < 1_500; n++) await mkdir(join(big, "many", String(n)), { recursive: true });
	await skill(join(big, "early/SKILL.md"), "Early.");
	await skill(join(big, "long/SKILL.md"), "x".repeat(600_000));
	await skill(join(big, "1/2/3/4/5/6/7/8/9/deep/SKILL.md"), "Deep.");
	await mkdir(join(at, ".agents/skills"), { recursive: true });
	await symlink(big, join(at, ".agents/skills/link"));
	await skill(join(at, "own/.agents/skills/mine/SKILL.md"), "Mine.");
	const env = new NodeExecutionEnv({ cwd: home });
	const list = env.listDir.bind(env);
	const read = env.readTextFile.bind(env);
	const count = { folders: 0, now: 0, most: 0, characters: 0 };
	env.listDir = async (...args) => {
		count.folders++;
		count.most = Math.max(count.most, ++count.now);
		try {
			return await list(...args);
		} finally {
			count.now--;
		}
	};
	env.readTextFile = async (...args) => {
		const text = await read(...args);
		if (text.ok) count.characters += text.value.length;
		return text;
	};
	const found = await findSkills(env, home, join(at, "own"), context);
	assert.deepEqual(
		found.map(({ name }) => name),
		["mine", "early"],
	);
	assert.ok(count.folders < 1_100, `${count.folders} folders read`);
	assert.ok(count.most < 200, `${count.most} folders read at once`);
	assert.ok(count.characters < 10_000, `${count.characters} characters read`);
});
