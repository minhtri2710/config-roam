// The whole flow in a real session worker on a real test server, on skill files in the test machine's home and project.
import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type KindName,
	type PiRoamPrincipal,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import type { HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { SkillSearch } from "../contract.ts";

type Edit = {
	showList(args: { on: boolean }, ctx: Ctx<PiRoamPrincipal>): Promise<unknown>;
	switchSkill(args: { skill: string; on: boolean }, ctx: Ctx<PiRoamPrincipal>): Promise<unknown>;
};

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let server: TestServer;
let h: TestHarness;
let project: string;
let machine: MachineId;

async function skill(file: string, name: string, description: string, body: string, more = "") {
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, `---\nname: ${name}\ndescription: ${description}\n${more}---\n${body}\n`);
}

before(async () => {
	server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	project = join(server.home, "work", "app");
	await mkdir(join(server.home, "work", ".git"), { recursive: true });
	await mkdir(project, { recursive: true });
	const user = join(server.home, ".agents/skills");
	await skill(join(user, "pdf-forms/SKILL.md"), "pdf-forms", "Fill in PDF forms.", "PDF BODY");
	await skill(
		join(user, "secret/SKILL.md"),
		"secret",
		"Secret pdf forms.",
		"SECRET BODY",
		"disable-model-invocation: true\n",
	);
	await skill(join(user, "release/SKILL.md"), "release", "Home release.", "HOME RELEASE");
	await skill(join(server.home, ".pi/agent/skills/cli-only/SKILL.md"), "cli-only", "From the Pi CLI.", "CLI BODY");
	await skill(
		join(server.home, "work/.agents/skills/release/SKILL.md"),
		"release",
		"Cut a release.",
		"PROJECT RELEASE",
	);
	await skill(join(project, ".pi/skills/deploy/SKILL.md"), "deploy", "Deploy the site.", "PROJECT DEPLOY");
	await symlink(user, join(user, "loop"));
	machine = (await server.host.root((ctx) => oneThing(ThisDevice.name, ctx), context)) as MachineId;
	h = await testHarness(
		server,
		{
			plugins: [ROOT, builtInPlugin("environments"), builtInPlugin("prompt"), builtInPlugin("mentions")],
			location: { machine, folder: project as FolderPath },
		},
		context,
	);
});
after(async () => {
	await h?.close(context);
	await server?.close(context);
});

async function oneThing(kind: KindName, ctx: Ctx<PiRoamPrincipal>) {
	return until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", within(kind, ctx));
}

/** Runs `run` on the settings in Pi as the machine's owner, and waits until the session's agents see `off` and `list`. */
async function change(call: (edit: Edit, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>, list: boolean, off: string[]) {
	const thing = await server.host.root(
		async (ctx) => {
			const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
			const id = await oneThing(SkillSearch.name, ctx);
			await call(withTicks(await ctx.get(SkillSearch.contract, { workspace, thing: id as never }), "edit")!, ctx);
			return id;
		},
		context,
		{ principal: await owner(server, context) },
	);
	const held = (await h.held(thing as never, () => true, context)) as unknown as HeldThing<typeof SkillSearch>;
	const read = withTicks(held.ref, "read")!;
	await until(read.list, (now) => now === list, within("list", context));
	await until(read.off, (now) => now.join() === off.join(), within("off", context));
}

async function say(text: string): Promise<ReadonlyMap<string, string>> {
	h.respond([fauxAssistantMessage("ok")]);
	await h.ask(text, context);
	return h.sections();
}
const loaded = () => h.sections().get("loaded_skills") ?? "";

async function search(...queries: string[]) {
	const code = `return await tools.beowulf__config__skills__search(${JSON.stringify({ queries })})`;
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage("ok"),
	]);
	await h.ask("go", context);
	const { text, isError } = h.results().at(-1)!;
	assert.equal(isError, false, text);
	return JSON.parse(text.slice(text.indexOf("{"))).matches as {
		name: string;
		path: string;
		source: string;
		content?: string;
	}[];
}

it("keeps the skills list out of the prompt and says how to search", async () => {
	const skills = (await say("hello")).get("skills") ?? "";
	assert.match(skills, /beowulf__config__skills__search/);
	assert.doesNotMatch(skills, /pdf-forms/);
	assert.equal(loaded(), "");
});

it("finds skills by words, with the text of the best, the project's before the home's", async () => {
	const found = await search("fill pdf", "release", "cli");
	assert.deepEqual(
		found.map(({ name }) => name),
		["pdf-forms", "release", "cli-only"],
	);
	assert.match(found[0]!.content!, /PDF BODY/);
	assert.match(found[1]!.content!, /PROJECT RELEASE/);
	assert.equal(found[1]!.path, join(server.home, "work/.agents/skills/release/SKILL.md"));
	assert.equal(loaded(), "", "a search loads nothing into the prompt");
});

