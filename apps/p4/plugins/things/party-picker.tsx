// The picker as the components show it (Share's Add people, a group's Add member): the one search field (`SearchField`,
// bounded by the query's wire bound, so a paste never makes a call the host refuses), then the rows on the rows' grid
// (`ChoiceRow`: the party's mark and name, ✓ on the one picked), a failed list's reason. Persons and groups come whole
// and are filtered on the page as typed (the server's word rule, `matchesWords`), sorted by name: no request per
// keystroke. The sessions' agents are read a page at a time (`useAgentsPicker`), the query debounced, More while pages
// follow.

import { Stack } from "@earendil-works/elanor-react";
import type { Context, PickerRow, WorkspaceId } from "@earendil-works/p4/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	compareNames,
	matchesWords,
	PersonInitial,
	RowHeading,
	RowNote,
	SearchField,
	useAction,
	useAgentsPicker,
	useMessages,
	usePicker,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useState } from "react";
import { useDebounced } from "./debounced.ts";
import type { DirectoryRow } from "./directory-picker.ts";
import type { DirectoryState } from "./directory-picker-page.ts";
import { ErrorLine } from "./error-line.tsx";
import { page } from "./page-messages.ts";
import { usePartyLabel, usePartyMark } from "./party-label.ts";
import styles from "./party-picker.module.css";

type DirectoryChoices = {
	readonly state: DirectoryState;
	readonly picked: string | undefined;
	readonly onPick: (member: DirectoryRow) => void;
};

/**
 * The persons and groups (`people`) or the sessions' agents (`agents`) offered in `workspace`, searched;
 * `parties: "persons"` keeps only the persons (a group's members: a group is never one); `onPick` gets the one chosen,
 * `picked` the one marked chosen; while `disabled` (a single choice's write on its way) no row takes a pick.
 */
