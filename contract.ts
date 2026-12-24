// The skill search kind: whether the skills list stays in the prompt, and which skills are off. The nearest one applies.
import {
	admin,
	arr,
	bool,
	editor,
	method,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { configPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

const SkillName = str({ min: 1, max: 200 });

/** A skill found on a machine. `source` is the switch of Pi's own Skills that covers it. */
export const Skill = obj({
	name: str(),
	description: str(),
	path: str(),
	source: oneOf("user", "project"),
	/** `disable-model-invocation: true`: only a person's `/skill:name` loads it. */
	mentionOnly: bool(),
});
export type Skill = Static<typeof Skill>;

export const Settings = obj({ list: bool(), off: arr(SkillName) });
export type Settings = Static<typeof Settings>;

export const SkillSearch = configPlugin.thing("skills", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { list: bool(), off: arr(SkillName) },
	methods: {
		showList: method(obj({ on: bool() })),
		switchSkill: method(obj({ skill: SkillName, on: bool() })),
		/** The skills an agent working in `folder` of `machine` finds, also those switched off; `""`: the home folder. */
		find: method(obj({ machine: MachineId, folder: str({ max: 4096 }) }), arr(Skill)),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["list", "off", "find"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "showList", "switchSkill"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ list: opt(bool()), off: opt(arr(SkillName)) }),
	seed: { name: "Skill search", input: {} },
});
