import { getSetting, setSetting } from "./settings";
import { buildDefaultRuleGraph } from "@/services/priority/defaultGraph";
import { isRuleGraph, type RuleGraph } from "@/services/priority/graphTypes";

/** Settings key holding the serialized Action Rules graph. */
export const ACTION_RULE_GRAPH_KEY = "action_rule_graph";

/** The user's saved graph, or null when they have never customized it. */
export async function getStoredRuleGraph(): Promise<RuleGraph | null> {
  const raw = await getSetting(ACTION_RULE_GRAPH_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRuleGraph(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The graph the prioritizer should use: saved graph, else the built-in one. */
export async function getRuleGraph(): Promise<RuleGraph> {
  return (await getStoredRuleGraph()) ?? buildDefaultRuleGraph();
}

export async function saveRuleGraph(graph: RuleGraph): Promise<void> {
  await setSetting(ACTION_RULE_GRAPH_KEY, JSON.stringify(graph));
}

/** Restore the built-in graph (kept on disk so the editor shows it as the source). */
export async function resetRuleGraph(): Promise<RuleGraph> {
  const graph = buildDefaultRuleGraph();
  await setSetting(ACTION_RULE_GRAPH_KEY, JSON.stringify(graph));
  return graph;
}
