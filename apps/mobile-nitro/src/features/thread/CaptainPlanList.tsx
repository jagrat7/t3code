import {
  type CaptainPlanGraph,
  type CaptainPlanNode,
  planNodeStatus,
  planProgressText,
} from "@t3tools/client-runtime/state/captain-plan";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { Pressable } from "../../ui/Pressable.tsx";
import { TreeCard } from "../../ui/TreeRow.tsx";
import { useTheme } from "../../ui/theme.ts";

function PlanRow(props: {
  readonly node: CaptainPlanNode;
  readonly onOpen: (() => void) | undefined;
}) {
  const theme = useTheme();
  const m = useMessages();
  const { task, state, pullRequests } = props.node;
  const pullRequest = pullRequests.map((link) => `#${link.number}`).join(" ");
  const row = (
    <View layout={{ gap: 2, paddingLeft: 16, paddingRight: 16, paddingTop: 12, paddingBottom: 12 }}>
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View layout={{ flex: 1, minWidth: 0 }}>
          <Text fontSize={12} color={theme.muted} numberOfLines={1}>
            {[planNodeStatus(props.node, m), pullRequest].filter((text) => text !== "").join(" · ")}
          </Text>
        </View>
      </View>
      <Text
        fontSize={14}
        color={state === "done" ? theme.muted : theme.foreground}
        numberOfLines={2}
      >
        {task.title}
      </Text>
    </View>
  );
  return props.onOpen === undefined ? row : <Pressable onPress={props.onOpen}>{row}</Pressable>;
}

/** apps/mobile's CaptainPlanList: the plan's steps above the captain's threads. */
export function CaptainPlanList(props: {
  readonly graph: CaptainPlanGraph;
  /** Undefined for a task whose thread cannot be opened. */
  readonly openOf: (node: CaptainPlanNode) => (() => void) | undefined;
}) {
  const theme = useTheme();
  const m = useMessages();
  return (
    <View layout={{ gap: 12, paddingBottom: 20 }}>
      <Text fontSize={12} color={theme.muted}>
        {planProgressText(props.graph, m)}
      </Text>
      {props.graph.steps.map((step) => (
        <View key={step[0]!.task.id} layout={{ gap: 6 }}>
          <TreeCard>
            {step.map((node, row) => (
              <View key={node.task.id}>
                {row === 0 ? null : (
                  <View layout={{ height: 1 }} style={{ background: theme.separator }} />
                )}
                <PlanRow node={node} onOpen={props.openOf(node)} />
              </View>
            ))}
          </TreeCard>
        </View>
      ))}
    </View>
  );
}
