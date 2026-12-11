// A directory contributed independently of Radius, with the identity its own sign-in provider would use.

import { defineFacet } from "@earendil-works/p4/v1";
import { PeopleDirectory } from "@earendil-works/p4/v1/server";

export default defineFacet((_host, self) => {
	self.contribute(PeopleDirectory, {
		provider: "company",
		directoryId: "staff",
		name: "Example Company",
		members: async () => [
			{ subject: "member-1", name: "Avery" },
			{ subject: "member-2", name: "Blake", email: "blake@example.com" },
		],
	});
});
