// The organization directory for Share, through the Pi's current Radius sign-in. Only the verified member fields
// reach things; credentials and Radius's wire format stay here.

import { arr, type Context, checkValue, obj, opt, type Schema, str } from "@earendil-works/p4/v1";
import type { PeopleDirectoryValue, RadiusAccessValue } from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";
import { radiusError } from "./problems.ts";

/** The directory of the signed-in Radius organization. */
export function directoryOf(access: RadiusAccessValue, name: string): PeopleDirectoryValue {
	return {
		provider: "radius",
		directoryId: access.organization,
		name,
		list: (ctx) => listDirectory(access, ctx),
	};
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
async function listDirectory(access: RadiusAccessValue, context: Context) {
	const path = `/v1/organizations/${encodeURIComponent(access.organization)}/members`;
	const bearer = await access.token(context);
	const timeout = AbortSignal.timeout(30_000);
	const signal = context.abortSignal === undefined ? timeout : AbortSignal.any([timeout, context.abortSignal]);
	const init: RequestInit = {
		headers: { authorization: `Bearer ${bearer}`, accept: "application/json" },
		redirect: "error",
		signal,
	};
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
