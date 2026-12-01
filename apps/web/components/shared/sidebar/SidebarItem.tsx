"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export default function SidebarItem({
  name,
  logo,
  path,
  className,
  linkClassName,
  style,
  collapseButton,
  right = null,
  dropHighlight = false,
  matchSubPaths = false,
  onDrop,
  onDragOver,
  onDragEnter,
  onDragLeave,
}: {
  name: string;
  logo: React.ReactNode;
  path: string;
  style?: React.CSSProperties;
  className?: string;
  linkClassName?: string;
  right?: React.ReactNode;
  collapseButton?: React.ReactNode;
  dropHighlight?: boolean;
  /** Also active on the pages under `path`, such as an import's own page. */
  matchSubPaths?: boolean;
  onDrop?: React.DragEventHandler;
  onDragOver?: React.DragEventHandler;
  onDragEnter?: React.DragEventHandler;
  onDragLeave?: React.DragEventHandler;
}) {
  const currentPath = usePathname();
  const isActive =
    path == currentPath ||
    (matchSubPaths && currentPath.startsWith(`${path}/`));
  return (
    <li
      className={cn(
        "relative flex min-h-7 items-center justify-between rounded-[5px] text-[12.5px] transition-colors hover:bg-foreground/[0.045] hover:text-[var(--kk-text-1)]",
        isActive
          ? "bg-[var(--kk-s3)] font-medium text-[var(--kk-text-1)]"
          : "text-[var(--kk-text-2)]",
        dropHighlight && "bg-[var(--kk-accent-soft)] ring-1 ring-[var(--kk-accent)]",
        className,
      )}
      style={style}
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
    >
      <div className="flex min-w-0 flex-1 items-center">
        {collapseButton}
        <Link
          href={path}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-x-2 rounded-[inherit] px-2 py-1",
            linkClassName,
          )}
        >
          {logo}
          <span title={name} className="min-w-0 truncate">
            {name}
          </span>
        </Link>
      </div>
      {right}
    </li>
  );
}
