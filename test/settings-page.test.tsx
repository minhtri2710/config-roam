// The settings page part and the make form on page stand-ins.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type SessionDefaults, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { type MakeState, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type Skill, SkillSearch } from "../contract.ts";
import { Make, SETTINGS_READ, Settings } from "../src/settings.tsx";
import configWeb from "../web.tsx";

const pi = ids.workspace("pi");
const search = ids.thing("s1", SkillSearch);
const device = ids.thing("d1", ThisDevice);
const defaults = ids.thing("f1", SessionDefaultsKind);
const FOUND: Skill[] = [
	{ name: "pdf-forms", description: "Fill in forms.", path: "/h/p/SKILL.md", source: "user", mentionOnly: false },
	{ name: "secret", description: "Hidden.", path: "/h/s/SKILL.md", source: "user", mentionOnly: true },
];

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** `start`: the place's session defaults, when it has some; `find`: what a look answers. */
async function opened(
	ticks: string[],
	{
		start,
		find = async () => FOUND,
	}: {
		start?: ReturnType<typeof standInValue<SessionDefaults>>;
		find?: (args: { folder: string }) => Promise<Skill[]>;
	} = {},
) {
	const list = standInValue<boolean>(false);
	const off = standInValue<string[]>(["gone"]);
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "beowulf.config", facet: configWeb }],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					{ thing: search, kind: SkillSearch.name, name: "Skill search", ticks },
					{ thing: device, kind: ThisDevice.name, name: "This device", ticks: ["use"] },
					...(start
						? [{ thing: defaults, kind: SessionDefaultsKind.name, name: "Session defaults", ticks: ["read"] }]
						: []),
				],
			},
			serve: [
				standIn(SkillSearch, ({ self }) => ({
					list: () => list.watch(self),
					off: () => off.watch(self),
					showList: async ({ on }) => {
						list.set(on);
						return null;
					},
					switchSkill: async ({ skill, on }) => {
						off.set(on ? off.value.filter((name) => name !== skill) : [...off.value, skill]);
						return null;
					},
					find,
				})),
				...(start
					? [
							standIn(SessionDefaultsKind, ({ self }) => ({
								defaults: () => start.watch(self),
								setFields: async () => start.value,
							})),
						]
					: []),
			],
		},
		context,
	);
	return page;
}

const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

function Shown() {
	const hold = useThing(SkillSearch, pi, search, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<Settings held={hold.held} kept={null} readOnly={false} route={NO_ROUTE} thing={search} workspace={pi} />
	) : null;
}

const row = (on: PageStandIns, name: RegExp) => on.screen.findByRole("switch", { name });

it("lists the machine's skills with a switch each, and saves a switch and the list switch", async () => {
	const on = await opened(["read", "edit"]);
	on.render(<Shown />);
	const pdf = await row(on, /pdf-forms/);
	assert.equal(pdf.getAttribute("aria-checked"), "true");
	await on.screen.findByText(/Loads only when a person names it\. Hidden\./);
	assert.equal((await row(on, /gone/)).getAttribute("aria-checked"), "false");
	await on.user.click(pdf);
	await waitFor(async () => assert.equal((await row(on, /pdf-forms/)).getAttribute("aria-checked"), "false"));
	await on.user.click(await row(on, /Show the skills list/));
	await waitFor(async () =>
		assert.equal((await row(on, /Show the skills list/)).getAttribute("aria-checked"), "true"),
	);
	const calls = on.log.calls.filter(({ method }) => ["find", "switchSkill", "showList"].includes(method));
	assert.deepEqual(calls.find(({ method }) => method === "find")?.args, { machine: device, folder: "" });
	assert.deepEqual(
		calls.filter(({ method }) => method !== "find").map(({ args }) => args),
		[{ skill: "pdf-forms", on: false }, { on: true }],
	);
	assert.deepEqual(on.errors, []);
});

it("shows no skills of the folder agents worked in before while it looks in the new one", async () => {
	const at = (folder: string): SessionDefaults => ({
		model: null,
		location: { kind: "folder", location: { machine: device as never, folder: folder as never } },
		shared: true,
		opensWith: null,
	});
	const start = standInValue(at("/one"));
	const second = Promise.withResolvers<Skill[]>();
	const on = await opened(["read", "edit"], {
		start,
		find: ({ folder }) => (folder === "/one" ? Promise.resolve(FOUND) : second.promise),
	});
	on.render(<Shown />);
	await row(on, /pdf-forms/);
	start.set(at("/two"));
	await on.screen.findByText(/Looking for skills/);
	assert.equal(on.screen.queryByRole("switch", { name: /pdf-forms/ }), null);
	second.resolve([{ ...FOUND[0]!, name: "other" }]);
	await row(on, /other/);
	assert.deepEqual(on.errors, []);
});

it("shows a reader the switches without letting them change one", async () => {
	const on = await opened(["read"]);
	on.render(<Shown />);
	await on.user.click(await row(on, /pdf-forms/)).catch(() => {});
	assert.equal(on.log.calls.filter(({ method }) => method === "switchSkill").length, 0);
});

function Making() {
	const [state, setState] = useState<MakeState<unknown>>();
	return (
		<>
			<Make blocked={false} onState={setState} overrides={search} workspace={pi} />
			<output>{JSON.stringify(state)}</output>
		</>
	);
}

it("starts Override here as a copy of the settings above", async () => {
	const on = await opened(["read"]);
	on.render(<Making />);
	await waitFor(() =>
		assert.deepEqual(JSON.parse(document.querySelector("output")?.textContent || "null"), {
			kind: "ready",
			input: { list: false, off: ["gone"] },
		}),
	);
	assert.deepEqual(on.errors, []);
});
