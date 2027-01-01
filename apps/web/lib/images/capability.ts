import "server-only";
import type { ImageCapability, ImageModelOption } from "@overtchat/shared";
import {
  listImageModelConfigs,
  type ModelConfigRow,
} from "@/lib/db/modelConfigs";
import { customImageOptions } from "@/lib/model-config/image-options";

/** What a client needs to offer one image model. */
export function imageModelOption(config: ModelConfigRow): ImageModelOption {
  const custom =
    config.providerId === "custom"
      ? customImageOptions(config.providerOptions)
      : undefined;
  return {
    id: config.id,
    label: config.label,
    model: config.model,
    supportsQuality:
      config.providerId === "openai" || config.providerId === "openrouter",
    ...(custom ? { configuredSize: custom.size } : {}),
    supportsEditing: custom ? custom.supportsEditing : true,
  };
}

export function getImageCapability(): ImageCapability {
  const models = listImageModelConfigs().map(imageModelOption);
  const primary = models[0];
  return {
    available: Boolean(primary),
    model: primary?.model ?? null,
    supportsQuality: primary?.supportsQuality ?? false,
    // An edit runs on whichever enabled model can do it, so a client without
    // the list is told editing is off only when none can.
    ...(primary?.configuredSize !== undefined
      ? {
          configuredSize: primary.configuredSize,
          supportsEditing: models.some((model) => model.supportsEditing),
        }
      : {}),
    models,
  };
}
