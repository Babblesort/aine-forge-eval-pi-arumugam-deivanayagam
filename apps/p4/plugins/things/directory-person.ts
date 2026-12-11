// Resolves a selected directory person for Share or a Pi-managed group's membership.
import {
	type CallerKey,
	type Ctx,
	forbidden,
	invalid,
	type NativeWatchable,
	type P4Principal,
} from "@earendil-works/p4/v1";
import { SignInFlow } from "@earendil-works/p4/v1/server";
import { OwnerAccess, type PeopleDirectoryValue, ThingsStore } from "./contract.server.ts";
import type { DirectoryIdentity } from "./directory-picker.ts";
import { currentDirectory, directoryUnavailable } from "./directory-picker-object.ts";
import { messages } from "./messages.ts";

/** Directory operations require live ownership as well as the caller's ordinary permission to make the write. */
export async function directoryUse(
	directory: NativeWatchable<PeopleDirectoryValue | undefined>,
	asked: DirectoryIdentity,
	callerKey: CallerKey,
	context: Ctx<P4Principal>,
) {
	const { owner } = await context.get(OwnerAccess, { callerKey });
	const requireOwner = () => {
		if (!owner.value) throw forbidden("things: the owner's only", { message: messages.message("ownersOnly") });
	};
	requireOwner();
	const now = currentDirectory(directory.value, asked);
	return {
		now,
		check: () => {
			requireOwner();
			if (directory.value !== now) throw directoryUnavailable();
		},
	};
}

/** Finds or creates the Pi person, after verifying that the directory still offers the subject. */
export async function resolveDirectoryPerson(
	now: PeopleDirectoryValue,
	subject: string,
	check: () => void,
	context: Ctx<P4Principal>,
) {
	const member = (await now.members(context)).find((row) => row.subject === subject);
	check();
	if (member === undefined)
		throw invalid("args", "things: directory member no longer offered", {
			message: messages.message("directoryMemberGone"),
		});
	const store = await context.get(ThingsStore, {});
	const flow = await context.get(SignInFlow, {});
	const [found] = await flow.find({ provider: now.provider, subjects: [subject] }, context);
	let person = found?.person;
	if (person === undefined || (await store.persons.one.page({ person }, 1, context)).items.length === 0) {
		check();
		// Concurrent first adds or a first sign-in can race: the last mapping wins.
		person = await store.createPerson(
			{ name: member.name, madeBy: { kind: "provider", name: now.provider } },
			context,
		);
		await flow.identify({ provider: now.provider, subject, person }, context);
	}
	return person;
}
