"use client";

import {
  modelBrandIconData,
  type ModelBrandIconId,
  type PublicModelConfig,
} from "@overtchat/shared";
import { Route } from "lucide-react";
import { cn } from "@/lib/utils";

export function ModelBrandIcon({
  iconId,
  className,
  title,
}: {
  iconId: ModelBrandIconId | null | undefined;
  className?: string;
  title?: string;
}) {
  const icon = modelBrandIconData(iconId);
  if (!icon) return null;

  return (
    <svg
      aria-hidden
      viewBox={icon.viewBox}
      fill="currentColor"
      className={cn(
        "inline-block size-4 shrink-0 text-muted-foreground",
        className,
      )}
    >
      <title>{title ?? icon.label}</title>
      {icon.paths.map((path, index) => (
        <path
          key={index}
          d={path.d}
          fill={path.filled === false ? "none" : undefined}
          fillRule={path.fillRule}
          clipRule={path.fillRule}
          stroke={path.strokeWidth === undefined ? undefined : "currentColor"}
          strokeWidth={path.strokeWidth}
          strokeLinecap={path.strokeLinecap}
          strokeLinejoin={path.strokeLinejoin}
        />
      ))}
    </svg>
  );
}

/** The icon beside a model's name in a picker: its brand, or the router mark. */
export function ChatModelIcon({
  model,
  className,
}: {
  model:
    | Pick<PublicModelConfig, "modelIconId" | "providerIconId" | "isRouter">
    | null
    | undefined;
  className?: string;
}) {
  if (model?.isRouter) {
    return (
      <Route
        aria-hidden
        className={cn("size-4 shrink-0 text-muted-foreground", className)}
      />
    );
  }
  return (
    <ModelBrandIcon
      iconId={model?.modelIconId ?? model?.providerIconId}
      className={className}
    />
  );
}
