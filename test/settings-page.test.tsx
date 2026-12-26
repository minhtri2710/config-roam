// The settings page part and the make form in a page of a real browser on a real Pi, on skill files in its machine's home.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { IdOf, Source, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type SessionDefaultsId, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type MakeState, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { SkillSearch } from "../contract.ts";
import { Make, SETTINGS_READ, Settings } from "../src/settings.tsx";
import { skill, startIn } from "./settings-page.node.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

function opened(as: "owner" | "viewer") {
	return componentPage({
		as,
		builtIns: ["things", "transcript", "mentions", "preferences", "environments", "sessions"],
	});
}

/** The one thing of `kind` a Pi starts with. */
async function seeded(page: ComponentPage, kind: string) {
	return (await page.things.placesIn(page.pi)).find((each) => each.kind === kind)!.thing;
}

function Shown({ search, workspace }: { search: IdOf<typeof SkillSearch>; workspace: WorkspaceId }) {
	const hold = useThing(SkillSearch, workspace, search, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<Settings held={hold.held} kept={null} readOnly={false} route={NO_ROUTE} thing={search} workspace={workspace} />
	) : null;
}

const row = (on: ComponentPage, name: RegExp) => on.screen.findByRole("switch", { name });

it("lists the machine's skills with a switch each, and saves a switch and the list switch", async () => {
	const on = await opened("owner");
	await skill("", "pdf-forms", "Fill in forms.");
	await skill("", "secret", "Hidden.", "disable-model-invocation: true\n");
	const search = await on.make(SkillSearch, { input: { off: ["gone"] } });
	on.render(<Shown search={search} workspace={on.team} />);
	const pdf = await row(on, /pdf-forms/);
	await on.loaded();
	assert.equal(pdf.getAttribute("aria-checked"), "true");
	await on.screen.findByText(/Loads only when a person names it\. Hidden\./);
	assert.equal((await row(on, /gone/)).getAttribute("aria-checked"), "false");
	await on.user.click(pdf);
	await waitFor(async () => assert.equal((await row(on, /pdf-forms/)).getAttribute("aria-checked"), "false"));
	const list = await row(on, /Show the skills list/);
	assert.equal(list.getAttribute("aria-checked"), "false");
	await on.user.click(list);
	await waitFor(async () =>
		assert.equal((await row(on, /Show the skills list/)).getAttribute("aria-checked"), "true"),
	);
	const calls = on.calls.log.filter(({ method }) => ["find", "switchSkill", "showList"].includes(method));
	assert.deepEqual(calls.find(({ method }) => method === "find")?.args, [
		{ machine: await seeded(on, ThisDevice.name), folder: "" },
	]);
	assert.deepEqual(
		calls.filter(({ method }) => method !== "find").map(({ args }) => args),
		[[{ skill: "pdf-forms", on: false }], [{ on: true }]],
	);
});

it("shows no skills of the folder agents worked in before while it looks in the new one", async () => {
	const on = await opened("owner");
	const one = await skill("one", "pdf-forms", "Fill in forms.");
	const two = await skill("two", "other", "Another.");
	const machine = (await seeded(on, ThisDevice.name)) as MachineId;
	const defaults = (await seeded(on, SessionDefaultsKind.name)) as SessionDefaultsId;
	const at = (folder: string) => ({ kind: "folder", location: { machine, folder: folder as never } }) as const;
	await startIn(on.pi, defaults, at(one));
	const search = await on.make(SkillSearch);
	on.render(<Shown search={search} workspace={on.team} />);
	await row(on, /pdf-forms/);
	await on.loaded();
	const second = on.calls.hold(SkillSearch, "find");
	await startIn(on.pi, defaults, at(two));
	assert.deepEqual((await second.made).args, [{ machine, folder: two }]);
	await on.screen.findByText(/Looking for skills/);
	assert.ok(on.screen.queryByRole("switch", { name: /pdf-forms/ }) === null, "the old folder's skill is gone");
	second.release();
	await row(on, /other/);
});

it("shows a reader the switches without letting them change one", async () => {
	const on = await opened("viewer");
	// The machine is theirs to use, so that they see its skills; the settings are not theirs to edit.
	const party = { kind: "person", person: on.person } as const;
	const thing = await seeded(on, ThisDevice.name);
	await on.things.setRole({ workspace: on.pi, thing, party, role: "editor", source: BY, by: BY });
	await skill("", "pdf-forms", "Fill in forms.");
	const search = await on.make(SkillSearch);
	on.render(<Shown search={search} workspace={on.team} />);
	const pdf = await row(on, /pdf-forms/);
	await on.loaded();
	assert.equal(pdf.getAttribute("aria-disabled"), "true");
	// By hand: `user.click` waits until the switch is enabled.
	await on.user.mouse.move(pdf);
	await on.user.mouse.down();
	await on.user.mouse.up();
	await on.loaded();
	assert.equal(on.calls.log.filter(({ method }) => method === "switchSkill").length, 0);
	assert.equal((await row(on, /pdf-forms/)).getAttribute("aria-checked"), "true");
});

function Making({ from, workspace }: { from: IdOf<typeof SkillSearch>; workspace: WorkspaceId }) {
	const [state, setState] = useState<MakeState<unknown>>();
	return (
		<>
			<Make blocked={false} onState={setState} overrides={from} workspace={workspace} />
			<output>{JSON.stringify(state)}</output>
		</>
	);
}

it("starts Override here as a copy of the settings above", async () => {
	// Who may only read the settings above, and make their own below.
	const on = await opened("viewer");
	const from = await on.make(SkillSearch, { input: { list: true, off: ["gone"] } });
	const below = await on.things.makeWorkspace({
		kind: Place.name,
		workspace: on.team,
		name: "Below",
		input: {},
		by: BY,
	});
	const party = { kind: "person", person: on.person } as const;
	await on.things.setRole({ workspace: below, party, role: "editor", source: BY, by: BY });
	on.render(<Making from={from} workspace={below} />);
	const text = () => document.querySelector("output")?.textContent;
	await waitFor(() => assert.ok(text()));
	assert.deepEqual(JSON.parse(text()!), { kind: "ready", input: { list: true, off: ["gone"] } });
});
