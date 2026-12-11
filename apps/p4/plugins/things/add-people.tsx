// Share's Add people (target §14, §18), in a sheet on the make step's frame and the settings rows: Who (People and
// groups, or Agents: the picker's `people` or the sessions' agents, `useAgentsPicker`), the one to add picked from the
// searched rows (✓ on it), Their role (a pick of the rungs, Viewer first, the least), then one Add in the foot (held
// with "Pick someone first." until one is picked): `setRole` for a local party or `addMember` for a directory member.
// A session's agents given a role
// outside their session make that session Private in the same commit (target §11, "A setup agent"): the sheet says so
// before Add, as Private's switch names who stops coming in, unless the session is Private already; while that is
// unknown it says so and Add waits. A refusal (a party no longer offered, a group outside its subtree) is shown in
// words and the sheet stays.

import { Button, Text } from "@earendil-works/elanor-react";
import type { PickerRow, Rung, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import {
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	useAction,
	useMessages,
	useNarrowViewport,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { sessionWorkspace } from "./contract.ts";
import { useDialog } from "./dialog.ts";
import type { DirectoryIdentity, DirectoryRow } from "./directory-picker.ts";
import { useDirectoryPicker } from "./directory-picker-page.ts";
import { ErrorLine } from "./error-line.tsx";
import makeStyles from "./make-step.module.css";
import { page, RUNG_WORD } from "./page-messages.ts";
import { usePartyLabel } from "./party-label.ts";
import { PartyPicker } from "./party-picker.tsx";
import { RUNGS } from "./rungs.ts";
import type { ShareTicks } from "./share-ticks.ts";

/** Add people to `workspace` (or to `thing` there, living at `home`), for Share holder `share`. */
export function AddPeople({
	workspace,
	thing,
	home,
	share,
	onClose,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId | undefined;
	/** Where the row sits: `workspace`, or the thing's home (where the World judges a session's agents' row). */
	readonly home: WorkspaceId;
	readonly share: ShareTicks;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(page);
	const label = usePartyLabel();
	const narrow = useNarrowViewport();
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	const [among, setAmong] = useState<"people" | "agents">("people");
	const [selection, setPicked] = useState<Picked | undefined>(undefined);
	const [role, setRole] = useState<Rung>("viewer");
	const directory = useDirectoryPicker(open && among === "people");
	const picked =
		selection?.kind === "directory" &&
		(directory?.kind !== "ready" ||
			directory.identity.provider !== selection.identity.provider ||
			directory.identity.directoryId !== selection.identity.directoryId)
			? undefined
			: selection;
	const local = picked?.kind === "local" ? picked.row : undefined;
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={t("addPeople")}>
			<div className={makeStyles.step} data-things-add-people-sheet="">
				<RowList>
					<PickRow
						data={{ "data-things-add-among": among }}
						label={t("addPeopleAmong")}
						onPick={(value) => {
							setAmong(value);
							setPicked(undefined);
						}}
						options={[
							{ value: "people", label: t("addPeoplePeople") },
							{ value: "agents", label: t("addPeopleAgents") },
						]}
						value={among}
					/>
				</RowList>
				<PartyPicker
					disabled={action.pending}
					key={among}
					label={among === "agents" ? t("addAgentsFind") : t("addPeopleFind")}
					onPick={(row) => setPicked({ kind: "local", row })}
					picked={local?.partyKey}
					purpose={among}
					directory={
						directory === undefined
							? undefined
							: {
									state: directory,
									picked: picked?.kind === "directory" ? picked.member.subject : undefined,
									onPick: (member) => {
										if (directory.kind === "ready")
											setPicked({ kind: "directory", member, identity: directory.identity });
									},
								}
					}
					workspace={workspace}
				/>
				<RowList>
					<PickRow
						data={{ "data-things-add-role": role }}
						label={t("addPeopleRole")}
						onPick={setRole}
						options={RUNGS.map((rung) => ({ value: rung, label: t(RUNG_WORD[rung]) }))}
						value={role}
					/>
				</RowList>
				{picked?.kind === "directory" ? <RowNote>{t("addPeopleDirectoryRecipient")}</RowNote> : null}
				<SessionPrivacy session={local === undefined ? undefined : outsideSession(local, home)}>
					{(privacy) => (
						<>
							{privacy === "stays" || local === undefined ? null : (
								<RowNote data={{ "data-things-add-agent-private": "" }}>
									{t("addAgentPrivate", label(local.party, local.name))}
								</RowNote>
							)}
							<div className={makeStyles.foot} data-narrow={narrow ? "" : undefined}>
								<ErrorLine text={action.error} />
								{picked === undefined ? (
									<Text className={makeStyles.missing} data-things-make-missing="">
										{t("addPeopleMissing")}
									</Text>
								) : null}
								<Button
									data-things-add-go=""
									disabled={picked === undefined || action.pending || privacy === "unknown"}
									onClick={() =>
										picked === undefined
											? undefined
											: action.run(async (ctx) => {
													if (picked.kind === "local") {
														await share.setRole(
															{
																party: picked.row.party,
																role,
																...(thing === undefined ? {} : { thing }),
															},
															ctx,
														);
													} else {
														await share.addMember(
															{
																directory: picked.identity,
																subject: picked.member.subject,
																role,
																...(thing === undefined ? {} : { thing }),
															},
															ctx,
														);
													}
													sheet.close();
												})
									}
								>
									{t("addPeopleGo")}
								</Button>
							</div>
						</>
					)}
				</SessionPrivacy>
			</div>
		</SheetFrame>
	);
}

type Picked =
	| { readonly kind: "local"; readonly row: PickerRow }
	| { readonly kind: "directory"; readonly member: DirectoryRow; readonly identity: DirectoryIdentity };

/**
 * What the row does to a session's Private: `goes` (the session goes Private with it), `stays` (no session's agents
 * given a row outside it, or the session Private already), `unknown` (its info still loading: the sheet warns and Add
 * waits).
 */
type Privacy = "goes" | "stays" | "unknown";

/** The session whose agents `picked` names when the row sits outside it (`home`: where it sits), else none. */
function outsideSession(picked: PickerRow, home: WorkspaceId): WorkspaceId | undefined {
	if (picked.party.kind !== "agent") return undefined;
	const session = sessionWorkspace(picked.party.session);
	return session === home ? undefined : session;
}

/** `children` drawn with what the row does to `session`'s Private (see `Privacy`); no session: it stays. */
function SessionPrivacy({
	session,
	children,
}: {
	readonly session: WorkspaceId | undefined;
	readonly children: (privacy: Privacy) => ReactNode;
}) {
	return session === undefined ? children("stays") : <HeldPrivacy session={session}>{children}</HeldPrivacy>;
}

/**
 * `children` drawn with `session`'s Private as its workspace's live info says: `unknown` while it loads; `goes` where
 * the info doesn't tell (the reader inert there, or refused it), as the write may make it Private.
 */
function HeldPrivacy({
	session,
	children,
}: {
	readonly session: WorkspaceId;
	readonly children: (privacy: Privacy) => ReactNode;
}) {
	const held = useWorkspace(session);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (held.kind === "loading" || (held.kind === "ready" && info === undefined)) return children("unknown");
	if (info?.present === true && info.private) return children("stays");
	return children("goes");
}