it("loads no project skill by itself, and the home one of a name a project skill has too", async () => {
	await say("deploy the site");
	await say("cut a release");
	assert.equal(loaded(), "");
	await say("cut the home release");
	assert.match(loaded(), /HOME RELEASE/);
	assert.doesNotMatch(loaded(), /PROJECT/);
	await say("/skill:deploy the site");
	assert.match(loaded(), /PROJECT DEPLOY/);
	const [found] = await search("deploy");
	assert.equal(found?.source, "project");
	assert.match(found!.content!, /PROJECT DEPLOY/);
});

it("loads nothing by itself beside a skill picked with @", async () => {
	h.respond([fauxAssistantMessage("ok")]);
	const said = "@release then fill in this pdf form";
	const block = '<skill name="release" location="/r">\nPICKED\n</skill>';
	const mention = { type: "pi.prompt.skill" as MentionTypeName, subject: { name: "release" }, label: "release" };
	const harness = await h.harness(context);
	const id = await harness.submit(
		undefined,
		{
			text: said,
			requestId: "picked",
			author: { kind: "person", person: (await owner(server, context)).person, name: "Owner" },
			mentions: async () => ({
				text: said,
				mentions: [
					{
						mention: { ...mention, at: 0, end: 8, outcome: "expanded" },
						content: [{ type: "text", text: block }],
					},
				],
			}),
		},
		context,
	);
	await (await harness.durable.submission(id, context))!.wait(context);
	assert.doesNotMatch(loaded(), /PDF BODY/);
});

it("loads a clear match also when the message quotes a skill's block", async () => {
	await say('What does <skill name="x"> mean? Then fill in this pdf form.');
	assert.match(loaded(), /PDF BODY/);
});

it("loads a clearly matching skill once, and keeps it through a worker restart", async () => {
	await say("fill in this pdf form please");
	assert.match(loaded(), /PDF BODY/);
	const first = loaded();
	await h.restart(context);
	await say("fill in another pdf form please");
	assert.equal(loaded(), first);
});

it("loads /skill:name anywhere in a message, also one the model never sees", async () => {
	await say("do this with (/skill:secret) and /skill:unknown");
	assert.match(loaded(), /PDF BODY[\s\S]*SECRET BODY/);
	await say("/skill:release now");
	assert.match(loaded(), /PROJECT RELEASE/);
	assert.deepEqual(h.errors, []);
});

it("leaves a skill that is switched off out of the search, the list and /skill:name", async () => {
	await change((edit, ctx) => edit.switchSkill({ skill: "cli-only", on: false }, ctx), false, ["cli-only"]);
	assert.deepEqual(await search("cli"), []);
	await say("/skill:cli-only");
	assert.doesNotMatch(loaded(), /CLI BODY/);
	await change((edit, ctx) => edit.showList({ on: true }, ctx), true, ["cli-only"]);
	const list = (await say("hello")).get("skills") ?? "";
	assert.match(list, /<name>pdf-forms<\/name>/);
	assert.doesNotMatch(list, /cli-only|secret/);
	await change((edit, ctx) => edit.switchSkill({ skill: "cli-only", on: true }, ctx), true, []);
	assert.match((await say("hello again")).get("skills")!, /cli-only/);
});

it("shows a person the skills of a machine, also those switched off and those only a person loads", async () => {
	const find = (folder: string) =>
		server.host.root(async (ctx) => {
			const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
			const id = await oneThing(SkillSearch.name, ctx);
			const ref = await ctx.get(SkillSearch.contract, { workspace, thing: id as never });
			return withTicks(ref, "read")!.find({ machine, folder }, ctx);
		}, context);
	const summary = (await find(project)).map(({ name, source, mentionOnly }) => [name, source, mentionOnly]);
	assert.deepEqual(summary, [
		["deploy", "project", false],
		["release", "project", false],
		["cli-only", "user", false],
		["pdf-forms", "user", false],
		["release", "user", false],
		["secret", "user", true],
	]);
	assert.equal((await find("")).filter(({ name }) => name === "release").length, 1);
	for (const folder of ["work/app", ".", "~/work"]) await assert.rejects(find(folder), /full path/);
});

it("gives Pi's own list back where it is disabled", async () => {
	await server.host.root(
		async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: h.workspace }), "hide")!;
			await place.hideThing({ thing: (await oneThing(SkillSearch.name, ctx)) as never, shown: false }, ctx);
		},
		context,
		{ principal: await owner(server, context) },
	);
	await h.restart(context);
	const list = (await say("hello")).get("skills") ?? "";
	assert.match(list, /<name>pdf-forms<\/name>/);
	assert.doesNotMatch(list, /cli-only/, "Pi itself doesn't read ~/.pi/agent/skills");
});
