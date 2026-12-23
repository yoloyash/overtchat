import type { PublicModelConfig } from "@overtchat/shared";

export type ModelCapability = "tools" | "images" | "files";

/**
 * What a model is known to accept, for the model picker. Capabilities are
 * unknown unless reported, so an unknown one is left out rather than shown
 * as missing.
 */
export function modelCapabilities(
  model: Pick<PublicModelConfig, "toolCallingEnabled" | "capabilities">,
): ModelCapability[] {
  const caps = model.capabilities;
  const inputs = caps?.inputModalities ?? [];
  const list: ModelCapability[] = [];
  if (model.toolCallingEnabled && caps?.toolCalling !== false) list.push("tools");
  if (inputs.includes("image")) list.push("images");
  if (caps?.attachment || inputs.includes("file") || inputs.includes("pdf")) {
    list.push("files");
  }
  return list;
}
