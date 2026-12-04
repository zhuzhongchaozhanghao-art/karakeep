"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Button, ButtonWithTooltip } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "@/lib/i18n/client";
import { useWorkbenchStore } from "@/lib/store/useWorkbenchStore";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  CircleHelp,
  GitFork,
  Network,
  PanelRight,
  Search,
  Tag,
  X,
} from "lucide-react";

import { useTRPC } from "@karakeep/shared-react/trpc";

import type { GraphCanvasHandle } from "./TagGraphCanvas";
import TagGraphCanvas from "./TagGraphCanvas";
import type { TagGraphData } from "./TagGraphDetails";
import TagGraphDetails, { graphNodeId } from "./TagGraphDetails";
import type { GraphEdge, GraphNode } from "./graphLayout";
import type { MotionMode } from "./graphMotion";

type GraphMode = "cooccurrence" | "bookmarks";

function TagSearch({
  tags,
  onSelect,
}: {
  tags: GraphNode[];
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!tags.length}
          className="max-sm:h-10"
        >
          <Search className="size-4" />
          {t("graph.find_tag")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)] p-0">
        <Command
          label={t("graph.find_tag")}
          filter={(_id, search, keywords) =>
            keywords?.[0]
              ?.toLocaleLowerCase()
              .includes(search.trim().toLocaleLowerCase())
              ? 1
              : 0
          }
        >
          <CommandInput
            aria-label={t("graph.tag_name")}
            placeholder={t("graph.tag_name")}
          />
          <CommandList>
            <CommandEmpty>{t("graph.no_matching_tags")}</CommandEmpty>
            {tags.map((node) => (
              <CommandItem
                key={node.id}
                value={node.id}
                keywords={[node.label]}
                onSelect={() => {
                  setOpen(false);
                  onSelect(node.id);
                }}
              >
                <Tag className="size-4 shrink-0" />
                <span className="flex-1 truncate">{node.label}</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {node.count}
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function GraphScope({
  scope,
  mode,
  nodeCount,
  edgeCount,
}: {
  scope: TagGraphData["scope"];
  mode: GraphMode;
  nodeCount: number;
  edgeCount: number;
}) {
  const { t } = useTranslation();
  const truncated =
    scope.bookmarksTruncated ||
    scope.associationsTruncated ||
    scope.tagsTruncated ||
    (mode === "cooccurrence"
      ? scope.cooccurrencesTruncated
      : scope.bookmarkGraphTruncated);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-0.5 text-xs text-muted-foreground">
      <p role="status" className="tabular-nums">
        {t("graph.view_counts", { nodes: nodeCount, edges: edgeCount })}
        {" · "}
        {t("graph.scope_summary", { count: scope.sampledBookmarks })}
      </p>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-1.5 text-xs text-muted-foreground max-sm:h-9"
          >
            <CircleHelp className="size-3.5" />
            {t(truncated ? "graph.scope_truncated" : "graph.scope_info")}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-80 max-w-[calc(100vw-2rem)] space-y-2 text-xs leading-relaxed"
        >
          <p>{t("graph.scope_limits", scope.limits)}</p>
          <p>
            {t(
              mode === "cooccurrence"
                ? "graph.cooccurrence_legend"
                : "graph.association_legend",
            )}
          </p>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default function TagGraph() {
  const { t } = useTranslation();
  const api = useTRPC();
  const isWide = useWorkbenchStore((state) => state.breakpoint === "wide");
  const headingId = useId();
  const aiId = useId();
  const canvas = useRef<GraphCanvasHandle>(null);
  const [mode, setMode] = useState<GraphMode>("cooccurrence");
  const [includeAITags, setIncludeAITags] = useState(true);
  const [minimum, setMinimum] = useState("1");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [motion, setMotion] = useState<MotionMode | null>(null);
  const {
    data: graph,
    isPending,
    isError,
    refetch,
  } = useQuery(api.tags.graph.queryOptions({ includeAITags }, { retry: 1 }));
  const maxMinimum = graph?.scope.limits.sampledBookmarks ?? 500;
  const minimumValue = Math.max(
    1,
    Math.min(maxMinimum, Number.parseInt(minimum, 10) || 1),
  );
  const activeMinimum = mode === "cooccurrence" ? minimumValue : 1;

  const { nodes, edges, visibleIds, tagNodes } = useMemo(() => {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const tagNodes: GraphNode[] = [];
    if (graph) {
      if (mode === "cooccurrence") {
        for (const edge of graph.cooccurrences) {
          if (edge.weight < activeMinimum) continue;
          edges.push({
            source: graphNodeId("tag", edge.source),
            target: graphNodeId("tag", edge.target),
            weight: edge.weight,
          });
        }
      } else {
        for (const edge of graph.associations) {
          edges.push({
            source: graphNodeId("tag", edge.tagId),
            target: graphNodeId("bookmark", edge.bookmarkId),
            weight: 1,
          });
        }
      }
      const connected = new Set(
        edges.flatMap(({ source, target }) => [source, target]),
      );
      const maxCount = graph.tags[0]?.count ?? 1;
      for (const tag of graph.tags) {
        const id = graphNodeId("tag", tag.id);
        if (activeMinimum > 1 && !connected.has(id)) continue;
        tagNodes.push({
          id,
          entityId: tag.id,
          kind: "tag",
          label: tag.name,
          count: tag.count,
          radius:
            4.5 + 6 * Math.sqrt((tag.count - 1) / Math.max(1, maxCount - 1)),
          aiOnly: tag.aiOnly,
        });
      }
      nodes.push(...tagNodes);
      if (mode === "bookmarks") {
        const ids = new Set(graph.bookmarkNodeIds);
        for (const bookmark of graph.bookmarks) {
          if (!ids.has(bookmark.id)) continue;
          nodes.push({
            id: graphNodeId("bookmark", bookmark.id),
            entityId: bookmark.id,
            kind: "bookmark",
            label: bookmark.title ?? t("graph.untitled_bookmark"),
            radius: 3.75,
          });
        }
      }
    }
    return {
      nodes,
      edges,
      tagNodes,
      visibleIds: new Set(nodes.map((node) => node.id)),
    };
  }, [activeMinimum, graph, mode, t]);
  const selected = nodes.find((node) => node.id === selectedId);

  function selectNode(id: string | null, open = true) {
    setSelectedId(id);
    setDetailsOpen(id !== null && open);
  }

  function focusNode(id: string, open: boolean) {
    selectNode(id, open);
    canvas.current?.centerNode(id);
  }

  const details = selected && graph && (
    <TagGraphDetails
      graph={graph}
      node={selected}
      minimum={activeMinimum}
      visibleIds={visibleIds}
      onSelect={(id) => focusNode(id, true)}
      onNavigate={() => setDetailsOpen(false)}
      motion={motion}
    />
  );

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-h-[calc(100dvh-4.75rem)] flex-col gap-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1
          id={headingId}
          className="flex items-center gap-2 text-xl font-semibold tracking-tight"
        >
          <Network aria-hidden className="size-5 text-muted-foreground" />
          {t("graph.title")}
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          {!isWide && selected && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-sm:h-10"
              onClick={() => setDetailsOpen(true)}
            >
              <PanelRight className="size-4" />
              {t("graph.details")}
            </Button>
          )}
          <TagSearch tags={tagNodes} onSelect={(id) => focusNode(id, false)} />
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div
          className="inline-flex max-w-full gap-0.5 rounded-lg border border-[var(--kk-border)] bg-[var(--kk-s2)] p-0.5"
          role="group"
          aria-label={t("graph.modes")}
        >
          {(["cooccurrence", "bookmarks"] as const).map((option) => {
            const Icon = option === "cooccurrence" ? Network : GitFork;
            return (
              <Button
                key={option}
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={mode === option}
                className={cn(
                  "h-8 gap-1.5 px-2.5 text-xs max-sm:h-9",
                  mode === option
                    ? "bg-[var(--kk-s4)] text-foreground"
                    : "text-muted-foreground",
                )}
                onClick={() => {
                  if (mode !== option) {
                    setMode(option);
                    selectNode(null);
                  }
                }}
              >
                <Icon className="size-3.5" />
                {t(
                  option === "cooccurrence"
                    ? "graph.cooccurrence"
                    : "graph.tag_bookmark",
                )}
              </Button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
          {mode === "cooccurrence" && (
            <label className="flex items-center gap-2">
              {t("graph.minimum")}
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={maxMinimum}
                step={1}
                value={minimum}
                className="h-8 w-[4.25rem] px-2 text-xs text-foreground max-sm:h-10 max-sm:text-base"
                onChange={(event) => {
                  setMinimum(event.target.value);
                  selectNode(null);
                }}
                onBlur={() => setMinimum(String(minimumValue))}
              />
            </label>
          )}
          <div className="flex items-center gap-2">
            <label htmlFor={aiId}>{t("graph.include_ai")}</label>
            <Switch
              id={aiId}
              checked={includeAITags}
              onCheckedChange={(checked) => {
                setIncludeAITags(checked);
                selectNode(null);
              }}
            />
          </div>
        </div>
      </div>
      <div
        className={cn(
          "grid min-h-0 flex-1 gap-3",
          isWide &&
            "grid-cols-[minmax(0,1fr)_17rem] xl:grid-cols-[minmax(0,1fr)_18rem]",
        )}
      >
        <div className="flex min-h-[24rem] min-w-0 flex-col overflow-hidden rounded-lg border border-[var(--kk-border)] bg-[var(--kk-s2)]">
          {nodes.length > 0 ? (
            <TagGraphCanvas
              key={`${mode}-${activeMinimum}-${includeAITags}`}
              nodes={nodes}
              edges={edges}
              selectedId={selected?.id ?? null}
              onSelect={selectNode}
              showBookmarks={mode === "bookmarks"}
              canvasRef={canvas}
              motion={motion}
              onMotionChange={setMotion}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <Network
                aria-hidden
                className="size-7 text-muted-foreground"
                strokeWidth={1.5}
              />
              <p
                role={isError ? "alert" : "status"}
                className="max-w-sm text-sm text-muted-foreground"
              >
                {isPending
                  ? t("graph.loading")
                  : isError
                    ? t("graph.load_error")
                    : t(
                        graph?.tags.length
                          ? "graph.empty_threshold"
                          : includeAITags
                            ? "graph.empty"
                            : "graph.empty_human",
                      )}
              </p>
              {isError && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void refetch()}
                >
                  {t("actions.retry")}
                </Button>
              )}
              {graph?.tags.length && activeMinimum > 1 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setMinimum("1")}
                >
                  {t("graph.reset_minimum")}
                </Button>
              ) : null}
            </div>
          )}
        </div>
        {isWide ? (
          <aside
            aria-label={t("graph.details")}
            className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-[var(--kk-border)] bg-[var(--kk-s2)]"
          >
            <div className="flex min-h-10 items-center justify-between border-b border-[var(--kk-border-sub)] px-3.5">
              <h2 className="text-xs font-semibold text-muted-foreground">
                {t("graph.details")}
              </h2>
              {selected && (
                <ButtonWithTooltip
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  tooltip={t("graph.clear_selection")}
                  aria-label={t("graph.clear_selection")}
                  onClick={() => selectNode(null)}
                >
                  <X className="size-4" />
                </ButtonWithTooltip>
              )}
            </div>
            {details ? (
              <div className="relative min-h-0 flex-1">
                <div className="absolute inset-0 overflow-y-auto">
                  {details}
                </div>
              </div>
            ) : (
              <div className="flex min-h-32 flex-1 flex-col items-center justify-center gap-2 px-5 text-center text-sm text-muted-foreground">
                <PanelRight aria-hidden className="size-5" strokeWidth={1.5} />
                {t("graph.choose_node")}
              </div>
            )}
          </aside>
        ) : (
          <Dialog
            open={detailsOpen && !!selected}
            onOpenChange={setDetailsOpen}
          >
            <DialogContent
              hideCloseBtn
              aria-describedby={undefined}
              className="gap-0 border-[var(--kk-border)] bg-[var(--kk-s2)] p-0"
            >
              <DialogHeader className="flex-row items-center justify-between border-b border-[var(--kk-border-sub)] px-3.5 py-2 text-start sm:pr-3.5">
                <DialogTitle className="text-sm">
                  {t("graph.details")}
                </DialogTitle>
                <DialogClose asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="max-sm:h-10"
                  >
                    <ArrowLeft className="size-4" />
                    {t("graph.back_to_graph")}
                  </Button>
                </DialogClose>
              </DialogHeader>
              <DialogBody className="m-0 p-0">{details}</DialogBody>
            </DialogContent>
          </Dialog>
        )}
      </div>
      {graph && (
        <GraphScope
          scope={graph.scope}
          mode={mode}
          nodeCount={nodes.length}
          edgeCount={edges.length}
        />
      )}
    </section>
  );
}
