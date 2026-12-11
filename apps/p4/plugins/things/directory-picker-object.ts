// The owner's external directory for Share: names and existing Pi identities, with no writes.

import { type FacetHost, invalid, type P4Principal } from "@earendil-works/p4/v1";
import { SignInFlow } from "@earendil-works/p4/v1/server";
import { PeopleDirectory, type PeopleDirectoryValue } from "./contract.server.ts";
import { type DirectoryIdentity, DirectoryPicker } from "./directory-picker.ts";
import { messages } from "./messages.ts";
import { admitOwner } from "./owner-access.ts";
import { directoryGroupId } from "./provider-group.ts";

/** Serves the active directory only to the Pi's owners. */
export function serveDirectoryPicker(host: FacetHost<P4Principal>): void {
	host.serve(
		DirectoryPicker,
		(_params, _principal, _admitted, self) => {
			const directory = self.registry(PeopleDirectory);
			const info = self.derive([directory], ([now]) =>
				now === undefined ? null : { provider: now.provider, directoryId: now.directoryId, name: now.name },
			);
			const flow = self.get(SignInFlow, {});
			return {
				info,
				groups: async (asked, ctx) => {
					const now = currentDirectory(directory.value, asked);
					if (now.groups === undefined) return [];
					const groups = await now.groups(ctx);
					if (directory.value !== now) throw directoryUnavailable();
					return groups.map(({ subject, name }) => ({ subject, name, group: directoryGroupId(asked, subject) }));
				},
				members: async (asked, ctx) => {
					const now = currentDirectory(directory.value, asked);
					const members = await now.members(ctx);
					const mapped = await flow.find(
						{ provider: now.provider, subjects: members.map(({ subject }) => subject) },
						ctx,
					);
					if (directory.value !== now) throw directoryUnavailable();
					const persons = new Map(mapped.map(({ subject, person }) => [subject, person]));
					return members.map((member) => {
						const person = persons.get(member.subject);
						return person === undefined ? member : { ...member, person };
					});
				},
			};
		},
		{ admit: admitOwner },
	);
}

/** Reject a request for a directory that is no longer active. */
export function currentDirectory(
	now: PeopleDirectoryValue | undefined,
	asked: DirectoryIdentity,
): PeopleDirectoryValue {
	if (now === undefined || now.provider !== asked.provider || now.directoryId !== asked.directoryId)
		throw directoryUnavailable();
	return now;
}

/** The active directory was removed or changed while being used. */
export function directoryUnavailable(): Error {
	return invalid("args", "things: people directory unavailable", {
		message: messages.message("directoryUnavailable"),
	});
}
