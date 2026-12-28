import type {
  CaptainPlanTask,
  CaptainPlanUpdate,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";

export const CAPTAIN_PLAN_MAX_TASKS = 60;

/** What a task's thread says about it. Null for no thread, or one in a linked environment. */
export type CaptainPlanWorker = Pick<
  OrchestrationV2ThreadShell,
  "pullRequests" | "activityRunStatus"
> | null;

export type CaptainPlanTaskState = "todo" | "started" | "review" | "done";

/** The pull requests a thread works on: not ones it only reviews, or other layers of a stack. */
export const planTaskPullRequests = (worker: CaptainPlanWorker) =>
  (worker?.pullRequests ?? []).filter(
    (link) =>
      link.reviewTarget !== true && link.source !== "stack" && link.source !== "stack-dismissed",
  );

/**
 * Where a task stands. An open pull request outranks the captain's word, so nothing that waits for
 * the task starts before its code lands.
 */
export function planTaskState(
  task: CaptainPlanTask,
  worker: CaptainPlanWorker,
): CaptainPlanTaskState {
  const states = planTaskPullRequests(worker).map((link) => link.snapshot?.state ?? "open");
  if (states.includes("open")) return "review";
  if (task.done === true) return "done";
  if (states.includes("merged") && worker?.activityRunStatus == null) return "done";
  return task.threadId === undefined ? "todo" : "started";
}

/** The tasks this one still waits for. */
export const planTaskBlockers = (
  task: CaptainPlanTask,
  stateOf: (id: string) => CaptainPlanTaskState | undefined,
): ReadonlyArray<string> => task.after.filter((id) => stateOf(id) !== "done");

/** Groups tasks by the earliest step each can run in. Expects a plan without cycles. */
export function planSteps(
  plan: ReadonlyArray<CaptainPlanTask>,
): ReadonlyArray<ReadonlyArray<CaptainPlanTask>> {
  const byId = new Map(plan.map((task) => [task.id, task]));
  const stepOf = new Map<string, number>();
  const visit = (task: CaptainPlanTask): number => {
    const known = stepOf.get(task.id);
    if (known !== undefined) return known;
    const step = task.after.reduce((latest, id) => {
      const blocker = byId.get(id);
      return blocker === undefined ? latest : Math.max(latest, visit(blocker) + 1);
    }, 0);
    stepOf.set(task.id, step);
    return step;
  };
  const steps: CaptainPlanTask[][] = [];
  for (const task of plan) (steps[visit(task)] ??= []).push(task);
  return steps;
}

function findCycle(plan: ReadonlyArray<CaptainPlanTask>): ReadonlyArray<string> | null {
  const byId = new Map(plan.map((task) => [task.id, task]));
  const cleared = new Set<string>();
  const visit = (id: string, path: ReadonlyArray<string>): ReadonlyArray<string> | null => {
    if (path.includes(id)) return [...path.slice(path.indexOf(id)), id];
    if (cleared.has(id)) return null;
    for (const blocker of byId.get(id)?.after ?? []) {
      const cycle = visit(blocker, [...path, id]);
      if (cycle !== null) return cycle;
    }
    cleared.add(id);
    return null;
  };
  for (const { id } of plan) {
    const cycle = visit(id, []);
    if (cycle !== null) return cycle;
  }
  return null;
}

/** Merges an update into the plan by task id, or says why the result would not be a plan. */
export function updateCaptainPlan(
  plan: ReadonlyArray<CaptainPlanTask>,
  update: CaptainPlanUpdate,
): { readonly plan: ReadonlyArray<CaptainPlanTask> } | { readonly error: string } {
  const removed = new Set(update.remove);
  const tasks = new Map(
    plan.flatMap((task) =>
      removed.has(task.id)
        ? []
        : [[task.id, { ...task, after: task.after.filter((id) => !removed.has(id)) }] as const],
    ),
  );
  for (const { id, ...changes } of update.tasks ?? []) {
    const current = tasks.get(id);
    const title = changes.title ?? current?.title;
    if (title === undefined) return { error: `Task ${id} is new, so it needs a title.` };
    // Another thread starts the task over: what the last one ran in or finished no longer counts.
    const { environmentId: _environmentId, done: _done, ...restarted } = current ?? {};
    tasks.set(id, {
      ...(changes.threadId === undefined ? current : restarted),
      ...changes,
      id,
      title,
      after: [...new Set(changes.after ?? current?.after)],
    });
  }
  const next = [...tasks.values()];
  if (next.length > CAPTAIN_PLAN_MAX_TASKS) {
    return { error: `A plan holds up to ${CAPTAIN_PLAN_MAX_TASKS} tasks. Remove finished ones.` };
  }
  for (const task of next) {
    const unknown = task.after.find((id) => !tasks.has(id));
    if (unknown !== undefined) {
      return { error: `Task ${task.id} waits for ${unknown}, which is not in the plan.` };
    }
  }
  const cycle = findCycle(next);
  return cycle === null
    ? { plan: next }
    : { error: `These tasks wait for each other: ${cycle.join(" → ")}.` };
}
