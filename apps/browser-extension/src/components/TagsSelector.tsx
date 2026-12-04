import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useSet } from "@uidotdev/usehooks";
import { Check, Plus } from "lucide-react";

import {
  useAutoRefreshingBookmarkQuery,
  useUpdateBookmarkTags,
} from "@karakeep/shared-react/hooks/bookmarks";

import { cn } from "../utils/css";
import { useExtT } from "../utils/i18n";
import { useTRPC } from "../utils/trpc";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "./ui/command";
import { DynamicPopoverContent } from "./ui/dynamic-popover";
import { Popover, PopoverTrigger } from "./ui/popover";

export function TagsSelector({ bookmarkId }: { bookmarkId: string }) {
  const api = useTRPC();
  const { t } = useExtT();
  const { data: allTags } = useQuery(api.tags.list.queryOptions({}));
  const { data: bookmark } = useAutoRefreshingBookmarkQuery({ bookmarkId });

  const existingTagIds = new Set(bookmark?.tags.map((t) => t.id) ?? []);

  const [input, setInput] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const currentlyUpdating = useSet<string>();

  const { mutate } = useUpdateBookmarkTags({
    onMutate: (req) => {
      req.attach.forEach((tag) => currentlyUpdating.add(tag.tagId ?? ""));
      req.detach.forEach((tag) => currentlyUpdating.add(tag.tagId ?? ""));
    },
    onSettled: (_resp, _err, req) => {
      if (!req) {
        return;
      }
      req.attach.forEach((tag) => currentlyUpdating.delete(tag.tagId ?? ""));
      req.detach.forEach((tag) => currentlyUpdating.delete(tag.tagId ?? ""));
    },
  });

  const toggleTag = (tagId: string) => {
    mutate({
      bookmarkId,
      attach: existingTagIds.has(tagId) ? [] : [{ tagId }],
      detach: existingTagIds.has(tagId) ? [{ tagId }] : [],
    });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className="inline-flex h-[22px] items-center gap-1 rounded-[4px] border border-dashed border-[var(--kk-border)] px-1.5 text-[11px] text-[var(--kk-text-3)] transition-colors hover:border-[var(--kk-border-strong)] hover:text-[var(--kk-text-1)]"
        >
          <Plus className="size-3" />
          <span>{t("add_tag")}</span>
        </button>
      </PopoverTrigger>
      <DynamicPopoverContent
        align="start"
        collisionPadding={12}
        className="w-[300px] border-[var(--kk-border-strong)] bg-[var(--kk-s2)] p-0"
      >
        <Command className="bg-transparent">
          <CommandInput
            value={input}
            onValueChange={setInput}
            placeholder={t("search_or_create_tag")}
            className="h-9 text-xs"
          />
          <CommandList>
            <CommandEmpty className="py-4 text-xs text-[var(--kk-text-3)]">
              {t("type_to_create_tag")}
            </CommandEmpty>
            {input.trim() && (
              <>
                <CommandGroup>
                  <CommandItem
                    onSelect={() => {
                      mutate({
                        bookmarkId,
                        attach: [{ tagName: input.trim() }],
                        detach: [],
                      });
                      setInput("");
                    }}
                    className="text-xs"
                  >
                    <Plus className="mr-2 size-3.5" />
                    {t("create_tag")} &quot;{input.trim()}&quot;
                  </CommandItem>
                </CommandGroup>
                <CommandSeparator />
              </>
            )}
            <CommandGroup>
              {[...(allTags?.tags ?? [])]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((tag) => (
                  <CommandItem
                    key={tag.id}
                    value={tag.id}
                    keywords={[tag.name]}
                    onSelect={toggleTag}
                    disabled={currentlyUpdating.has(tag.id)}
                    className="text-xs"
                  >
                    <Check
                      className={cn(
                        "mr-2 size-3.5 text-[var(--kk-accent)]",
                        existingTagIds.has(tag.id)
                          ? "opacity-100"
                          : "opacity-0",
                      )}
                    />
                    {tag.name}
                  </CommandItem>
                ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DynamicPopoverContent>
    </Popover>
  );
}
