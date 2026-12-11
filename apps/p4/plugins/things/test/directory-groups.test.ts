// A restarted Pi retains external group identities and role assignments, but not unverified memberships.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Workspace } from "@earendil-works/p4/v1";
import { SignInFlow, Things } from "@earendil-works/p4/v1/server";
import { owner, testServer } from "@earendil-works/p4/v1/testing";
import { signInRadius } from "../../radius/test/oauth-stand-in.ts";
import { startRadius } from "../../radius/test/radius.ts";
import { ThingsStore } from "../contract.server.ts";
import { callerKeyOf, partyKey } from "../contract.ts";

it("does not restore a directory group's access from disk before verifying its membership again", async () => {
	const radius = await startRadius();
	const previous = process.env.P4_RADIUS_GATEWAY;
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
	const group = { id: "eng", name: "Engineering" };
	radius.groups.push(group);
	radius.members.push({ user_id: "leo", email: "leo@example.com", groups: [group] });
	let server = await testServer({}, context).catch(async (error) => {
		await radius.close();
		throw error;
	});
	try {
		const access = await signInRadius(server.host, context);
		const identity = { provider: "radius", directoryId: access.organization };
		const principal = await owner(server, context);
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const flow = await server.host.get(SignInFlow, {}, context);
		const known = await flow.complete(
			{ provider: "radius", subject: "leo", name: "Leo", makes: "person", label: "Test provider", kind: "browser" },
			context,
		);
		assert.equal(known.kind, "signed-in");
		const share = () =>
			server.host.root(
				async (ctx) => {
					const workspace = await ctx.get(Workspace, { workspace: pi });
					return workspace.addParty!(
						{ party: { kind: "directoryGroup", directory: identity, subject: group.id }, role: "viewer" },
						ctx,
					);
				},
				context,
				{ principal },
			);
		const imported = await share();
		assert.equal(imported.kind, "group");
		let store = await server.host.get(ThingsStore, {}, context);
		const args = { workspace: pi, thing: pi, callerKey: callerKeyOf({ kind: "person", person: known.person }) };
		assert.ok(await store.answerOf(args, context));
		// A stale, persisted membership is the only access Leo has. The provider cannot be reached on restart.
		radius.directoryDown = true;
		server = await server.restart(context);
		store = await server.host.get(ThingsStore, {}, context);
		assert.equal(await store.answerOf(args, context), null);
		assert.deepEqual((await store.groupMembersNamed.ofGroup.page({ group: imported.group }, 10, context)).items, []);
		assert.equal((await store.groups.one.page({ group: imported.group }, 1, context)).items[0]?.name, group.name);
		assert.equal(
			(await store.roles.ofParty.page({ partyKey: partyKey(imported) }, 10, context)).items[0]?.role,
			"viewer",
		);
		radius.directoryDown = false;
		assert.deepEqual(await share(), imported);
		assert.ok(await store.answerOf(args, context));
	} finally {
		await server.close(context);
		await radius.close();
		if (previous === undefined) delete process.env.P4_RADIUS_GATEWAY;
		else process.env.P4_RADIUS_GATEWAY = previous;
	}
});
