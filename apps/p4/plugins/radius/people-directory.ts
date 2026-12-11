// The organization directory for Share, through the Pi's current Radius sign-in. Only the verified member fields
// reach things; credentials and Radius's wire format stay here.

import {
	arr,
	type Context,
	type Ctx,
	checkValue,
	type NativeWatchable,
	obj,
	oneOf,
	opt,
	type P4Principal,
	reportError,
	type Schema,
	type StoreSelf,
	sleep,
	str,
} from "@earendil-works/p4/v1";
import {
	type DirectoryGroup,
	type PeopleDirectoryValue,
	type RadiusAccessValue,
	SignInFlow,
} from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";
import { radiusError } from "./problems.ts";

/** The directory of the signed-in Radius organization. */
export function directoryOf(access: RadiusAccessValue, name: string): PeopleDirectoryValue {
	return {
		provider: "radius",
		directoryId: access.organization,
		name,
		members: (ctx) => listMembers(access, ctx),
		groups: (ctx) => listGroups(access, ctx),
	};
}

/** Radius decides when group memberships are refreshed, independently of the people picker. */
export function followGroups(
	self: StoreSelf<P4Principal>,
	directory: NativeWatchable<PeopleDirectoryValue | undefined>,
): void {
	const refresh = async (context: Ctx<P4Principal>) => {
		const now = directory.value;
		if (now === undefined) return;
		try {
			const flow = await context.get(SignInFlow, {});
			await flow.refreshGroups({ provider: now.provider, directoryId: now.directoryId }, context);
		} catch {
			if (!context.abortSignal?.aborted && directory.value === now)
				reportError("radius: group refresh", new Error("Could not refresh directory group memberships"), context);
		}
	};
	self.on(directory, (_call, ctx) => refresh(ctx));
	self.onLive(async (ctx) => {
		while (!ctx.abortSignal?.aborted) {
			await sleep(60_000, ctx);
			await refresh(ctx);
		}
	});
}

// Only the fields the picker needs; other fields in Radius's wire answers are ignored.
const MembersAnswer = open(
	obj({
		members: arr(open(obj({ user_id: str({ min: 1 }), email: str({ min: 1 }), display_name: opt(str()) }))),
	}),
);
const ContextAnswer = open(
	obj({
		actor: open(obj({ principal_id: str({ min: 1 }) })),
		organization: open(obj({ id: str() })),
	}),
);

/** The other members of the signed-in organization, using the Pi's existing Radius access. */
async function listMembers(access: RadiusAccessValue, context: Context) {
	const path = `/v1/organizations/${encodeURIComponent(access.organization)}/members`;
	const init = await requestOf(access, context);
	const [account, { members }] = await Promise.all([
		getRadius(new URL("/v1/context", access.gateway), init, ContextAnswer),
		getRadius(new URL(path, access.gateway), init, MembersAnswer),
	]);
	if (account.organization.id !== access.organization) throw unavailable();
	return members
		.filter((member) => member.user_id !== account.actor.principal_id)
		.map((member) => ({
			// The future Radius sign-in provider must use this same subject, not the member's mutable email.
			subject: member.user_id,
			name: (member.display_name?.trim() || member.email).slice(0, 200),
			email: member.email,
		}));
}

const GroupsAnswer = open(obj({ groups: arr(open(obj({ id: str({ min: 1 }), name: str({ min: 1, max: 200 }) }))) }));
const MembershipAnswer = open(
	obj({
		members: arr(
			open(
				obj({
					user_id: str({ min: 1 }),
					role: oneOf("owner", "admin", "member"),
					groups: arr(open(obj({ id: str({ min: 1 }) }))),
				}),
			),
		),
	}),
);

/** All groups including empty ones, and their current human members. The role groups are derived from organization roles. */
async function listGroups(access: RadiusAccessValue, context: Context): Promise<readonly DirectoryGroup[]> {
	const path = `/v1/organizations/${encodeURIComponent(access.organization)}`;
	const init = await requestOf(access, context);
	const { groups } = await getRadius(new URL(`${path}/groups`, access.gateway), init, GroupsAnswer);
	if (groups.length === 0) return [];
	const { members } = await getRadius(new URL(`${path}/members`, access.gateway), init, MembershipAnswer);
	const subjects = new Map(groups.map(({ id }) => [id, [] as string[]]));
	for (const member of members) {
		for (const { id } of member.groups) subjects.get(id)?.push(member.user_id);
		if (member.role === "owner") subjects.get("@owners")?.push(member.user_id);
		if (member.role === "admin") subjects.get("@admins")?.push(member.user_id);
	}
	return groups.map(({ id, name }) => ({ subject: id, name, memberSubjects: subjects.get(id)! }));
}

async function requestOf(access: RadiusAccessValue, context: Context): Promise<RequestInit> {
	const bearer = await access.token(context);
	const timeout = AbortSignal.timeout(30_000);
	const signal = context.abortSignal === undefined ? timeout : AbortSignal.any([timeout, context.abortSignal]);
	return {
		headers: { authorization: `Bearer ${bearer}`, accept: "application/json" },
		redirect: "error",
		signal,
	};
}

/** Radius may add fields to its answers without changing the fields the picker reads. */
function open<T>(schema: Schema<T>): Schema<T> {
	// The shape of known fields is unchanged.
	return { ...schema, additionalProperties: true } as Schema<T>;
}

/** Reads and validates Radius's JSON response without logging its contents. */
async function getRadius<T>(url: URL, init: RequestInit, schema: Schema<T>): Promise<T> {
	let value: unknown;
	try {
		const response = await fetch(url, init);
		if (!response.ok) throw unavailable();
		value = await response.json();
	} catch {
		throw unavailable();
	}
	if (checkValue(schema, value) !== undefined) throw unavailable();
	// Checked at the wire boundary above.
	return value as T;
}

function unavailable(): Error {
	return radiusError(messages.message("radiusFailed"), "organization directory unavailable");
}
