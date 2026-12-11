// Provider groups use Pi's ordinary roles and memberships, independently of the sharing UI.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Group, type PersonId, until } from "@earendil-works/p4/v1";
import { RadiusAccess, ServerCommands, SignInFlow } from "@earendil-works/p4/v1/server";
import { eventually, within } from "../../../test/until.ts";
import { radiusWorld } from "../../radius/test/radius-world.ts";
import { ThingsStore } from "../contract.server.ts";
import { callerKeyOf, partyKey } from "../contract.ts";
import { DirectoryPicker } from "../directory-picker.ts";

it("shares with provider groups and adds directory people to local groups; follows provider membership changes", async () => {
	const w = await radiusWorld();
	try {
		const { radius, pi, t } = w;
		const engineering = { id: "eng", name: "Engineering" };
		const support = { id: "support", name: "Support" };
		const leoEntry = { user_id: "leo", email: "leo@example.com", groups: [engineering] };
		radius.groups.push(engineering, support);
		radius.members.push(
			leoEntry,
			{ user_id: "avery", email: "avery@example.com", groups: [engineering] },
			{
				user_id: "newbie",
				email: "newbie@example.com",
				groups: [engineering],
			},
		);
		const access = await w.signIn();
		const directory = { provider: "radius", directoryId: access.organization };
		const store = await t.host.get(ThingsStore, {}, context);
		const flow = await t.host.get(SignInFlow, {}, context);
		const signIn = (subject: string) =>
			flow.complete(
				{ provider: "radius", subject, name: subject, makes: "person", label: "Test provider", kind: "browser" },
				context,
			);
		const leo = await signIn("leo");
		assert.equal(leo.kind, "signed-in");
		const canSee = async (person: PersonId) =>
			(await store.answerOf(
				{ workspace: pi, thing: pi, callerKey: callerKeyOf({ kind: "person", person }) },
				context,
			)) !== null;
		assert.equal(await canSee(leo.person), false);
		const offered = await t.host.root(
			async (ctx) => (await ctx.get(DirectoryPicker, {})).groups(directory, ctx),
			context,
			{ principal: w.owner },
		);
		assert.deepEqual(
			offered.map(({ subject, name }) => ({ subject, name })).sort((a, b) => a.subject.localeCompare(b.subject)),
			[engineering, support].map(({ id, name }) => ({ subject: id, name })),
		);
		assert.deepEqual(
			(await store.groups.ofIds.page({ groups: offered.map(({ group }) => group) }, 10, context)).items,
			[],
			"discovery creates no groups",
		);
		const share = (subject: string, identity = directory) =>
			w.ownerAtPi((ref, ctx) =>
				ref.addParty!({ party: { kind: "directoryGroup", directory: identity, subject }, role: "viewer" }, ctx),
			);
		const imported = await share(engineering.id);
		const empty = await share(support.id);
		assert.equal(imported.kind, "group");
		assert.equal(empty.kind, "group");
		const group = imported.group;
		assert.equal(group, offered.find(({ subject }) => subject === engineering.id)?.group);
		assert.equal(await canSee(leo.person), true);
		assert.deepEqual(await flow.find({ provider: "radius", subjects: ["avery", "newbie"] }, context), []);
		const roleOf = async () =>
			(await store.roles.ofParty.page({ partyKey: partyKey(imported) }, 10, context)).items[0]?.role;
		assert.equal(await roleOf(), "viewer");
		assert.equal(
			(await store.roles.ofParty.page({ partyKey: partyKey(empty) }, 10, context)).items[0]?.role,
			"viewer",
		);
		const members = async () =>
			(await store.groupMembersNamed.ofGroup.page({ group }, 10, context)).items.map(({ person }) => person);
		await t.host.root(async (ctx) => assert.equal((await ctx.get(Group, { group })).addMember, undefined), context, {
			principal: w.owner,
		});
		// A directory identity can also become a member of an ordinary Pi-managed group.
		const crew = await w.ownerAtPi((ref, ctx) => ref.makeGroup!({ name: "My crew" }, ctx));
		await t.host.root(
			async (ctx) =>
				(await ctx.get(Group, { group: crew })).addMember!(
					{ kind: "directoryPerson", directory, subject: "avery" },
					ctx,
				),
			context,
			{ principal: w.owner },
		);
		const [avery] = await flow.find({ provider: "radius", subjects: ["avery"] }, context);
		assert.ok(avery);
		assert.equal(
			(await store.groupMembersNamed.ofGroup.page({ group: crew }, 10, context)).items[0]?.person,
			avery.person,
		);
		assert.equal(
			(await store.roles.ofParty.page({ partyKey: partyKey({ kind: "person", person: avery.person }) }, 10, context))
				.items.length,
			0,
		);
		// Named groups from an older provider do not overwrite a directory group's membership.
		await store.setProviderGroups(
			{ provider: "radius", person: leo.person, groups: { kind: "named", names: [] } },
			context,
		);
		assert.equal(await canSee(leo.person), true);
		// A verified sign-in joins the same group without waiting for the next provider refresh.
		const newbie = await flow.complete(
			{
				provider: "radius",
				subject: "newbie",
				name: "Newbie",
				makes: "person",
				label: "Test provider",
				kind: "browser",
				groups: {
					kind: "directory",
					directoryId: directory.directoryId,
					groups: [{ subject: engineering.id, name: engineering.name }],
				},
			},
			context,
		);
		assert.equal(newbie.kind, "signed-in");
		assert.equal(await canSee(newbie.person), true);
		// Without another sign-in or Share call, Radius refreshes provider membership and the group's name.
		leoEntry.groups = [];
		engineering.name = "Platform";
		await eventually(
			() => canSee(leo.person),
			(allowed) => !allowed,
		);
		assert.deepEqual(new Set(await members()), new Set([avery.person, newbie.person]));
		assert.equal((await store.groups.one.page({ group }, 1, context)).items[0]?.name, "Platform");
		assert.equal(await roleOf(), "viewer");
		const commands = (await t.host.registry(ServerCommands, context)).value;
		await commands.get("radius-logout")!.run(context);
		await until(
			await t.host.registry(RadiusAccess, context),
			(value) => value === undefined,
			within("signed out", context),
		);
		await eventually(members, (rows) => rows.length === 0);
		assert.equal(await roleOf(), "viewer");
		await w.signIn();
		await eventually(members, (rows) => rows.includes(avery.person));
		radius.directoryDown = true;
		await assert.rejects(flow.refreshGroups(directory, context));
		assert.deepEqual(await members(), []);
		assert.equal(await roleOf(), "viewer");
		radius.directoryDown = false;
		await commands.get("radius-logout")!.run(context);
		radius.oauth.organization = "org-2";
		await w.signIn();
		const otherDirectory = { ...directory, directoryId: "org-2" };
		const other = await share("eng", otherDirectory);
		assert.equal(other.kind, "group");
		assert.notEqual(other.group, group);
		assert.deepEqual(await members(), []);
		radius.groups.splice(0, 1);
		await flow.refreshGroups(otherDirectory, context);
		assert.deepEqual((await store.groupMembersNamed.ofGroup.page({ group: other.group }, 10, context)).items, []);
		assert.equal(await roleOf(), "viewer");
		assert.deepEqual(t.errors, []);
	} finally {
		await w.close();
	}
});
