import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { CaptainPlanTask } from "@t3tools/contracts/orchestrationV2";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import {
  type CaptainPlanTaskState,
  planSteps,
  planTaskBlockers,
  planTaskPullRequests,
  planTaskState,
} from "@t3tools/shared/captainPlan";
import { msg, part, plural, type M } from "gt-i18n";

import { captainRowThreadKey, groupCaptainThreads } from "./captain.ts";
import { threadKey } from "./entities.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import type { ThreadSubagentOverviewRow } from "./threadSubagents.ts";

export interface CaptainPlanNode {
  readonly task: CaptainPlanTask;
  readonly state: CaptainPlanTaskState;
  /** What its thread does now. Null while it rests, or before it has one. */
  readonly activity: "needsYou" | "running" | "failed" | null;
  readonly row: ThreadSubagentOverviewRow | null;
  readonly pullRequests: ReadonlyArray<ThreadPullRequestLink>;
  /** Nothing holds it back from starting. */
  readonly ready: boolean;
}

export interface CaptainPlanGraph {
  readonly steps: ReadonlyArray<ReadonlyArray<CaptainPlanNode>>;
  readonly nodes: ReadonlyMap<string, CaptainPlanNode>;
  readonly done: number;
}

const ACTIVITY = { needsYou: "needsYou", working: "running", failed: "failed" } as const;

/** A captain's plan with what its threads say about each task, in the steps it can run in. */
export function deriveCaptainPlanGraph(input: {
  readonly plan: ReadonlyArray<CaptainPlanTask>;
  readonly rows: ReadonlyArray<ThreadSubagentOverviewRow>;
  readonly requestThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly environmentId: EnvironmentId;
}): CaptainPlanGraph {
  const { plan, environmentId } = input;
  const rows = new Map<
    string,
    { row: ThreadSubagentOverviewRow; activity: CaptainPlanNode["activity"] }
  >();
  for (const [group, members] of groupCaptainThreads(
    input.rows,
    input.requestThreads,
    environmentId,
  )) {
    const activity = group in ACTIVITY ? ACTIVITY[group as keyof typeof ACTIVITY] : null;
    for (const row of members) {
      const key = captainRowThreadKey(row, environmentId);
      if (key !== null) rows.set(key, { row, activity });
    }
  }
  const threadOf = (task: CaptainPlanTask) =>
    task.threadId === undefined
      ? undefined
      : rows.get(
          threadKey({
            environmentId: task.environmentId ?? environmentId,
            threadId: task.threadId,
          }),
        );
  const states = new Map(
    plan.map((task) => [task.id, planTaskState(task, threadOf(task)?.row.childShell ?? null)]),
  );
  const nodes = new Map(
    plan.map((task) => {
      const thread = threadOf(task);
      const state = states.get(task.id)!;
      const node: CaptainPlanNode = {
        task,
        state,
        activity: thread?.activity ?? null,
        row: thread?.row ?? null,
        pullRequests: planTaskPullRequests(thread?.row.childShell ?? null),
        ready: state === "todo" && planTaskBlockers(task, (id) => states.get(id)).length === 0,
      };
      return [task.id, node] as const;
    }),
  );
  const steps: CaptainPlanNode[][] = [];
  const placeOf = new Map<string, number>();
  for (const step of planSteps(plan)) {
    // Beside the tasks it waits for, so the lines between them cross less.
    const place = ({ after }: CaptainPlanTask) =>
      after.reduce((sum, id) => sum + (placeOf.get(id) ?? 0), 0) / Math.max(1, after.length);
    const ordered = [...step].sort((a, b) => place(a) - place(b));
    ordered.forEach((task, index) => placeOf.set(task.id, (index + 0.5) / ordered.length));
    steps.push(ordered.map((task) => nodes.get(task.id)!));
  }
  return {
    steps,
    nodes,
    done: [...states.values()].filter((state) => state === "done").length,
  };
}

/** A task and everything that has to be done before it. */
export function planTaskLineage(graph: CaptainPlanGraph, id: string): ReadonlySet<string> {
  const lineage = new Set<string>();
  const visit = (current: string) => {
    if (lineage.has(current)) return;
    lineage.add(current);
    graph.nodes.get(current)?.task.after.forEach(visit);
  };
  visit(id);
  return lineage;
}

/** Where a task stands, in a word. What its thread does now comes first. */
export function planNodeStatus({ state, activity, ready }: CaptainPlanNode, resolve: M): string {
  switch (activity ?? state) {
    case "needsYou":
      return resolve(msg({ context: "status of a task" })`Needs you`);
    case "running":
      return resolve(msg({ context: "status of a task" })`Working`);
    case "failed":
      return resolve(msg({ context: "status of a task" })`Failed`);
    case "done":
      return resolve(msg({ context: "status of a task" })`Done`);
    case "review":
      return resolve(msg({ context: "status of a task" })`In review`);
    case "started":
      return resolve(msg({ context: "status of a task" })`Started`);
    case "todo":
      return ready
        ? resolve(msg({ context: "status of a task that can start" })`Ready`)
        : resolve(msg({ context: "status of a task that waits for other tasks" })`Waiting`);
  }
}

export const planProgressText = (graph: CaptainPlanGraph, resolve: M): string =>
  resolve(
    msg`${plural(
      { count: graph.nodes.size },
      {
        one: part`${{ done: graph.done }} of ${{ count: graph.nodes.size }} task done`,
        other: part`${{ done: graph.done }} of ${{ count: graph.nodes.size }} tasks done`,
      },
    )}`,
  );