export function PartyPicker({
	workspace,
	purpose,
	parties,
	label,
	picked,
	directory,
	disabled = false,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly purpose: "people" | "agents";
	readonly parties?: "persons";
	readonly label: string;
	readonly picked?: string;
	readonly directory?: DirectoryChoices;
	readonly disabled?: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	const [query, setQuery] = useState("");
	const partyLabel = usePartyLabel();
	const render = (row: PickerRow) => (
		<PartyChoice
			disabled={disabled}
			key={row.partyKey}
			name={partyLabel(row.party, row.name)}
			onPick={onPick}
			picked={row.partyKey === picked}
			row={row}
		/>
	);
	return (
		<Stack data-things-picker={purpose} gap="xSmall">
			<SearchField data={{ "data-things-picker-query": "" }} onChange={setQuery} placeholder={label} value={query} />
			{purpose === "agents" ? (
				<AgentRows query={query} render={render} workspace={workspace} />
			) : (
				<WholeRows
					parties={parties}
					query={query}
					render={render}
					workspace={workspace}
					directory={directory}
					disabled={disabled}
				/>
			)}
		</Stack>
	);
}

/** A paged list's window: whether more rows follow, and how to load them. */
type MoreRows = { readonly moreAfter: boolean; more(context: Context): Promise<null> };

/** One party as a choice: its mark and name, ✓ when picked. */
function PartyChoice({
	row,
	name,
	picked,
	disabled,
	onPick,
}: {
	readonly row: PickerRow;
	readonly name: string;
	readonly picked: boolean;
	readonly disabled: boolean;
	readonly onPick: (row: PickerRow) => void;
}) {
	return (
		<ChoiceRow
			data={{ "data-things-pick": row.partyKey }}
			disabled={disabled}
			end={picked ? <CheckIcon /> : undefined}
			Icon={usePartyMark(row.party, name)}
			name={name}
			onChoose={() => onPick(row)}
		/>
	);
}

/** The persons and groups (the persons only, `parties: "persons"`) offered: whole, by name. */
function WholeRows({
	workspace,
	parties,
	query,
	render,
	directory,
	disabled,
}: {
	readonly workspace: WorkspaceId;
	readonly parties: "persons" | undefined;
	readonly query: string;
	readonly render: (row: PickerRow) => ReactNode;
	readonly directory: DirectoryChoices | undefined;
	readonly disabled: boolean;
}) {
	const picker = usePicker(workspace, { purpose: "people" });
	const rows = picker.kind === "ready" ? picker.rows : undefined;
	// Filtered and sorted again only when the rows (a new array per change) or the query change.
	const matching = useMemo(
		() =>
			rows
				?.filter((row) => (parties === undefined || row.party.kind === "person") && matchesWords(row.name, query))
				.sort(compareNames),
		[rows, parties, query],
	);
	const local: WholeHold<PickerRow> = matching === undefined ? picker : { kind: "ready", rows: matching };
	if (directory === undefined) return <Rows hold={local} render={render} />;
	return <DirectoryRows local={local} query={query} directory={directory} render={render} disabled={disabled} />;
}

function DirectoryRows({
	local,
	query,
	directory,
	render,
	disabled,
}: {
	readonly local: WholeHold<PickerRow>;
	readonly query: string;
	readonly directory: DirectoryChoices;
	readonly render: (row: PickerRow) => ReactNode;
	readonly disabled: boolean;
}) {
	const { t } = useMessages(page);
	const { state } = directory;
	const members = state.kind === "ready" ? state.members : undefined;
	const localRows = local.kind === "ready" ? local.rows : undefined;
	const matching = useMemo(() => {
		if (members === undefined || query.trim() === "") return [];
		const people = new Set(localRows?.flatMap((row) => (row.party.kind === "person" ? [row.party.person] : [])));
		return members
			.filter(
				(row) =>
					(row.person === undefined || !people.has(row.person)) &&
					matchesWords(`${row.name} ${row.email ?? ""}`, query),
			)
			.sort(
				(a, b) =>
					a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
					(a.email ?? "").localeCompare(b.email ?? ""),
			);
	}, [members, query, localRows]);
	return (
		<div className={styles.results}>
			{local.kind === "failed" ? <ErrorLine failure={local.error} /> : null}
			{localRows !== undefined && localRows.length > 0 ? (
				<>
					<RowHeading>{t("addPeopleOnPi")}</RowHeading>
					<ChoiceList>{localRows.map(render)}</ChoiceList>
				</>
			) : null}
			{state.kind === "loading" ? <RowNote>{t("addPeopleDirectoryLoading")}</RowNote> : null}
			{state.kind === "failed" ? (
				<RowNote data={{ "data-directory-people-failed": "" }}>{t("addPeopleDirectoryUnavailable")}</RowNote>
			) : null}
			{state.kind === "ready" ? (
				<>
					{query.trim() === "" ? (
						<RowNote data={{ "data-directory-people-ready": "" }}>
							{t("addPeopleDirectorySearch", state.name)}
						</RowNote>
					) : null}
					{matching.length > 0 ? (
						<>
							<RowHeading>{state.name}</RowHeading>
							<ChoiceList>
								{matching.map((member) => (
									<DirectoryChoice
										key={member.subject}
										member={member}
										directory={directory}
										disabled={disabled}
									/>
								))}
							</ChoiceList>
						</>
					) : null}
					{query.trim() !== "" && localRows?.length === 0 && matching.length === 0 ? (
						<RowNote data={{ "data-things-picker-none": "" }}>{t("noneFoundHere")}</RowNote>
					) : null}
				</>
			) : null}
		</div>
	);
}

function DirectoryChoice({
	member,
	directory,
	disabled,
}: {
	readonly member: DirectoryRow;
	readonly directory: DirectoryChoices;
	readonly disabled: boolean;
}) {
	const Icon = useMemo(() => () => <PersonInitial name={member.name} />, [member.name]);
	return (
		<ChoiceRow
			data={{ "data-directory-person": member.subject }}
			Icon={Icon}
			name={
				<span className={styles.person}>
					<span>{member.name}</span>
					{member.email === undefined || member.name === member.email ? null : (
						<span className={styles.email}>{member.email}</span>
					)}
				</span>
			}
			end={directory.picked === member.subject ? <CheckIcon /> : undefined}
			disabled={disabled}
			onChoose={() => directory.onPick(member)}
		/>
	);
}

/** The sessions' agents offered for `query` (debounced), a page at a time, in the walk's order. */
function AgentRows({
	workspace,
	query,
	render,
}: {
	readonly workspace: WorkspaceId;
	readonly query: string;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const agents = useAgentsPicker(workspace, { query: useDebounced(query) });
	return <Rows hold={agents} more={agents.kind === "ready" ? agents : undefined} render={render} />;
}

/** `hold`'s rows as choices, More while a paged list's rows follow, a failed list's reason, or "Nothing matches.". */
function Rows({
	hold,
	more,
	render,
}: {
	readonly hold: WholeHold<PickerRow>;
	readonly more?: MoreRows;
	readonly render: (row: PickerRow) => ReactNode;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	if (hold.kind === "failed") return <ErrorLine failure={hold.error} />;
	if (hold.kind !== "ready") return null;
	if (hold.rows.length === 0) return <RowNote data={{ "data-things-picker-none": "" }}>{t("noneFoundHere")}</RowNote>;
	return (
		<>
			<ChoiceList>
				{hold.rows.map(render)}
				{more?.moreAfter === true ? (
					<ActionRow
						data={{ "data-things-more": "picker" }}
						disabled={action.pending}
						label={t("more")}
						onChoose={() => action.run((ctx) => more.more(ctx))}
						plain
					/>
				) : null}
			</ChoiceList>
			<ErrorLine text={action.error} />
		</>
	);
}
