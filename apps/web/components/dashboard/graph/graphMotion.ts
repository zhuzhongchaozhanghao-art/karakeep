import type { GraphEdge, GraphNode } from "./graphLayout";

export const motionModes = ["lively", "subtle", "off"] as const;
export type MotionMode = (typeof motionModes)[number];

export function growthPlan(nodes: GraphNode[], edges: GraphEdge[]) {
  const adjacent = new Map(nodes.map(({ id }) => [id, [] as GraphEdge[]]));
  for (const edge of [...edges].sort((a, b) => b.weight - a.weight)) {
    adjacent.get(edge.source)!.push(edge);
    adjacent.get(edge.target)!.push(edge);
  }

  const order = new Map<string, { depth: number; via?: GraphEdge }>();
  const roots = Math.min(3, Math.ceil(nodes.length / 12));
  const queue = nodes.slice(0, roots).map(({ id }) => id);
  for (const id of queue) order.set(id, { depth: 0 });
  let deepest = 1;
  let head = 0;
  for (const { id } of nodes) {
    if (!order.has(id)) {
      order.set(id, { depth: 0 });
      queue.push(id);
    }
    for (; head < queue.length; head++) {
      const current = queue[head];
      const depth = order.get(current)!.depth + 1;
      for (const edge of adjacent.get(current)!) {
        const next = edge.source === current ? edge.target : edge.source;
        if (order.has(next)) continue;
        order.set(next, { depth, via: edge });
        deepest = Math.max(deepest, depth);
        queue.push(next);
      }
    }
  }
  const step = Math.min(255, 1150 / deepest);
  const births = new Map(
    [...order].map(([id, { depth }]) => [id, depth * step]),
  );
  const links = edges.map((edge) => {
    const sourceBirth = births.get(edge.source)!;
    const targetBirth = births.get(edge.target)!;
    const reversed = sourceBirth > targetBirth;
    const arrival = Math.max(sourceBirth, targetBirth);
    const followsParent =
      order.get(reversed ? edge.source : edge.target)!.via === edge;
    return {
      reversed,
      start: followsParent ? arrival - step * 0.8 : arrival + 35,
      end: followsParent ? arrival : arrival + 215,
    };
  });
  return { adjacent, births, links, duration: deepest * step + 420 };
}

export function springStep(
  value: number,
  velocity: number,
  target: number,
  dt: number,
) {
  velocity += ((target - value) * 240 - velocity * 16) * dt;
  value += velocity * dt;
  if (Math.abs(value - target) < 0.001 && Math.abs(velocity) < 0.015) {
    return [target, 0] as const;
  }
  return [value, velocity] as const;
}
