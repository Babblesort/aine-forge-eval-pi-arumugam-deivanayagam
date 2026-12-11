// The external directory used by Share's Add people sheet; only the Pi's owners may hold it.

import {
	arr,
	GroupId,
	lit,
	method,
	nul,
	obj,
	opt,
	PersonId,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { Party } from "./contract.ts";
import { thingsPlugin } from "./plugin.ts";

/** A directory member with their Pi person if already known. */
const Row = obj({ subject: str(), name: str(), email: opt(str()), person: opt(PersonId) });

/** A directory member as shown in the picker. */
export type DirectoryRow = Static<typeof Row>;

/** The group id is deterministic, even before the group is made in Pi. */
const GroupRow = obj({ subject: str(), name: str(), group: GroupId });
export type DirectoryGroupRow = Static<typeof GroupRow>;

const identityFields = { provider: str(), directoryId: str() };

/** The active directory's identity, independent of its display name. */
export const DirectoryIdentity = obj(identityFields);

export type DirectoryIdentity = Static<typeof DirectoryIdentity>;

/** A directory recipient is identified by its directory and stable subject, not a Pi id. */
export const DirectoryPerson = obj({ kind: lit("directoryPerson"), directory: DirectoryIdentity, subject: str() });
export const DirectoryGroupParty = obj({ kind: lit("directoryGroup"), directory: DirectoryIdentity, subject: str() });

/** Either a person known to Pi or one selected in its external directory. */
export const MemberSelection = union([obj({ kind: lit("person"), person: PersonId }), DirectoryPerson]);

/** A selected recipient, whether already in Pi or selected from the directory. */
export const PartySelection = union([Party, DirectoryPerson, DirectoryGroupParty]);
export type PartySelection = Static<typeof PartySelection>;

/** Lists the active directory's members for the Pi's owners. */
export const DirectoryPicker = thingsPlugin.remote("directory-picker", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { info: union([obj({ ...identityFields, name: str() }), nul()]) },
	methods: {
		members: method(DirectoryIdentity, arr(Row)),
		groups: method(DirectoryIdentity, arr(GroupRow)),
	},
});
