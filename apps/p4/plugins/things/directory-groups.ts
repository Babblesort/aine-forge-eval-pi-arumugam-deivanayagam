// A requested refresh of provider-managed groups. Providers own the timing; things owns membership writes.

import type { Ctx, NativeWatchable, P4Principal, StoreSelf } from "@earendil-works/p4/v1";
import { SignInFlow } from "@earendil-works/p4/v1/server";
import type { Caches } from "./caches.ts";
import type { PeopleDirectoryValue } from "./contract.server.ts";
import type { DirectoryIdentity } from "./directory-picker.ts";
import { currentDirectory, directoryUnavailable } from "./directory-picker-object.ts";
import type { PeopleWrites } from "./people.ts";
import { directoryGroupId, directoryGroupPrefix } from "./provider-group.ts";

/** Serializes refreshes so an older request cannot overwrite a newer directory snapshot. */
export function directoryRefresh(
	self: StoreSelf<P4Principal>,
	caches: Caches,
	people: PeopleWrites,
	directory: NativeWatchable<PeopleDirectoryValue | undefined>,
) {
	let line: Promise<unknown> = Promise.resolve();
	return (asked: DirectoryIdentity & { subject?: string }, context: Ctx<P4Principal>) => {
		const next = line.then(async () => {
			const now = currentDirectory(directory.value, asked);
			const prefix = directoryGroupPrefix(asked);
			const imported = [...caches.groups.rows()].filter(({ group }) => group.startsWith(prefix));
			if (imported.length === 0 && asked.subject === undefined) return null;
			try {
				if (now.groups === undefined) throw directoryUnavailable();
				const wanted = new Set(imported.map(({ group }) => group));
				if (asked.subject !== undefined) wanted.add(directoryGroupId(asked, asked.subject));
				const groups = (await now.groups(context)).filter(({ subject }) =>
					wanted.has(directoryGroupId(asked, subject)),
				);
				const flow = await context.get(SignInFlow, {});
				const subjects = [...new Set(groups.flatMap((group) => group.memberSubjects))];
				const mapped = new Map(
					(await flow.find({ provider: now.provider, subjects }, context)).map(({ subject, person }) => [
						subject,
						person,
					]),
				);
				return await self.tx(async (tx) => {
					tx.check(() => {
						if (directory.value !== now) throw directoryUnavailable();
					});
					return people.setDirectoryGroups(
						tx,
						asked,
						imported.filter(({ group }) => caches.groups.get({ group }) !== undefined).map(({ group }) => group),
						groups.map(({ subject, name, memberSubjects }) => ({
							subject,
							name,
							members: memberSubjects.flatMap((subject) => {
								const person = mapped.get(subject);
								return person === undefined ? [] : [person];
							}),
						})),
						asked.subject,
					);
				}, context);
			} catch (error) {
				if (!context.abortSignal?.aborted && directory.value === now) {
					await self.tx((tx) => {
						tx.check(() => {
							if (directory.value !== now) throw directoryUnavailable();
						});
						return people.clearDirectoryGroups(tx, caches.groups.rows());
					}, context);
				}
				throw error;
			}
		});
		line = next.catch(() => {});
		return next;
	};
}
