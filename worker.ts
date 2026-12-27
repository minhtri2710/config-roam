// The agent's side. Pi's own `skills` prompt section is wrapped, so its switches and `@` mentions stay as they are.
// Loaded skills live in a prompt section of this plugin's: Durable stores it with the conversation, so it survives a
// worker restart without a store here.
import {
	agentTool,
	arr,
	contribute,
	defineFacet,
	int,
	obj,
	oneOf,
	opt,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, inputAuthor, inputMentions, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import {
	AssistantEntry,
	type ConversationId,
	chord,
	defineExtension,
	type EntryRecord,
	type ExecutionEnv,
	type PromptInput,
	SystemEntry,
	ToolResultEntry,
	wrapSection,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	HarnessPlugins,
	type HeldThing,
	HeldThings,
	SessionHarness,
	shownText,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type Skill, SkillSearch } from "./contract.ts";
import { configPlugin } from "./plugin.ts";
import {
	autoloadSkill,
	firstOfName,
	hasSkill,
	namedSkills,
	searchSkills,
	skillBlock,
	skillsList,
} from "./src/skills.ts";

type Context = Parameters<ExecutionEnv["readTextFile"]>[1];

const SEARCH = agentTool(SkillSearch.name, "search");
const LOADED = "loaded_skills";
/** Pi's mention type of a skill picked with `@`. */
const SKILL_MENTION = "pi.prompt.skill";
/** The most characters of skill text one search returns, and of a skill that loads by itself. */
const MAX_CHARS = 24_000;
const MAX_RESULTS = 8;

const HINT = `Skills are specialized instructions for specific tasks. They are not listed here: when a task may have one, search with ${SEARCH}({ queries: ["pdf forms"] }) in Code Mode, which returns the matching skills with the text of the best ones.`;
const LOADED_INTRO =
	"Skills loaded for this conversation, because a message names them (/skill:name) or clearly matches them. Follow one where it fits the task.";

export default defineFacet((host) =>
	contribute(host, configPlugin.id("agent"), (self) => {
		const holding = self.registry(HeldThings);
		const harness = self.registry(SessionHarness);

		/** The settings in effect here; `undefined` when disabled here, and then Pi's own section stays. */
		const settings = () => {
			const nearest = holding.value?.things.get(SkillSearch.name)?.at(-1) as
				| HeldThing<typeof SkillSearch>
				| undefined;
			return nearest && withTicks(nearest.ref, "read");
		};

		/** The skills switched on where `conversation` works, project ones first, also several of one name. */
		async function skillsFor(conversation: ConversationId, context: Context): Promise<Skill[]> {
			const search = settings();
			const own = holding.value?.things.get(SkillsKind.name)?.at(-1) as HeldThing<typeof SkillsKind> | undefined;
			const sources = own && withTicks(own.ref, "read");
			const location = await harness.value?.location(conversationKey(conversation), context);
			if (!search || !sources || !location) return [];
			const found = await chord((ctx) => search.find(location, ctx), context);
			const off = new Set(search.off.value);
			return found.filter(({ name, source }) => !off.has(name) && sources[source].value);
		}

		/** The messages the coming request answers first: the inputs after the last answer or prompt change. */
		async function newInputs(conversation: ConversationId, context: Context): Promise<EntryRecord[]> {
			const open = await harness.value?.durable.conversation(conversation, context);
			const page = await open?.entries({}, 50, undefined, context);
			const entries = page?.items ?? [];
			const end = entries.findIndex((e) => AssistantEntry.is(e) || SystemEntry.is(e) || ToolResultEntry.is(e));
			return entries.slice(0, end === -1 ? undefined : end).reverse();
		}

		async function loadedSkills({ conversationId, env, shown }: PromptInput, context: Context) {
			let text = shownText(shown, LOADED);
			const search = settings();
			if (!search || !env) return text;
			let skills: Skill[] | undefined;
			const load = async (skill: Skill | undefined, max?: number) => {
				if (!skill || hasSkill(text ?? "", skill)) return;
				const file = await env.readTextFile(skill.path, context);
				if (file.ok) text = `${text ?? LOADED_INTRO}\n\n${skillBlock(skill, file.value, max)}`;
			};
			for (const entry of await newInputs(conversationId, context)) {
				const author = inputAuthor(entry);
				// A person's words, or the main agent's task for a subagent; never another session's or a plugin's text.
				if (author?.kind !== "person" && !(author?.kind === "conversation" && author.main)) continue;
				const message = entry.model?.[0];
				if (message?.role !== "user" || typeof message.content === "string") continue;
				const said = saidParts(message.content, entry)
					.flatMap((part) => (part.type === "text" ? [part.text] : []))
					.join("\n");
				skills ??= await skillsFor(conversationId, context);
				for (const name of namedSkills(said)) await load(skills.find((skill) => skill.name === name));
				// An `@` mention brings its skill's block with it: the person chose, so nothing else loads.
				const mentions = inputMentions(entry);
				if (search.list.value || mentions.some(({ type, blocks }) => type === SKILL_MENTION && blocks > 0))
					continue;
				// Nobody chose what loads here, so it is never a project's: that is text of whoever wrote the project.
				const home = firstOfName(skills.filter(({ source }) => source === "user"));
				const open = home.filter((skill) => !skill.mentionOnly && !hasSkill(text ?? "", skill));
				await load(autoloadSkill(said, open), MAX_CHARS);
			}
			return text;
		}

		self.contribute(HarnessPlugins, [
			defineExtension({
				name: configPlugin.id("prompt"),
				wraps: [
					wrapSection("skills", (section) => ({
						...section,
						render: async (input, context) => {
							const search = settings();
							if (!search) return section.render(input, context);
							const skills = firstOfName(await skillsFor(input.conversationId, context)).filter(
								(skill) => !skill.mentionOnly,
							);
							if (skills.length === 0) return undefined;
							return search.list.value ? skillsList(skills) : HINT;
						},
					})),
				],
				sections: [{ key: LOADED, render: loadedSkills }],
			}),
		]);

		thingHarness(self, SkillSearch, (things) => {
			if (things.length === 0) return {};
			return {
				description: "Skills: search the installed specialized instructions by words or name and get their text.",
				tools: [
					defineTool({
						name: SEARCH,
						description:
							"Finds installed skills by words or by name. Give several short queries for several topics. The best match of each query comes with its text (content); read the others from path.",
						parameters: obj({ queries: arr(str({ min: 1, max: 500 }), { min: 1, max: 10 }) }),
						structuredOutputSchema: obj({
							matches: arr(
								obj({
									name: str(),
									description: str(),
									path: str(),
									source: oneOf("user", "project"),
									score: int(),
									content: opt(str()),
								}),
							),
						}),
						replay: "safe",
						execute: async ({ queries }, api, context) => {
							const { env } = api;
							if (!env) throw new Error("This conversation works on no machine, so it has no skills.");
							const skills = firstOfName(await skillsFor(api.conversationId, context)).filter(
								(skill) => !skill.mentionOnly,
							);
							const { ranked, best } = searchSkills(queries, skills);
							const matches = await Promise.all(
								ranked.slice(0, Math.max(MAX_RESULTS, best)).map(async ({ skill, score }, index) => {
									const { name, description, path, source } = skill;
									const file = index < best ? await env.readTextFile(path, context) : undefined;
									const content = file?.ok
										? skillBlock(skill, file.value, Math.floor(MAX_CHARS / best))
										: undefined;
									const shown = { name, description, path, source, score };
									return content === undefined ? shown : { ...shown, content };
								}),
							);
							return answered({ matches });
						},
					}),
				],
			};
		});
	}),
);
