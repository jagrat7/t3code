import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { CaptainPlanTask } from "@t3tools/contracts/orchestrationV2";
import {
  type OrchestratorMcpDelegateTaskInput,
  type OrchestratorMcpDelegateTaskResult,
  OrchestratorMcpFailure,
} from "@t3tools/contracts/orchestratorMcp";
import {
  type CaptainPlanTaskState,
  planTaskBlockers,
  planTaskState,
} from "@t3tools/shared/captainPlan";
import * as Effect from "effect/Effect";

import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import { dispatchFailure, newCommandId, unavailable } from "./threadAccess.ts";

const refuse = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

export const requireCaptain = Effect.fnUntraced(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(scope, "This tool");
  if (scope.capabilities.has("captain")) return thread;
  return yield* new OrchestratorMcpFailure({
    code: "capability_denied",
    message: "This thread is not a captain. Reply normally; the user sees your regular messages.",
  });
});

interface PlanEntry {
  readonly task: CaptainPlanTask;
  readonly state: CaptainPlanTaskState;
  readonly running: boolean;
  readonly waitsFor: ReadonlyArray<string>;
}

/** Why a plan task cannot start now, or null when it can. */
export function startRefusal(plan: ReadonlyArray<PlanEntry>, id: string): string | null {
  const entry = plan.find(({ task }) => task.id === id);
  if (entry === undefined) return `${id} is not in the plan. Add it with \`t3_task_plan\`.`;
  if (entry.waitsFor.length > 0) {
    return `${id} waits for ${entry.waitsFor.join(", ")}. A task is done once its pull requests are merged, or once you checked its result and set \`done\`.`;
  }
  if (entry.state === "done") return `${id} is already done.`;
  if (entry.running) {
    return `thread ${entry.task.threadId} already works on ${id}. Use \`t3_thread_send\`.`;
  }
  return null;
}

/** A captain's plan, with where each task stands and what it still waits for. */
export const readCaptainPlan = Effect.fn("captainPlan.read")(function* (captainThreadId: ThreadId) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const { thread } = yield* threads
    .getThreadRecords(captainThreadId, [])
    .pipe(Effect.mapError(unavailable));
  const read = yield* Effect.forEach(
    thread.captainPlan ?? [],
    Effect.fnUntraced(function* (task: CaptainPlanTask) {
      const worker =
        task.threadId === undefined || task.environmentId !== undefined
          ? null
          : yield* threads.getThreadShell(task.threadId).pipe(Effect.mapError(unavailable));
      return {
        task,
        state: planTaskState(task, worker),
        running: worker?.activityRunStatus != null,
      };
    }),
    { concurrency: 8 },
  );
  const states = new Map(read.map(({ task, state }) => [task.id, state]));
  return read.map((entry) => ({
    ...entry,
    waitsFor: planTaskBlockers(entry.task, (id) => states.get(id)),
  }));
});

/** Starts a plan task's thread, once everything it waits for is done, and records it. */
export const delegatePlanTask = Effect.fn("captainPlan.delegate")(function* <E, R>(
  planTask: string,
  input: OrchestratorMcpDelegateTaskInput,
  delegate: Effect.Effect<OrchestratorMcpDelegateTaskResult, E, R>,
) {
  const { threadId } = yield* requireCaptain();
  if (input.mode === "wait") {
    return yield* refuse("A plan task runs without waiting. Omit `mode`.");
  }
  const refusal = startRefusal(yield* readCaptainPlan(threadId), planTask);
  if (refusal !== null) return yield* refuse(`Nothing started: ${refusal}`);
  const result = yield* delegate;
  const worker =
    result.remoteChild ??
    (result.childThreadId === null ? undefined : { threadId: result.childThreadId });
  if (worker === undefined) return result;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  yield* threads
    .updateCaptainPlan({
      threadId,
      commandId: yield* newCommandId(),
      update: {
        tasks: [
          {
            id: planTask,
            threadId: worker.threadId,
            ...("environmentId" in worker ? { environmentId: worker.environmentId } : {}),
          },
        ],
      },
    })
    .pipe(
      Effect.mapError(
        (error) =>
          new OrchestratorMcpFailure({
            code: "orchestration_error",
            message: `Thread ${worker.threadId} started, but the plan does not show it: ${dispatchFailure(error).message} Do not start it again; set its \`threadId\` with \`t3_task_plan\`.`,
          }),
      ),
    );
  return result;
});
