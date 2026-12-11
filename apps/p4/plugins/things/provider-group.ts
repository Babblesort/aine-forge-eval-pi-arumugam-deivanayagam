// Stable group ids are scoped to a provider and directory; local groups keep their generated ids.

import type { GroupId } from "@earendil-works/p4/v1";
import type { DirectoryIdentity } from "./directory-picker.ts";

const PREFIX = "directory:";

/** A directory's namespace in the ordinary Groups table. Encode each component so separator characters cannot collide. */
export function directoryGroupPrefix({ provider, directoryId }: DirectoryIdentity): string {
	return `${PREFIX}${encodeURIComponent(provider)}:${encodeURIComponent(directoryId)}:`;
}

/** The existing Pi group id for this external identity, whether or not it has been made yet. */
export function directoryGroupId(directory: DirectoryIdentity, subject: string): GroupId {
	return (directoryGroupPrefix(directory) + encodeURIComponent(subject)) as GroupId;
}

/** Whether a group belongs to an external directory rather than a Pi or name-based provider group. */
export function isDirectoryGroup(group: GroupId): boolean {
	return group.startsWith(PREFIX);
}
