// The settings page part: the prompt switch and one switch per skill found where agents at the place work.
import { type Context, type SessionId, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useLocate,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useState } from "react";
import { type Settings as SettingsData, type Skill, SkillSearch } from "../contract.ts";
import { messages } from "../messages.ts";

export const SETTINGS_READ = ["list", "off"] as const;

type Props = ThingSettingsProps<typeof SkillSearch, typeof SETTINGS_READ>;
type Place = { machine: MachineId; folder: string };
/** Where to look; `undefined` while it loads, `null` when agents work nowhere the reader may look. */
type Where = Place | null | undefined;

export function Settings(props: Props) {
	const { t } = useMessages(messages);
	const { held, workspace, thing } = props;
	const located = useLocate({ kind: "thing", workspace, thing });
	const showList = props.readOnly ? undefined : held.can.edit?.showList;
	if (located.kind === "loading") return null;
	const inSession = located.kind === "ready" && located.path.at(-1)?.kind === SessionWorkspace.name;
	return (
		<>
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<Switch
					checked={held.data.list}
					description={t("listLine")}
					held={held}
					label={t("list")}
					save={showList && ((on, ctx) => showList({ on }, ctx))}
				/>
			</RowList>
			{inSession ? <SessionSkills {...props} session={sessionOf(workspace)!} /> : <PlaceSkills {...props} />}
		</>
	);
}

function SessionSkills({ session, ...props }: Props & { session: SessionId }) {
	const location = useConversationLocation(session, undefined);
	const where = location.kind === "ready" ? location.chosen : location.kind === "loading" ? undefined : null;
	return <Skills {...props} where={where} />;
}

/** At a project or Global: where a new session starts, else This device's home folder. */
function PlaceSkills(props: Props) {
	const defaults = useNearestDefaults(props.workspace);
	const devices = useThings(props.workspace, { kind: ThisDevice });
	const start = defaults.kind === "ready" ? defaults.defaults?.location : undefined;
	let where: Where;
	if (start) where = start.kind === "folder" ? start.location : { machine: start.machine, folder: "" };
	else if (defaults.kind !== "loading" && devices.kind !== "loading") {
		const device = devices.kind === "ready" ? devices.rows[0]?.thing : undefined;
		where = device === undefined ? null : { machine: device as MachineId, folder: "" };
	}
	return <Skills {...props} where={where} />;
}

function Skills({ held, readOnly, where }: Props & { where: Where }) {
	const { t } = useMessages(messages);
	const looking = useAction(held);
	const [found, setFound] = useState<Place & { skills: readonly Skill[] }>();
	const { overlap } = looking;
	const find = held.can.read?.find;
	const machine = where?.machine;
	const folder = where?.folder;
	useEffect(() => {
		if (!find || machine === undefined || folder === undefined) return;
		let current = true;
		overlap((ctx) => find({ machine, folder }, ctx)).then((result) => {
			if (current && result.kind === "done") setFound({ machine, folder, skills: result.value });
		});
		return () => {
			current = false;
		};
	}, [find, machine, folder, overlap]);

	if (where === null) return <RowNote>{t("nowhere")}</RowNote>;
	if (looking.error !== undefined) return <ErrorLine text={looking.error} />;
	// What another place's look found is not shown for this one.
	if (found === undefined || found.machine !== machine || found.folder !== folder)
		return <RowNote>{t("reading")}</RowNote>;
	const { off } = held.data;
	const switchSkill = readOnly ? undefined : held.can.edit?.switchSkill;
	const rows = new Map<string, string>();
	for (const { name, description, mentionOnly } of found.skills)
		if (!rows.has(name)) rows.set(name, mentionOnly ? `${t("mentionOnly")}. ${description}` : description);
	for (const name of off) if (!rows.has(name)) rows.set(name, t("missing"));
	if (rows.size === 0) return <RowNote>{t("none")}</RowNote>;
	return (
		<>
			<RowHeading>{t("skills")}</RowHeading>
			<RowList>
				{[...rows].map(([skill, description]) => (
					<Switch
						checked={!off.includes(skill)}
						description={description}
						held={held}
						key={skill}
						label={skill}
						save={switchSkill && ((on, ctx) => switchSkill({ skill, on }, ctx))}
					/>
				))}
			</RowList>
		</>
	);
}

/** One switch, saved by itself: only its own row waits, and shows why a change was refused. */
function Switch({
	held,
	save,
	...row
}: {
	held: Props["held"];
	label: string;
	description: string;
	checked: boolean;
	save: ((on: boolean, ctx: Context) => Promise<unknown>) | undefined;
}) {
	const action = useAction(held);
	return (
		<>
			<SwitchRow
				{...row}
				disabled={action.pending}
				onChange={save && ((on) => action.run((ctx) => save(on, ctx)))}
			/>
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}

const FIRST: SettingsData = { list: false, off: [] };

type MakeFormProps = MakeProps<Partial<SettingsData>>;

/** Override here: a copy of the settings it replaces. */
export function Make({ overrides, ...props }: MakeFormProps) {
	return overrides === undefined ? <MakeForm {...props} start={FIRST} /> : <MakeCopy {...props} from={overrides} />;
}

function MakeCopy({ from, ...props }: MakeFormProps & { from: ThingId }) {
	const { workspace }: { workspace: WorkspaceId } = props;
	const pick = ({ list, off }: SettingsData) => ({ list, off });
	const { start } = useOverriddenStart(SkillSearch, workspace, from, SETTINGS_READ, pick, FIRST);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ onState, prefill, start }: MakeFormProps & { start: SettingsData }) {
	const { t } = useMessages(messages);
	useMakeState(onState, () => ({ kind: "ready", input: { ...start, ...prefill } }), [start, prefill]);
	return <RowNote>{t("makeNote")}</RowNote>;
}
