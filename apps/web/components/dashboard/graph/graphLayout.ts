import type { SimulationLinkDatum, SimulationNodeDatum } from "d3-force";
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
} from "d3-force";

export interface GraphNode {
  id: string;
  entityId: string;
  kind: "tag" | "bookmark";
  label: string;
  radius: number;
  count?: number;
  aiOnly?: boolean;
}

export interface GraphEdge {
  source: string;
  target: string;
  weight: number;
}

type LayoutNode = GraphNode & SimulationNodeDatum;
type LayoutLink = SimulationLinkDatum<LayoutNode> & { weight: number };

export interface Point {
  x: number;
  y: number;
}

export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[]) {
  const positions: LayoutNode[] = nodes.map((node) => ({ ...node }));
  const links: LayoutLink[] = edges.map((edge) => ({ ...edge }));
  forceSimulation(positions)
    .stop()
    .force(
      "links",
      forceLink<LayoutNode, LayoutLink>(links)
        .id((node) => node.id)
        .distance((edge) => 72 + 32 / Math.sqrt(edge.weight)),
    )
    .force("charge", forceManyBody().strength(-145).distanceMax(280))
    .force(
      "collision",
      forceCollide<LayoutNode>().radius((node) => node.radius + 12),
    )
    .force("x", forceX().strength(0.075))
    .force("y", forceY().strength(0.075))
    // The graph is small and only needs to settle once per data/filter change.
    .tick(135);
  return new Map(
    positions.map((node) => [node.id, { x: node.x ?? 0, y: node.y ?? 0 }]),
  );
}
