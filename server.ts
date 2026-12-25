import { defineFacet, invalid, isFullPath } from "@earendil-works/pi-roam/v1";
import { Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { Settings as SettingsSchema, SkillSearch } from "./contract.ts";
import { configPlugin } from "./plugin.ts";
import { findSkills } from "./src/find.ts";

const Settings = configPlugin.thingValue(SkillSearch, "settings", {
	version: 1,
	schema: SettingsSchema,
	empty: { list: false, off: [] },
});

export default defineFacet((host) => {
	thingServer(host, SkillSearch, {
		values: [Settings],
		implement: ({ thing, workspace, caller, self }) => {
			const settings = Settings.at(self, thing);
			const things = self.get(Things, {});
			const machines = self.registry(MachineConnections);
			return {
				list: () => self.derive([settings.value], ([{ list }]) => list),
				off: () => self.derive([settings.value], ([{ off }]) => off),
				showList: async ({ on }, ctx) => {
					await settings.update((now) => ({ ...now, list: on }), ctx);
					return null;
				},
				switchSkill: async ({ skill, on }, ctx) => {
					await settings.update((now) => {
						const others = now.off.filter((name) => name !== skill);
						return { ...now, off: on ? others : [...others, skill].sort() };
					}, ctx);
					return null;
				},
				find: async ({ machine, folder }, ctx) => {
					if (folder !== "" && !isFullPath(folder)) throw invalid("args", "The folder must be a full path.");
					checkMachine(machine, caller, await machineAnswer(things, workspace, machine, caller, ctx));
					const at = await reachMachine(things, machines.value, workspace, machine, ctx);
					return at === undefined ? [] : findSkills(at.env, at.home, folder || at.home, ctx);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Settings.start(thing, { list: input.list ?? false, off: input.off ?? [] }, ctx);
		},
	});
});
