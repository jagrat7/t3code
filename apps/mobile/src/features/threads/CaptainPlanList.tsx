import {
  type CaptainPlanGraph,
  type CaptainPlanNode,
  planNodeStatus,
  planProgressText,
} from "@t3tools/client-runtime/state/captain-plan";
import { useMessages } from "gt-react-native";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { LIST_SECTION_RADIUS } from "../../components/ui/ListSection";
import { cn } from "../../lib/cn";

function PlanRow(props: {
  readonly node: CaptainPlanNode;
  readonly first: boolean;
  readonly onOpen: (() => void) | undefined;
}) {
  const messages = useMessages();
  const { task, state, pullRequests } = props.node;
  const pullRequest = pullRequests.map((link) => `#${link.number}`).join(" ");
  return (
    <Pressable
      accessibilityRole="button"
      disabled={props.onOpen === undefined}
      onPress={props.onOpen}
      className="gap-0.5 border-border px-4 py-3 active:opacity-60"
      style={{ borderTopWidth: props.first ? 0 : StyleSheet.hairlineWidth }}
    >
      <View className="flex-row items-center gap-2">
        <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
          {[planNodeStatus(props.node, messages), pullRequest]
            .filter((text) => text !== "")
            .join(" · ")}
        </Text>
      </View>
      <Text
        numberOfLines={2}
        className={cn("text-sm", state === "done" ? "text-foreground-muted" : "text-foreground")}
      >
        {task.title}
      </Text>
    </Pressable>
  );
}

/** How a captain's tasks stand, above its threads, in the order they can run. */
export function CaptainPlanList(props: {
  readonly graph: CaptainPlanGraph;
  /** Undefined for a task whose thread cannot be opened. */
  readonly openOf: (node: CaptainPlanNode) => (() => void) | undefined;
}) {
  const messages = useMessages();
  return (
    <View className="gap-3 pb-5">
      <Text className="text-xs text-foreground-muted">
        {planProgressText(props.graph, messages)}
      </Text>
      {props.graph.steps.map((step) => (
        <View key={step[0]!.task.id} className="gap-1.5">
          <View
            className="overflow-hidden border-continuous bg-grouped-card"
            style={{ borderRadius: LIST_SECTION_RADIUS }}
          >
            {step.map((node, row) => (
              <PlanRow
                key={node.task.id}
                node={node}
                first={row === 0}
                onOpen={props.openOf(node)}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
