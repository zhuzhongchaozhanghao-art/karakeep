import { expect, test } from "vitest";

import type { GraphNode } from "./graphLayout";
import { growthPlan, springStep } from "./graphMotion";

test("grows from the core to its neighbors, including edges stored in reverse", () => {
  const nodes: GraphNode[] = ["core", "neighbor", "bookmark", "isolated"].map(
    (id) => ({
      id,
      entityId: id,
      kind: id === "bookmark" ? "bookmark" : "tag",
      label: id,
      radius: 5,
    }),
  );
  const plan = growthPlan(nodes, [
    { source: "neighbor", target: "core", weight: 3 },
    { source: "neighbor", target: "bookmark", weight: 1 },
  ]);
  expect(plan.births.get("core")).toBe(0);
  expect(plan.births.get("isolated")).toBe(0);
  expect(plan.links[0]).toMatchObject({
    reversed: true,
    end: plan.births.get("neighbor"),
  });
  expect(plan.links[1]).toMatchObject({
    reversed: false,
    end: plan.births.get("bookmark"),
  });
  expect(plan.links[1].start).toBeGreaterThan(plan.links[0].end);
});

test("an impulse overshoots and the damped spring comes to rest", () => {
  let position = 1;
  let velocity = 5;
  let undershot = false;
  [position, velocity] = springStep(position, velocity, 1, 1 / 60);
  expect(position).toBeGreaterThan(1);
  for (let frame = 0; frame < 75; frame++) {
    [position, velocity] = springStep(position, velocity, 1, 1 / 60);
    undershot ||= position < 1;
  }
  expect(undershot).toBe(true);
  expect([position, velocity]).toEqual([1, 0]);
});
