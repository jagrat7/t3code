import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { CaptainPlanTask } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "vite-plus/test";

import {
  type CaptainPlanWorker,
  planSteps,
  planTaskState,
  updateCaptainPlan,
} from "./captainPlan.ts";

const threadId = ThreadId.make("thread:worker");
const task = (id: string, after: string[] = [], rest: Partial<CaptainPlanTask> = {}) => ({
  id,
  title: id,
  after,
  ...rest,
});
const worker = (
  states: ReadonlyArray<"open" | "merged" | "closed" | null>,
  running = false,
  link: object = {},
) =>
  ({
    activityRunStatus: running ? "running" : null,
    pullRequests: states.map((state) => ({
      source: "agent",
      snapshot: state === null ? null : { state },
      ...link,
    })),
  }) as unknown as CaptainPlanWorker;

describe("planTaskState", () => {
  it.each([
    ["no thread yet", {}, null, "todo"],
    ["a thread at work", { threadId }, worker([], true), "started"],
    ["a turn that ended is not proof", { threadId }, worker([]), "started"],
    ["the captain checked it", { threadId, done: true }, worker([]), "done"],
    ["open code outranks the captain", { threadId, done: true }, worker(["open"]), "review"],
    ["an unread pull request may be open", { threadId }, worker([null]), "review"],
    ["one of two merged", { threadId }, worker(["merged", "open"]), "review"],
    ["merged", { threadId }, worker(["merged", "closed"]), "done"],
    ["merged, still working", { threadId }, worker(["merged"], true), "started"],
    ["closed without landing", { threadId }, worker(["closed"]), "started"],
    [
      "merged work it only reviewed",
      { threadId },
      worker(["merged"], false, { reviewTarget: true }),
      "started",
    ],
  ] as const)("%s", (_name, rest, thread, state) => {
    expect(planTaskState(task("a", [], rest), thread)).toBe(state);
  });
});

describe("updateCaptainPlan", () => {
  const plan = [task("a", [], { threadId, done: true }), task("b", ["a"]), task("c", ["a", "b"])];

  it("changes only the given fields, and a new thread starts its task over", () => {
    const other = ThreadId.make("thread:other");
    expect(updateCaptainPlan(plan, { tasks: [{ id: "b", title: "B" }] })).toEqual({
      plan: [plan[0], { ...plan[1], title: "B" }, plan[2]],
    });
    expect(updateCaptainPlan(plan, { tasks: [{ id: "a", threadId: other }] })).toEqual({
      plan: [task("a", [], { threadId: other }), plan[1], plan[2]],
    });
    expect(updateCaptainPlan(plan, { remove: ["a"] })).toEqual({
      plan: [task("b"), task("c", ["b"])],
    });
  });

  it("refuses what could never be started", () => {
    const refused = (tasks: ReadonlyArray<{ id: string; title?: string; after?: string[] }>) =>
      "error" in updateCaptainPlan(plan, { tasks });
    expect(refused([{ id: "a", after: ["c"] }])).toBe(true);
    expect(refused([{ id: "a", after: ["a"] }])).toBe(true);
    expect(refused([{ id: "b", after: ["missing"] }])).toBe(true);
    expect(refused([{ id: "new" }])).toBe(true);
    expect(refused([{ id: "new", title: "New", after: ["c"] }])).toBe(false);
  });

  it("steps come after everything they wait for", () => {
    expect(planSteps([task("d", ["c"]), ...plan]).map((step) => step.map(({ id }) => id))).toEqual([
      ["a"],
      ["b"],
      ["c"],
      ["d"],
    ]);
  });
});
