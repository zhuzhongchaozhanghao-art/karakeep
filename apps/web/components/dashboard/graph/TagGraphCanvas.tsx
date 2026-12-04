"use client";

import type { KeyboardEvent, PointerEvent, Ref } from "react";
import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ButtonWithTooltip } from "@/components/ui/button";
import { useMediaQuery } from "@/lib/hooks/useMediaQuery";
import { useTranslation } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { Maximize, Minus, Plus, RotateCcw } from "lucide-react";
import { useTheme } from "next-themes";

import type { GraphEdge, GraphNode, Point } from "./graphLayout";
import { layoutGraph } from "./graphLayout";
import type { MotionMode } from "./graphMotion";
import { growthPlan, motionModes, springStep } from "./graphMotion";

interface Size {
  width: number;
  height: number;
}
interface Camera extends Point {
  scale: number;
}
interface Drag {
  pointerId: number;
  start: Point;
  camera: Camera;
  nodeId?: string;
  nodePosition?: Point;
  offset?: Point;
}

interface Spring {
  scale: number;
  scaleVel: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface Pulse {
  edge: GraphEdge;
  from: string;
  start: number;
  duration: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const screenRadius = (node: GraphNode, scale: number) =>
  node.radius * clamp(scale, 0.72, 1.15);

function blend(start: Point, end: Point, progress: number): Point {
  return {
    x: start.x + (end.x - start.x) * progress,
    y: start.y + (end.y - start.y) * progress,
  };
}

function bend(start: Point, end: Point): Point {
  return {
    x: (start.x + end.x) / 2 - (end.y - start.y) * 0.11,
    y: (start.y + end.y) / 2 + (end.x - start.x) * 0.11,
  };
}

export interface GraphCanvasHandle {
  centerNode: (id: string) => void;
}

function fit(positions: Map<string, Point>, { width, height }: Size): Camera {
  const points = [...positions.values()];
  const left = Math.min(...points.map(({ x }) => x));
  const right = Math.max(...points.map(({ x }) => x));
  const top = Math.min(...points.map(({ y }) => y));
  const bottom = Math.max(...points.map(({ y }) => y));
  const scale = Math.max(
    0.16,
    Math.min(
      1.35,
      (width - 90) / (right - left + 48),
      (height - 80) / (bottom - top + 48),
    ),
  );
  return {
    x: width / 2 - ((left + right) / 2) * scale,
    y: height / 2 - ((top + bottom) / 2) * scale,
    scale,
  };
}

function zoomAround(camera: Camera, point: Point, factor: number): Camera {
  const scale = Math.max(0.16, Math.min(3.5, camera.scale * factor));
  const ratio = scale / camera.scale;
  return {
    x: point.x + (camera.x - point.x) * ratio,
    y: point.y + (camera.y - point.y) * ratio,
    scale,
  };
}

export default function TagGraphCanvas({
  nodes,
  edges,
  selectedId,
  onSelect,
  showBookmarks,
  canvasRef,
  motion,
  onMotionChange,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  showBookmarks: boolean;
  canvasRef: Ref<GraphCanvasHandle>;
  motion: MotionMode | null;
  onMotionChange: (mode: MotionMode) => void;
}) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const instructionsId = useId();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const activeMotion = motion ?? (reducedMotion ? "off" : "lively");
  const touch = useMediaQuery("(pointer: coarse)");
  const hitSize = touch ? 44 : 28;
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const springs = useRef(new Map<string, Spring>());
  const pulses = useRef<Pulse[]>([]);
  const growthStart = useRef<number | null>(null);
  const requestPaint = useRef<(() => void) | undefined>(undefined);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [movedNodes, setMovedNodes] = useState(new Map<string, Point>());
  const [manualCamera, setCamera] = useState<Camera | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [keyboardId, setKeyboardId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const layout = useMemo(() => layoutGraph(nodes, edges), [nodes, edges]);
  const positions = useMemo(
    () =>
      new Map(
        [...layout].map(([id, point]) => [id, movedNodes.get(id) ?? point]),
      ),
    [layout, movedNodes],
  );
  const autoCamera = useMemo(() => fit(layout, size), [layout, size]);
  const camera = manualCamera ?? autoCamera;
  const plan = useMemo(() => growthPlan(nodes, edges), [nodes, edges]);
  const focusId = hoveredId ?? keyboardId ?? selectedId;
  const amounts = activeMotion === "lively" ? 1 : 0.45;
  const neighbors = useMemo(() => {
    const ids = new Set([focusId, selectedId]);
    for (const id of [focusId, selectedId]) {
      if (!id) continue;
      for (const edge of plan.adjacent.get(id) ?? []) {
        ids.add(edge.source);
        ids.add(edge.target);
      }
    }
    return ids;
  }, [focusId, selectedId, plan]);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      const pointer = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
      setCamera((old) =>
        zoomAround(old ?? autoCamera, pointer, Math.exp(-delta * 0.0015)),
      );
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [autoCamera]);

  const sized = size.width > 0 && size.height > 0;

  useLayoutEffect(() => {
    if (!sized) return;
    growthStart.current = activeMotion === "off" ? null : performance.now();
    springs.current.clear();
    pulses.current = [];
  }, [sized, layout, activeMotion]);

  useLayoutEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx || !sized) return;
    const ratio = Math.min(window.devicePixelRatio, 2);
    const width = Math.round(size.width * ratio);
    const height = Math.round(size.height * ratio);
    if (element.width !== width || element.height !== height) {
      element.width = width;
      element.height = height;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const styles = getComputedStyle(element);
    const dark = resolvedTheme === "dark";
    const accent = dark ? "#9da8ec" : "#555faf";
    const manual = dark ? "#8894d4" : "#6570b7";
    const ai = dark ? "#a0abc6" : "#697590";
    const bookmark = dark ? "#8090a6" : "#63748b";
    const neutral = styles.getPropertyValue("--kk-text-2").trim();
    const outline = styles.getPropertyValue("--kk-s1").trim();
    const buttons = Array.from(
      viewport.current!.querySelectorAll<HTMLButtonElement>(
        "[data-graph-node]",
      ),
    );
    const screen = new Map<string, Point>();
    let previous = performance.now();
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let visible = true;

    function paint(now: number) {
      if (!ctx) return;
      raf = 0;
      const dt = clamp((now - previous) / 1000, 0, 0.024);
      previous = now;
      let elapsed = Infinity;
      if (growthStart.current !== null) {
        elapsed =
          (now - growthStart.current) * (activeMotion === "subtle" ? 1.6 : 1);
        if (elapsed >= plan.duration) growthStart.current = null;
      }

      for (const pulse of pulses.current) {
        if (now < pulse.start + pulse.duration) continue;
        const target =
          pulse.edge.source === pulse.from
            ? pulse.edge.target
            : pulse.edge.source;
        getSpring(target).scaleVel += 2.5 * amounts;
      }
      pulses.current = pulses.current.filter(
        (pulse) => now < pulse.start + pulse.duration,
      );

      const dragState = drag.current;
      const pulledId = dragging ? dragState?.nodeId : undefined;
      const pull = dragState?.offset;
      const linked = pulledId ? plan.adjacent.get(pulledId) : undefined;
      if (pull && linked && activeMotion !== "off") {
        for (const { source, target } of linked) {
          getSpring(source === pulledId ? target : source);
        }
      }

      for (const [index, node] of nodes.entries()) {
        const point = positions.get(node.id)!;
        const spring = springs.current.get(node.id);
        if (spring) {
          const draggedEdge = linked?.find(
            (edge) => edge.source === node.id || edge.target === node.id,
          );
          const traction =
            pull && draggedEdge && pulledId !== node.id
              ? amounts *
                Math.min(0.17, 0.1 + Math.log2(draggedEdge.weight) * 0.025)
              : 0;
          [spring.scale, spring.scaleVel] = springStep(
            spring.scale,
            spring.scaleVel,
            1,
            dt,
          );
          [spring.x, spring.vx] = springStep(
            spring.x,
            spring.vx,
            clamp((pull?.x ?? 0) * traction, -32, 32),
            dt,
          );
          [spring.y, spring.vy] = springStep(
            spring.y,
            spring.vy,
            clamp((pull?.y ?? 0) * traction, -32, 32),
            dt,
          );
          if (
            spring.scaleVel === 0 &&
            spring.scale === 1 &&
            !spring.x &&
            !spring.y
          ) {
            springs.current.delete(node.id);
          }
        }
        const ox = (spring?.x ?? 0) * camera.scale;
        const oy = (spring?.y ?? 0) * camera.scale;
        const offset = ox || oy ? `${ox}px ${oy}px` : "";
        if (buttons[index].style.translate !== offset)
          buttons[index].style.translate = offset;
        const age = elapsed - plan.births.get(node.id)!;
        // Keep the semantic buttons keyboard-accessible while the visual layer grows.
        const reveal = String(clamp(age / 160, 0, 1));
        if (
          buttons[index].style.getPropertyValue("--graph-reveal") !== reveal
        ) {
          buttons[index].style.setProperty("--graph-reveal", reveal);
        }
        const pointerEvents = age > 25 ? "" : "none";
        if (buttons[index].style.pointerEvents !== pointerEvents)
          buttons[index].style.pointerEvents = pointerEvents;
        screen.set(node.id, {
          x: camera.x + point.x * camera.scale + ox,
          y: camera.y + point.y * camera.scale + oy,
        });
      }

      ctx.clearRect(0, 0, size.width, size.height);
      ctx.lineCap = "round";
      for (const [index, { source, target, weight }] of edges.entries()) {
        const link = plan.links[index];
        const progress = clamp(
          (elapsed - link.start) / (link.end - link.start),
          0,
          1,
        );
        if (!progress) continue;
        const a = screen.get(source)!;
        const b = screen.get(target)!;
        const control = bend(a, b);
        const start = link.reversed ? b : a;
        const end = link.reversed ? a : b;
        const first = blend(start, control, progress);
        const tip = blend(first, blend(control, end, progress), progress);
        const highlighted =
          source === focusId ||
          target === focusId ||
          source === selectedId ||
          target === selectedId;
        ctx.strokeStyle = highlighted ? accent : neutral;
        ctx.globalAlpha = highlighted
          ? 0.78
          : focusId
            ? 0.11
            : dark
              ? 0.36
              : 0.29;
        ctx.lineWidth = Math.min(2.4, 0.8 + Math.log2(weight) * 0.4);
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.quadraticCurveTo(first.x, first.y, tip.x, tip.y);
        ctx.stroke();
        if (progress < 1) {
          ctx.globalAlpha = Math.sin(Math.PI * progress) * 0.65 * amounts;
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 1.35, 0, 2 * Math.PI);
          ctx.fill();
        }
      }

      for (const { edge, from, start, duration } of pulses.current) {
        const elapsed = (now - start) / duration;
        if (elapsed < 0) continue;
        const amount = from === edge.source ? elapsed : 1 - elapsed;
        const a = screen.get(edge.source)!;
        const b = screen.get(edge.target)!;
        const middle = bend(a, b);
        const point = blend(
          blend(a, middle, amount),
          blend(middle, b, amount),
          amount,
        );
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.2 + 0.17 * amounts;
        ctx.beginPath();
        ctx.arc(point.x, point.y, 3, 0, 2 * Math.PI);
        ctx.fill();
        ctx.globalAlpha = 0.96;
        ctx.beginPath();
        ctx.arc(point.x, point.y, 1.35, 0, 2 * Math.PI);
        ctx.fill();
      }

      for (const [index, node] of nodes.entries()) {
        const age = elapsed - plan.births.get(node.id)!;
        if (age <= 0) continue;
        const { x, y } = screen.get(node.id)!;
        const focused = node.id === focusId || node.id === selectedId;
        const opacity =
          clamp(age / 135, 0, 1) *
          (focusId && !neighbors.has(node.id) ? 0.36 : 1);
        const progress = age / 330;
        const bloom =
          progress >= 1
            ? 1
            : 1 -
              Math.exp(-5 * progress) *
                (1 - amounts * (1 - Math.cos(9 * progress)));
        const breath =
          activeMotion === "off"
            ? 0
            : Math.sin(now / 870 + index * 2.4) * 0.024 * amounts;
        const radius =
          screenRadius(node, camera.scale) *
          Math.max(0.02, bloom) *
          ((springs.current.get(node.id)?.scale ?? 1) + breath);
        const color =
          node.kind === "bookmark" ? bookmark : node.aiOnly ? ai : manual;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 0.8;
        if (age < 400 && age > 75) {
          const wave = (age - 75) / 325;
          ctx.globalAlpha = opacity * (1 - wave) * 0.34 * amounts;
          ctx.beginPath();
          ctx.arc(x, y, radius + 2 + wave * 7, 0, 2 * Math.PI);
          ctx.stroke();
        }
        if (focused) {
          ctx.globalAlpha = opacity * (node.id === selectedId ? 0.83 : 0.57);
          ctx.beginPath();
          ctx.arc(x, y, radius + 2.8, 0, 2 * Math.PI);
          ctx.stroke();
        }
        ctx.globalAlpha = opacity;
        ctx.fillStyle = color;
        ctx.strokeStyle = outline;
        ctx.beginPath();
        if (node.kind === "bookmark") {
          ctx.roundRect(x - radius, y - radius, radius * 2, radius * 2, 1.4);
        } else if (node.aiOnly) {
          ctx.moveTo(x, y - radius);
          ctx.lineTo(x + radius, y);
          ctx.lineTo(x, y + radius);
          ctx.lineTo(x - radius, y);
          ctx.closePath();
        } else {
          ctx.arc(x, y, radius, 0, 2 * Math.PI);
        }
        ctx.fill();
        ctx.stroke();
        ctx.globalAlpha = opacity * 0.28;
        ctx.strokeStyle = accent;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      if (!visible || activeMotion === "off") return;
      if (
        growthStart.current !== null ||
        springs.current.size ||
        pulses.current.length ||
        pull
      ) {
        raf = requestAnimationFrame(paint);
      } else {
        timer = setTimeout(request, activeMotion === "lively" ? 34 : 67);
      }
    }

    function request() {
      clearTimeout(timer);
      if (!raf && visible) raf = requestAnimationFrame(paint);
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) request();
      else {
        clearTimeout(timer);
        cancelAnimationFrame(raf);
        raf = 0;
      }
    });
    observer.observe(element);
    requestPaint.current = request;
    paint(previous);
    return () => {
      requestPaint.current = undefined;
      observer.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [
    activeMotion,
    amounts,
    camera,
    dragging,
    edges,
    focusId,
    neighbors,
    nodes,
    plan,
    positions,
    resolvedTheme,
    selectedId,
    size,
    sized,
  ]);

  function getSpring(id: string) {
    const current = springs.current.get(id) ?? {
      scale: 1,
      scaleVel: 0,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
    };
    springs.current.set(id, current);
    return current;
  }

  function bounce(id: string, strength: number) {
    if (activeMotion === "off") return;
    const spring = getSpring(id);
    spring.scaleVel = Math.min(7, spring.scaleVel + strength * amounts);
    requestPaint.current?.();
  }

  function signal(id: string) {
    if (activeMotion === "off") return;
    bounce(id, 5.6);
    const start = performance.now();
    // An edge carries one signal at a time, including when clicked repeatedly.
    const adjacent = plan.adjacent.get(id) ?? [];
    const replaced = new Set(adjacent);
    pulses.current = pulses.current.filter(({ edge }) => !replaced.has(edge));
    for (const [index, edge] of adjacent.entries()) {
      const a = positions.get(edge.source)!;
      const b = positions.get(edge.target)!;
      pulses.current.push({
        edge,
        from: id,
        start: start + Math.min(index * 17, 130),
        duration:
          clamp(Math.hypot(b.x - a.x, b.y - a.y) * 2.8, 240, 560) *
          (activeMotion === "subtle" ? 0.8 : 1),
      });
    }
  }

  function centerNode(id: string) {
    const point = positions.get(id);
    if (!point) return;
    const scale = Math.max(0.9, camera.scale);
    setCamera({
      x: size.width / 2 - point.x * scale,
      y: size.height / 2 - point.y * scale,
      scale,
    });
    setFocusedId(id);
    signal(id);
  }
  useImperativeHandle(canvasRef, () => ({ centerNode }));

  function nodeButton(id: string) {
    return viewport.current?.querySelector<HTMLButtonElement>(
      `[data-graph-node="${CSS.escape(id)}"]`,
    );
  }

  function hitNode(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    let distance = (event.pointerType === "touch" ? 22 : hitSize / 2) ** 2;
    let hit: string | undefined;
    const started = growthStart.current;
    const elapsed =
      started === null
        ? Infinity
        : (performance.now() - started) * (activeMotion === "subtle" ? 1.6 : 1);
    for (const [id, point] of positions) {
      if (elapsed < plan.births.get(id)! + 25) continue;
      const spring = springs.current.get(id);
      const dx = x - camera.x - (point.x + (spring?.x ?? 0)) * camera.scale;
      const dy = y - camera.y - (point.y + (spring?.y ?? 0)) * camera.scale;
      const squared = dx * dx + dy * dy;
      if (squared >= distance) continue;
      distance = squared;
      hit = id;
    }
    return hit;
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const nodeId = hitNode(event);
    const button = nodeId ? nodeButton(nodeId) : null;
    dragged.current = false;
    drag.current = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      camera,
      nodeId,
      nodePosition: nodeId ? positions.get(nodeId) : undefined,
    };
    // Capture on the button so its native click follows pointerup. Opening a
    // dialog from pointerup can put a new link under the same touch's click.
    (button ?? event.currentTarget).setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state) {
      if (event.pointerType === "mouse") {
        const hit = hitNode(event) ?? null;
        if (hit !== hoveredId) {
          setHoveredId(hit);
          if (hit) bounce(hit, 2.9);
        }
      }
      return;
    }
    if (event.pointerId !== state.pointerId) return;
    const dx = event.clientX - state.start.x;
    const dy = event.clientY - state.start.y;
    if (!dragged.current) {
      if (Math.hypot(dx, dy) < 5) return;
      dragged.current = true;
      setDragging(true);
    }
    const { camera, nodeId, nodePosition } = state;
    if (nodeId && nodePosition) {
      state.offset = { x: dx / camera.scale, y: dy / camera.scale };
      setMovedNodes((previous) =>
        new Map(previous).set(nodeId, {
          x: nodePosition.x + dx / camera.scale,
          y: nodePosition.y + dy / camera.scale,
        }),
      );
    } else {
      setCamera({ ...camera, x: camera.x + dx, y: camera.y + dy });
    }
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (!state || event.pointerId !== state.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (activeMotion !== "off" && state.nodeId && state.offset) {
      const spring = getSpring(state.nodeId);
      spring.vx = clamp(state.offset.x * 0.65, -95, 95) * amounts;
      spring.vy = clamp(state.offset.y * 0.65, -95, 95) * amounts;
      bounce(state.nodeId, 2);
    }
    if (event.type === "pointerup" && !dragged.current && !state.nodeId) {
      onSelect(null);
    }
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const destinations: Record<string, number | undefined> = {
      ArrowDown: index + 1,
      ArrowRight: index + 1,
      ArrowUp: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: nodes.length - 1,
    };
    const next = destinations[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const node = nodes[(next + nodes.length) % nodes.length];
    const point = positions.get(node.id)!;
    const x = camera.x + point.x * camera.scale;
    const y = camera.y + point.y * camera.scale;
    if (x < 24 || x > size.width - 24 || y < 24 || y > size.height - 24) {
      centerNode(node.id);
    }
    nodeButton(node.id)?.focus({ preventScroll: true });
  }

  const tabStop =
    focusedId && positions.has(focusedId) ? focusedId : nodes[0].id;
  const zoom = (factor: number) =>
    setCamera(
      zoomAround(camera, { x: size.width / 2, y: size.height / 2 }, factor),
    );

  return (
    <div
      className="flex min-w-0 flex-1 flex-col"
      role="group"
      aria-label={t("graph.canvas")}
      aria-describedby={instructionsId}
    >
      <p id={instructionsId} className="sr-only">
        {t("graph.keyboard_help")}
      </p>
      <div
        ref={viewport}
        dir="ltr"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onLostPointerCapture={finishDrag}
        onPointerLeave={() => setHoveredId(null)}
        className={cn(
          "relative min-h-[22rem] flex-1 touch-none select-none overflow-hidden bg-[var(--kk-s1)] [background-image:radial-gradient(circle,color-mix(in_srgb,var(--kk-border-strong)_62%,transparent)_0.45px,transparent_0.85px)] [background-size:20px_20px]",
          dragging
            ? "cursor-grabbing"
            : hoveredId
              ? "cursor-pointer"
              : "cursor-grab",
        )}
      >
        <canvas
          ref={canvas}
          aria-hidden
          className="pointer-events-none absolute inset-0 size-full"
        />
        {sized &&
          nodes.map((node, index) => {
            const { x, y } = positions.get(node.id)!;
            const selected = selectedId === node.id;
            const focused = selected || focusId === node.id;
            const connected = focusId !== null && neighbors.has(node.id);
            const showLabel =
              focused ||
              (connected && node.kind === "tag") ||
              (node.kind === "tag" && index < (size.width < 460 ? 12 : 22));
            return (
              <button
                key={node.id}
                type="button"
                data-graph-node={node.id}
                data-kind={node.kind}
                dir="auto"
                tabIndex={tabStop === node.id ? 0 : -1}
                aria-label={
                  node.kind === "tag"
                    ? t("graph.tag_node", {
                        name: node.label,
                        count: node.count,
                      })
                    : t("graph.bookmark_node", { name: node.label })
                }
                aria-pressed={selected}
                onFocus={(event) => {
                  setFocusedId(node.id);
                  if (event.currentTarget.matches(":focus-visible")) {
                    setKeyboardId(node.id);
                  }
                }}
                onBlur={() => setKeyboardId(null)}
                onKeyDown={(event) => moveFocus(event, index)}
                onClick={(event) => {
                  if (event.detail > 0 && dragged.current) return;
                  event.currentTarget.focus({ preventScroll: true });
                  signal(node.id);
                  onSelect(node.id);
                }}
                style={{
                  left: camera.x + x * camera.scale,
                  top: camera.y + y * camera.scale,
                  width: hitSize,
                  height: hitSize,
                }}
                className={cn(
                  "absolute -translate-x-1/2 -translate-y-1/2 rounded-full outline-none [cursor:inherit] focus-visible:z-30 focus-visible:ring-1 focus-visible:ring-ring",
                  focused && "z-20",
                )}
              >
                <span
                  aria-hidden
                  style={{ marginTop: screenRadius(node, camera.scale) + 3 }}
                  className={cn(
                    "pointer-events-none absolute left-1/2 top-1/2 w-max max-w-36 -translate-x-1/2 truncate rounded-sm bg-[var(--kk-s1)] px-1 text-[10px] leading-[13px] opacity-[var(--graph-reveal,0)]",
                    !showLabel && "invisible",
                    focused
                      ? "font-medium text-[var(--kk-text-1)]"
                      : focusId && !connected
                        ? "text-[color:color-mix(in_srgb,var(--kk-text-2)_60%,transparent)]"
                        : "text-[var(--kk-text-2)]",
                  )}
                >
                  {node.label}
                </span>
              </button>
            );
          })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--kk-border-sub)] bg-[var(--kk-s2)] px-2.5 py-1.5 sm:px-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rounded-full bg-[#6570b7] dark:bg-[#8894d4]"
            />
            {t("graph.manual_tags")}
          </span>
          {nodes.some((node) => node.aiOnly) && (
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-1.5 rotate-45 bg-[#697590] dark:bg-[#a0abc6]"
              />
              {t("graph.ai_tags")}
            </span>
          )}
          {showBookmarks && (
            <span className="flex items-center gap-1.5">
              <span
                aria-hidden
                className="size-1.5 rounded-[1px] bg-[#63748b] dark:bg-[#8090a6]"
              />
              {t("common.bookmarks")}
            </span>
          )}
        </div>
        <div
          className="flex items-center gap-0.5"
          role="group"
          aria-label={t("graph.canvas_controls")}
        >
          <select
            value={activeMotion}
            aria-label={t("graph.motion")}
            onChange={(event) =>
              onMotionChange(event.target.value as MotionMode)
            }
            className="h-9 rounded-md border border-[var(--kk-border-sub)] bg-[var(--kk-s2)] px-1.5 text-xs text-[var(--kk-text-2)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring sm:h-8"
          >
            {motionModes.map((option) => (
              <option key={option} value={option}>
                {t(`graph.motion_${option}`)}
              </option>
            ))}
          </select>
          <ButtonWithTooltip
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 sm:size-8"
            tooltip={t("graph.replay_growth")}
            aria-label={t("graph.replay_growth")}
            disabled={activeMotion === "off"}
            onClick={() => {
              growthStart.current = performance.now();
              pulses.current = [];
              requestPaint.current?.();
            }}
          >
            <RotateCcw className="size-3.5" />
          </ButtonWithTooltip>
          <ButtonWithTooltip
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 sm:size-8"
            tooltip={t("graph.zoom_out")}
            aria-label={t("graph.zoom_out")}
            onClick={() => zoom(0.8)}
          >
            <Minus className="size-4" />
          </ButtonWithTooltip>
          <span className="w-11 text-center text-xs tabular-nums text-muted-foreground">
            {Math.round(camera.scale * 100)}%
          </span>
          <ButtonWithTooltip
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 sm:size-8"
            tooltip={t("graph.zoom_in")}
            aria-label={t("graph.zoom_in")}
            onClick={() => zoom(1.25)}
          >
            <Plus className="size-4" />
          </ButtonWithTooltip>
          <ButtonWithTooltip
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 sm:size-8"
            tooltip={t("graph.fit")}
            aria-label={t("graph.fit")}
            onClick={() => setCamera(fit(positions, size))}
          >
            <Maximize className="size-4" />
          </ButtonWithTooltip>
        </div>
      </div>
    </div>
  );
}
