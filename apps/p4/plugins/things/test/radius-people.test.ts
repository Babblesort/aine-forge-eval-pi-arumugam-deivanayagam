// Share's directory picker, through a real Pi signed in to a loopback Radius stand-in. The Add button writes the
// role and resolves a provider identity without signing the recipient in.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError } from "@earendil-works/p4/v1";
import { RadiusAccess, ServerCommands, SignInFlow, SignIns } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { ORGANIZATION_NAME, signInRadius } from "../../radius/test/oauth-stand-in.ts";
import { startRadius } from "../../radius/test/radius.ts";
import { partyKey } from "../contract.ts";
import { DirectoryPicker } from "../directory-picker.ts";
import { pageWorld } from "./page-world.ts";
import { fits, holder, person, pick, press, reads, rows } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Radius people (${form})`, { skip: BROWSER_SKIP }, () => {
		it("searches the directory as typed, adds a member once, and keeps local sharing available", async () => {
			const radius = await startRadius();
			const previous = process.env.P4_RADIUS_GATEWAY;
			process.env.P4_RADIUS_GATEWAY = radius.gateway;
			radius.members.push(
				{ user_id: "principal-1", email: "ann@example.com" },
				{ user_id: "leo", email: "leo@example.com", display_name: "Leo Nguyen" },
				{ user_id: "leona", email: "leona@example.com" },
			);
			const w = await pageWorld({ as: "owner", viewport }).catch(async (error) => {
				await radius.close();
				throw error;
			});
			try {
				const local = await w.person("Kim");
				await w.store((store, ctx) => store.renamePerson({ person: w.page.as.person, name: "Owner" }, ctx));
				const flow = await w.page.server.host.get(SignInFlow, {}, context);
				const subject = "leo";
				await w.probe("share");
				await holder(w);
				const open = async () => {
					await press(w, "[data-things-add-people]");
					await w.page.browser.settled("[data-things-add-people-sheet]");
				};
				const search = "[data-things-picker-query]";
				const leo = `[data-directory-person="${subject}"]`;
				await open();
				await w.shows(`[data-things-pick="${partyKey(person(local))}"]`);
				assert.equal(radius.directoryReads(), 0);
				await signInRadius(w.page.server.host, context);
				await assert.rejects(
					w.page.server.host.root((ctx) => ctx.get(DirectoryPicker, {}, { readyTimeout: 500 }), context, {
						principal: { kind: "person", person: local, name: "Kim" },
					}),
					(error) => isChordError(error) && error.code === "forbidden",
				);
				await w.shows("[data-directory-people-ready]");
				assert.equal(
					await w.page.browser.text("[data-directory-people-ready]"),
					`Type to find people in ${ORGANIZATION_NAME}.`,
				);
				await w.page.browser.type(search, "le");
				await w.page.browser.wait('document.querySelectorAll("[data-directory-person]").length === 2');
				await w.page.browser.screenshot(join(SHOTS, `radius-people-results-${form}.png`));
				await w.page.browser.type(search, "o ng");
				await w.page.browser.wait('document.querySelectorAll("[data-directory-person]").length === 1');
				assert.match(await w.page.browser.text(leo), /Leo Nguyen.*leo@example.com/s);
				assert.equal(radius.directoryReads(), 1);
				await press(w, leo);
				await w.shows("[data-things-add-go]:not([disabled])");
				assert.deepEqual(await flow.find({ provider: "radius", subjects: [subject] }, context), []);
				assert.ok(await fits(w));
				await w.page.browser.screenshot(join(SHOTS, `radius-people-${form}.png`));
				await press(w, "[data-things-add-go]");
				await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
				const [mapped] = await flow.find({ provider: "radius", subjects: [subject] }, context);
				assert.ok(mapped);
				await reads(w, partyKey(person(mapped.person)), "Viewer");
				assert.equal(await rows(w, person(mapped.person)), "team viewer");
				const signIns = await w.page.server.host.get(SignIns, {}, context);
				assert.equal(
					(await signIns.rows.ofPersonByLastUse.page({ person: mapped.person }, 10, context)).items.length,
					0,
				);
				assert.equal(radius.directoryReads(), 2);
				await w.page.browser.screenshot(join(SHOTS, `radius-people-shared-${form}.png`));
				// A search by email finds the same person even after their local name exists.
				await open();
				await w.shows("[data-directory-people-ready]");
				await w.page.browser.type(search, "leo@example.com");
				await w.shows(leo);
				await press(w, leo);
				await pick(w, "[data-things-add-role]", "editor");
				await press(w, "[data-things-add-go]");
				await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
				await reads(w, partyKey(person(mapped.person)), "Editor");
				assert.deepEqual(await flow.find({ provider: "radius", subjects: [subject] }, context), [mapped]);
				assert.equal(await rows(w, person(mapped.person)), "team editor");
				// Radius can remove a member between searching and confirming Add.
				await open();
				await w.shows("[data-directory-people-ready]");
				await w.page.browser.type(search, "leona");
				const departed = "leona";
				await press(w, `[data-directory-person="${departed}"]`);
				radius.members.splice(2, 1);
				await press(w, "[data-things-add-go]");
				await w.shows("[data-error-line]");
				assert.match(await w.page.browser.text("[data-error-line]"), /no longer available/);
				assert.deepEqual(await flow.find({ provider: "radius", subjects: [departed] }, context), []);
				await w.page.browser.escape();
				await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
				// Signing into another organization while the sheet is open invalidates its selection.
				await open();
				await w.shows("[data-directory-people-ready]");
				await w.page.browser.type(search, "leo@example.com");
				await press(w, leo);
				await w.shows("[data-things-add-go]:not([disabled])");
				const commands = (await w.page.server.host.registry(ServerCommands, context)).value;
				const access = await w.page.server.host.registry(RadiusAccess, context);
				const before = access.value;
				radius.oauth.approveAtOnce = false;
				await commands.get("radius-login")!.run(context);
				await w.page.browser.wait('document.querySelector("[data-directory-person]") === null');
				await w.shows("[data-things-add-go][disabled]");
				// Only the directory goes away while the new device code is pending.
				assert.ok(before);
				assert.equal(access.value, before);
				radius.oauth.organization = "org-2";
				radius.oauth.organizationName = "Other Company";
				radius.oauth.approve();
				await w.shows(leo);
				assert.equal(access.value?.organization, "org-2");
				assert.match(await w.page.browser.text("[data-things-add-people-sheet]"), /Other Company/);
				await w.shows("[data-things-add-go][disabled]");
				// The same Radius user in another organization still maps to the same Pi person.
				await press(w, leo);
				await press(w, "[data-things-add-go]");
				await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
				await reads(w, partyKey(person(mapped.person)), "Viewer");
				assert.deepEqual(await flow.find({ provider: "radius", subjects: [subject] }, context), [mapped]);
				// An unavailable directory is not a failure of the ordinary local picker.
				radius.directoryDown = true;
				await open();
				await w.shows("[data-directory-people-failed]");
				await press(w, `[data-things-pick="${partyKey(person(local))}"]`);
				await press(w, "[data-things-add-go]");
				await w.page.browser.wait('document.querySelector("[data-things-add-people-sheet]") === null');
				await reads(w, partyKey(person(local)), "Viewer");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
				await radius.close();
				if (previous === undefined) delete process.env.P4_RADIUS_GATEWAY;
				else process.env.P4_RADIUS_GATEWAY = previous;
			}
		});
	});
}
