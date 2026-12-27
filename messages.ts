import { configPlugin } from "./plugin.ts";

export const messages = configPlugin.messages({
	en: {
		kindTitle: "Skill search",
		tickRead: "See and search the skills",
		tickEdit: "Switch skills on and off",
		note: "Agents search for skills instead of reading the whole list in every prompt. A home folder skill that clearly matches a message loads by itself, a project's never does. /skill:name in a message loads that one.",
		list: "Show the skills list in the prompt",
		listLine: "On: agents see every skill's name and description, and none loads by itself.",
		skills: "Skills",
		reading: "Looking for skills…",
		none: "No skills found where agents here work.",
		nowhere: "Agents here work on no machine you can use, so there are no skills to show.",
		missing: "Off, not found where agents here work",
		mentionOnly: "Loads only when a person names it",
		makeNote: "Starts with the settings that apply here now. Change them after it is made.",
		hiddenLine: "Disabled here: agents here and below get Pi's own skills list back.",
	},
});
