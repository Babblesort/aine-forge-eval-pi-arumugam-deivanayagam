// A group as people see it (target §10): `Group`, one object per group and caller, with its info (`name`, who manages
// it), its members whole (one row per source that put a person in), and the two calls of its manager,
// `addMember` and `removeMember`, given by its one tick `change`. Who sees a group and who passes the manager check is
// `group-object.ts`'s. Data only: every host imports it, and `/v1` promises `Group`.

import { GroupId, listOf, method, obj, PersonId, Server, type Static, str } from "@earendil-works/p4/v1";
import { ManagedBy, Source } from "./contract.ts";
import { MemberSelection } from "./directory-picker.ts";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/** A group's name and manager; a directory-managed group's name follows its provider. */
export const GroupInfo = obj({ group: GroupId, name: str(), managedBy: ManagedBy });

/**
 * A member of a group, in the one row shape: the person's id, their name now, and the source that put them in (a second
 * source: a second row).
 */
export const GroupMember = obj({ person: PersonId, name: str(), source: Source });

/** A member of a group (see `GroupMember`). */
export type GroupMember = Static<typeof GroupMember>;

/** A group: its info and members for whoever may see it; members changed by whoever passes its manager check. */
export const Group = thingsPlugin.remote("group", {
	version: 2,
	params: { group: GroupId },
	hostAddress: () => Server(),
	// Admission reads the group's row; the object follows its live name.
	admission: obj({ info: GroupInfo }),
	state: {
		info: GroupInfo,
		/** The members, whole (at most an organization), by person then source; followed only while watched. */
		members: listOf(GroupMember),
	},
	methods: {
		/** Adds a selected member, verifying a directory identity when needed (owners only for directory members). */
		addMember: method(MemberSelection),
		/** Takes `person` out of the group: every row of theirs but a provider's and a share's (theirs to rewrite). */
		removeMember: method(obj({ person: PersonId })),
	},
	ticks: {
		change: { label: messages.message("tickChange"), gives: ["addMember", "removeMember"] },
	},
});
