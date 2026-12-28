import { expect, it } from "@effect/vitest";
import { type CaptainPlanTaskState, planTaskBlockers } from "@t3tools/shared/captainPlan";

import { startRefusal } from "./captainPlan.ts";

it("starts a plan task only once, and only after everything it waits for is done", () => {
  const states = new Map<string, CaptainPlanTaskState>([
    ["landed", "done"],
    ["open", "review"],
    ["busy", "started"],
    ["failed", "started"],
  ]);
  const stateOf = (id: string) => states.get(id) ?? "todo";
  const entry = (id: string, after: ReadonlyArray<string> = []) => ({
    task: { id, title: id, after },
    state: stateOf(id),
    running: id === "busy",
    waitsFor: planTaskBlockers({ id, title: id, after }, stateOf),
  });
  const plan = [
    entry("landed"),
    entry("open"),
    entry("busy"),
    entry("failed"),
    entry("ready", ["landed"]),
    entry("blocked", ["landed", "open"]),
  ];
  expect(plan.map(({ task }) => task.id).filter((id) => startRefusal(plan, id) === null)).toEqual([
    "open",
    // A thread that stopped short can be replaced.
    "failed",
    "ready",
  ]);
  expect(startRefusal(plan, "blocked")).toContain("waits for open.");
  expect(startRefusal(plan, "unknown")).not.toBeNull();
});
