import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { deriveThreadSubagentsOverview } from "@t3tools/client-runtime/state/thread-subagents";
import { threadFamilyRead } from "@t3tools/client-runtime/state/threads";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useMessages } from "gt-react";

import { useOpenThreadFamily } from "~/components/ThreadRouteView";
import {
  useDescendantSubagentShells,
  useHiddenThreadKeys,
  useQuietThreadProjection,
  useReopenedRemoteTasks,
} from "~/state/entities";
import { threadFamilies } from "~/state/threads";

/** The threads a captain runs, for its list and its plan. */
export function useCaptainThreadRows(threadRef: ScopedThreadRef) {
  const m = useMessages();
  const { environmentId, threadId } = threadRef;
  useOpenThreadFamily(threadRef, true);
  const familyRead = threadFamilyRead(
    useAtomValue(threadFamilies.familyAtom(environmentId, threadId)),
  );
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const shells = useDescendantSubagentShells(threadRef);
  const hiddenKeys = useHiddenThreadKeys();
  const reopenedRemoteTasks = useReopenedRemoteTasks(threadRef);
  const { rows } = deriveThreadSubagentsOverview({
    currentThreadId: threadId,
    projection,
    shells,
    reopenedRemoteTaskIds: reopenedRemoteTasks,
    isThreadHidden: (id) => hiddenKeys.has(scopedThreadKey(scopeThreadRef(environmentId, id))),
    childShellsComplete: familyRead === "settled",
    resolve: m,
  });
  return { rows, projection, familyRead };
}
