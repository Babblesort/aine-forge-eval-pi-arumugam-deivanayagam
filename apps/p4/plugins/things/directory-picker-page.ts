// Fetches the active directory's members once per sheet and directory, not on each keystroke.

import { BACKGROUND_CONTEXT, type Reference, withAbortSignal } from "@earendil-works/p4/v1";
import { useHeld, useLive, useMe, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { type DirectoryIdentity, DirectoryPicker, type DirectoryRow } from "./directory-picker.ts";

/** What the directory section can show. */
export type DirectoryState =
	| { readonly kind: "loading" }
	| { readonly kind: "failed" }
	| {
			readonly kind: "ready";
			readonly identity: DirectoryIdentity;
			readonly name: string;
			readonly members: readonly DirectoryRow[];
	  };

type Loaded = {
	readonly identity: DirectoryIdentity;
	readonly members: readonly DirectoryRow[] | null;
	readonly ref: Reference<typeof DirectoryPicker>;
};

/** The directory while an owner's people picker is open; undefined for the local-only picker. */
export function useDirectoryPicker(open: boolean): DirectoryState | undefined {
	const me = useMe();
	const ref = useLive(useHeld(DirectoryPicker, open && me?.kind === "person" && me.owner ? {} : undefined));
	const info = useWatch(ref?.info);
	const provider = info?.provider;
	const directoryId = info?.directoryId;
	const [loaded, setLoaded] = useState<Loaded>();
	useEffect(() => {
		if (!open || provider === undefined || directoryId === undefined || ref === undefined) return;
		const identity = { provider, directoryId };
		const controller = new AbortController();
		void ref.members(identity, withAbortSignal(controller.signal, BACKGROUND_CONTEXT)).then(
			(members) => {
				if (!controller.signal.aborted) setLoaded({ identity, members, ref });
			},
			() => {
				if (!controller.signal.aborted) setLoaded({ identity, members: null, ref });
			},
		);
		return () => controller.abort();
	}, [open, provider, directoryId, ref]);
	if (!open || info == null || ref === undefined) return undefined;
	if (
		loaded?.identity.provider !== info.provider ||
		loaded.identity.directoryId !== info.directoryId ||
		loaded.ref !== ref
	)
		return { kind: "loading" };
	if (loaded.members === null) return { kind: "failed" };
	return { kind: "ready", identity: loaded.identity, name: info.name, members: loaded.members };
}
