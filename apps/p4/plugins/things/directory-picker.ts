// The external directory used by Share's Add people sheet; only the Pi's owners may hold it.

import { arr, method, nul, obj, opt, PersonId, Server, type Static, str, union } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** A directory member with their Pi person if already known. */
const Row = obj({ subject: str(), name: str(), email: opt(str()), person: opt(PersonId) });

/** A directory member as shown in the picker. */
export type DirectoryRow = Static<typeof Row>;

const identityFields = { provider: str(), directoryId: str() };

/** The active directory's identity, independent of its display name. */
export const DirectoryIdentity = obj(identityFields);

export type DirectoryIdentity = Static<typeof DirectoryIdentity>;

/** Lists the active directory's members for the Pi's owners. */
export const DirectoryPicker = thingsPlugin.remote("directory-picker", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { info: union([obj({ ...identityFields, name: str() }), nul()]) },
	methods: {
		list: method(DirectoryIdentity, arr(Row)),
	},
});
