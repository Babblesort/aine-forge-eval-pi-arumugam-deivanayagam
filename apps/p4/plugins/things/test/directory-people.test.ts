// A Pi without Radius: local sharing still works, and another plugin can supply its organization directory.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, Workspace } from "@earendil-works/p4/v1";
import { SignInFlow } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { pageWorld } from "./page-world.ts";
import { holder, person, press, reads, rows } from "./share-page.ts";

describe("Share without the Radius plugin", { skip: BROWSER_SKIP }, () => {
	it("adds a local person with no directory provider", async () => {
		const w = await pageWorld({ as: "owner", leaveOut: ["radius"] });
		try {
			const kim = await w.person("Kim", w.pi);
			await w.probe("share");
			await holder(w);
			await press(w, "[data-things-add-people]");
			await w.shows(`[data-things-pick="${partyKey(person(kim))}"]`);
			assert.ok(await w.gone("[data-directory-people-ready]"));
			assert.ok(await w.gone("[data-directory-people-failed]"));
			await press(w, `[data-things-pick="${partyKey(person(kim))}"]`);
			await press(w, "[data-things-add-go]");
			await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
			await reads(w, partyKey(person(kim)), "Viewer");
			assert.equal(await rows(w, person(kim)), "pi editor, team viewer");
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("searches and shares with an identity from a different directory provider", async () => {
		const w = await pageWorld({
			as: "owner",
			leaveOut: ["radius"],
			plugins: ["test/plugins/things-probe", "test/plugins/people-directory"],
		});
		try {
			await w.probe("share");
			await holder(w);
			await press(w, "[data-things-add-people]");
			await w.shows("[data-directory-people-ready]");
			assert.match(await w.page.browser.text("[data-directory-people-ready]"), /Example Company/);
			await w.page.browser.type("[data-things-picker-query]", "avery");
			const avery = '[data-directory-person="member-1"]';
			await w.shows(avery);
			assert.equal(await w.page.browser.text(avery), "Avery");
			await press(w, avery);
			await press(w, "[data-things-add-go]");
			await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
			const flow = await w.page.server.host.get(SignInFlow, {}, context);
			const [mapped] = await flow.find({ provider: "company", subjects: ["member-1"] }, context);
			assert.ok(mapped);
			await reads(w, partyKey(person(mapped.person)), "Viewer");
			assert.equal(await rows(w, person(mapped.person)), "team viewer");
			// Removing a Pi person leaves their external identity available to add again.
			await w.store((store, ctx) => store.removePerson({ person: mapped.person }, ctx));
			await press(w, "[data-things-add-people]");
			await w.shows("[data-directory-people-ready]");
			await w.page.browser.type("[data-things-picker-query]", "avery");
			await press(w, avery);
			await press(w, "[data-things-add-go]");
			await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
			const [replacement] = await flow.find({ provider: "company", subjects: ["member-1"] }, context);
			assert.ok(replacement);
			assert.notEqual(replacement.person, mapped.person);
			await reads(w, partyKey(person(replacement.person)), "Viewer");

			// A non-owner Admin has Share but cannot add identities from the owner's directory.
			const admin = await w.person("Admin");
			await w.role(person(admin), "admin");
			await w.page.server.host.root(
				async (ctx) => {
					const ref = await ctx.get(Workspace, { workspace: w.team });
					assert.ok(ref.addParty);
					await assert.rejects(
						ref.addParty(
							{
								party: {
									kind: "directoryPerson",
									directory: { provider: "company", directoryId: "staff" },
									subject: "member-2",
								},
								role: "viewer",
							},
							ctx,
						),
						(error) => isChordError(error) && error.code === "forbidden",
					);
				},
				context,
				{ principal: { kind: "person", person: admin, name: "Admin" } },
			);
			assert.deepEqual(await flow.find({ provider: "company", subjects: ["member-2"] }, context), []);

			// Add from a session's thing, without assigning a role to the session itself.
			const session = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
			const board = await w.thing("Board", { workspace: session });
			await w.probe("share-thing", { w: session, t: board });
			await holder(w);
			await press(w, "[data-things-add-people]");
			await w.shows("[data-directory-people-ready]");
			await w.page.browser.type("[data-things-picker-query]", "blake");
			await press(w, '[data-directory-person="member-2"]');
			await press(w, "[data-things-add-go]");
			await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
			const [blake] = await flow.find({ provider: "company", subjects: ["member-2"] }, context);
			assert.ok(blake);
			await reads(w, partyKey(person(blake.person)), "Viewer");
			assert.equal(await rows(w, person(blake.person), { [board]: "board" }), "board viewer");
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
