import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type CaptainPlanGraph,
  type CaptainPlanNode,
  deriveCaptainPlanGraph,
  planNodeStatus,
  planProgressText,
  planTaskLineage,
} from "@t3tools/client-runtime/state/captain-plan";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { CaptainPlanTask } from "@t3tools/contracts/orchestrationV2";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import type { CaptainPlanTaskState } from "@t3tools/shared/captainPlan";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";

import { useCaptainThreadRows } from "~/hooks/useCaptainThreadRows";
import { useOpenPrLink } from "~/lib/openPullRequestLink";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { useLinkedThreadOpener } from "~/state/linkedThreadView";
import { captainRequestThreadsAtom } from "~/state/threads";
import { textDirection } from "~/textDirection";
import { buildThreadRouteParams } from "~/threadRoutes";

import { Button, InlineButton } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";

const CARD = { width: 208, height: 80 };
const GAP = { x: 52, y: 12 };
const PADDING = 16;

const STATE_ICON: Record<CaptainPlanTaskState, { className: string; filled: number }> = {
  todo: { className: "text-muted-foreground", filled: 0 },
  started: { className: "text-warning", filled: 0.5 },
  review: { className: "text-success", filled: 0.75 },
  done: { className: "text-info", filled: 1 },
};

/** A circle that fills up as the task moves on. */
function StateIcon({ state }: { readonly state: CaptainPlanTaskState }) {
  const { className, filled } = STATE_ICON[state];
  if (state === "done") {
    return (
      <svg viewBox="0 0 16 16" aria-hidden className={cn("size-3.5 shrink-0", className)}>
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path d="m5 8 2 2 4-4" fill="none" strokeWidth="1.75" className="stroke-card" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={cn("size-3.5 shrink-0 -rotate-90", className)}>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle
        cx="8"
        cy="8"
        r="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        pathLength="1"
        strokeDasharray={`${filled} 1`}
      />
    </svg>
  );
}

/** Where each card goes. Cards have one size, so the lines need no measuring. */
function layOut(graph: CaptainPlanGraph) {
  const rows = Math.max(...graph.steps.map((step) => step.length));
  const height = rows * (CARD.height + GAP.y) - GAP.y;
  const at = new Map<string, { x: number; y: number }>();
  graph.steps.forEach((step, column) => {
    const top = (height - (step.length * (CARD.height + GAP.y) - GAP.y)) / 2;
    step.forEach(({ task }, row) =>
      at.set(task.id, {
        x: PADDING + column * (CARD.width + GAP.x),
        y: PADDING + top + row * (CARD.height + GAP.y),
      }),
    );
  });
  return {
    at,
    width: PADDING * 2 + graph.steps.length * (CARD.width + GAP.x) - GAP.x,
    height: PADDING * 2 + height,
  };
}

function PlanLines({
  graph,
  layout,
  lineage,
}: {
  readonly graph: CaptainPlanGraph;
  readonly layout: ReturnType<typeof layOut>;
  readonly lineage: ReadonlySet<string>;
}) {
  const lines = [...graph.nodes.values()].flatMap(({ task }) =>
    task.after.map((from) => ({ from, to: task.id, lit: lineage.has(task.id) })),
  );
  return (
    <svg
      aria-hidden
      width={layout.width}
      height={layout.height}
      className="pointer-events-none absolute inset-0"
    >
      {lines
        .toSorted((a, b) => Number(a.lit) - Number(b.lit))
        .map(({ from, to, lit }) => {
          const start = layout.at.get(from)!;
          const end = layout.at.get(to)!;
          const x1 = start.x + CARD.width;
          const y1 = start.y + CARD.height / 2;
          const x2 = end.x - 6;
          const y2 = end.y + CARD.height / 2;
          const bend = GAP.x / 2;
          return (
            <g key={`${from}:${to}`} className={lit ? "text-info" : "text-muted-foreground/40"}>
              <path
                d={`M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={lit ? 1.75 : 1.25}
              />
              <path d={`M${x2} ${y2 - 3.5}l6 3.5l-6 3.5z`} fill="currentColor" />
            </g>
          );
        })}
    </svg>
  );
}

function PlanCard({
  node,
  position,
  selected,
  onSelect,
}: {
  readonly node: CaptainPlanNode;
  readonly position: { readonly x: number; readonly y: number };
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { task, state, activity, pullRequests } = node;
  const status = planNodeStatus(node, m);
  const prs =
    pullRequests.length > 2
      ? gt`${{ count: pullRequests.length }} PRs`
      : pullRequests.map((link) => `#${link.number}`).join(" ");
  return (
    <li
      data-plan-task={task.id}
      className={cn(
        "absolute flex flex-col gap-1.5 rounded-lg border bg-card px-3 py-2.5",
        selected
          ? "border-info"
          : activity === "needsYou" || activity === "running"
            ? "border-warning/70"
            : activity === "failed"
              ? "border-destructive/70"
              : "border-border",
      )}
      style={{ left: position.x, top: position.y, width: CARD.width, height: CARD.height }}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`${task.title}, ${status}`}
        onClick={onSelect}
        className="absolute inset-0 cursor-pointer rounded-[inherit] outline-none hover:bg-foreground/3 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        <StateIcon state={state} />
        <span
          className={cn(
            "min-w-0 truncate",
            activity === "failed"
              ? "text-destructive"
              : activity !== null && "text-warning-foreground",
          )}
        >
          {status}
        </span>
        {prs === "" ? null : <span className="ms-auto shrink-0">{prs}</span>}
      </span>
      <span
        dir={textDirection(task.title)}
        className={cn(
          "line-clamp-2 text-xs leading-snug",
          state === "done" ? "text-muted-foreground" : "font-medium text-foreground",
        )}
      >
        {task.title}
      </span>
    </li>
  );
}

function PlanPullRequest({
  link,
  captainRef,
}: {
  readonly link: ThreadPullRequestLink;
  readonly captainRef: ScopedThreadRef;
}) {
  const openLink = useOpenPrLink(captainRef);
  return (
    <InlineButton onClick={(event) => openLink(event, link.url, captainRef)}>
      #{link.number}
    </InlineButton>
  );
}

/** The selected task, and the way to its thread and pull requests. */
function PlanDetails({
  node,
  captainRef,
  onOpen,
}: {
  readonly node: CaptainPlanNode;
  readonly captainRef: ScopedThreadRef;
  readonly onOpen: (threadId: ThreadId) => void;
}) {
  const m = useMessages();
  const { task, row, pullRequests } = node;
  const remote = useLinkedThreadOpener(
    captainRef,
    row === null || row.childThreadId !== null
      ? undefined
      : (row.rawSubagent ?? row.subagent)?.remoteChild,
    task.title,
  );
  const childThreadId = row?.childThreadId ?? null;
  const open =
    childThreadId !== null
      ? () => onOpen(childThreadId)
      : remote
        ? () => remote.open("panel")
        : null;
  return (
    <>
      <span
        dir={textDirection(task.title)}
        className="min-w-0 truncate font-medium text-foreground"
      >
        {task.title}
      </span>
      <span>{planNodeStatus(node, m)}</span>
      {pullRequests.map((link) => (
        <PlanPullRequest key={link.url} link={link} captainRef={captainRef} />
      ))}
      {open === null ? null : (
        <span className="ms-auto">
          <Button size="xs" variant="outline" onClick={open}>
            <T>Open thread</T>
            <ArrowUpRightIcon />
          </Button>
        </span>
      )}
    </>
  );
}

/** A captain's plan: each task, what it waits for, and how its thread is doing. */
export function CaptainPlanPanel({
  threadRef,
  plan,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly plan: ReadonlyArray<CaptainPlanTask>;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const { environmentId } = threadRef;
  const { rows } = useCaptainThreadRows(threadRef);
  const requestThreads = useAtomValue(captainRequestThreadsAtom(threadRef));
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const graph = deriveCaptainPlanGraph({ plan, rows, requestThreads, environmentId });
  const layout = layOut(graph);
  const selected = selectedId === null ? undefined : graph.nodes.get(selectedId);
  const lineage: ReadonlySet<string> =
    selected === undefined ? new Set() : planTaskLineage(graph, selected.task.id);

  const openThread = (threadId: ThreadId) =>
    openSideThread({
      threadRef: scopeThreadRef(environmentId, threadId),
      panelRef: threadRef,
      intent: "panel",
      navigate: (ref) =>
        void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) }),
    });
  return (
    <div data-testid="captain-plan" className="flex h-full min-h-0 flex-col">
      <ScrollArea className="min-h-0 flex-1" focusRing={false}>
        <div className="flex min-h-full w-max min-w-full items-center justify-center">
          <ol
            dir="ltr"
            aria-label={gt`Captain's task graph`}
            className="relative shrink-0"
            style={{ width: layout.width, height: layout.height }}
          >
            <PlanLines graph={graph} layout={layout} lineage={lineage} />
            {graph.steps.flat().map((node) => (
              <PlanCard
                key={node.task.id}
                node={node}
                position={layout.at.get(node.task.id)!}
                selected={node === selected}
                onSelect={() => setSelectedId(node === selected ? null : node.task.id)}
              />
            ))}
          </ol>
        </div>
      </ScrollArea>
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-2 text-xs text-muted-foreground tabular-nums">
        {selected === undefined ? (
          planProgressText(graph, m)
        ) : (
          <PlanDetails node={selected} captainRef={threadRef} onOpen={openThread} />
        )}
      </div>
    </div>
  );
}
