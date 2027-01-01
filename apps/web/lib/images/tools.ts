import "server-only";
import { tool, type UIMessage } from "ai";
import { z } from "zod";
import {
  IMAGE_SIZES,
  IMAGE_QUALITIES,
  DEFAULT_IMAGE_OPTIONS,
  chosenImageModel,
  isGeneratedImage,
  isImageToolPart,
  type ImageGenerationOptions,
  type ImageGenerationOutput,
} from "@overtchat/shared";
import type { CompletedImageUsage } from "@/lib/db/chatTurns";
import {
  listImageModelConfigs,
  type ModelConfigRow,
} from "@/lib/db/modelConfigs";
import { connectionHeaders } from "@/lib/providers/server/request-headers";
import { readFetchedImage, storeFetchedImage } from "@/lib/db/uploads";
import {
  runImageProvider,
  type ImageConnection,
} from "@/lib/providers/server/image-generation";
import {
  estimateImageGenerationCost,
  PROVIDER_COST_SOURCE,
} from "@/lib/providers/server/model-cost";
import {
  customImageOptions,
  customImageSize,
  type CustomImageOptions,
} from "@/lib/model-config/image-options";

export const IMAGE_TOOL_PROMPT = `Image creation:
Use generate_image only when the user asks to create an image, and edit_image, when available, when they ask to change or combine existing images. If edit_image is unavailable, explain that the configured provider does not support editing. Never create extra images or automatically retry a failed generation. Each call produces one image.
Images are displayed directly in chat with download and edit controls. Do not embed duplicate markdown images. Use the exact image IDs supplied in the conversation when editing. Never invent image IDs. If the reference is ambiguous, ask which image to use.
The image model is separate from the conversational model. A text-only conversational model can still create and edit images using these tools.`;

export { getImageCapability } from "./capability";

function imageConnection(
  config: ModelConfigRow,
  chatId: string | undefined,
): ImageConnection {
  if (
    config.providerId !== "openai" &&
    config.providerId !== "google" &&
    config.providerId !== "openrouter" &&
    config.providerId !== "custom"
  ) {
    throw new Error(
      "Image generation is not configured. Ask an administrator to enable an image model in Settings → Models.",
    );
  }
  return {
    providerId: config.providerId,
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    headers: connectionHeaders({
      baseUrl: config.baseUrl,
      headers: config.headers,
      chatId,
    }),
    model: config.model,
    ...(config.providerId === "custom"
      ? { providerOptions: config.providerOptions }
      : {}),
  };
}

/** One image model as a turn's tools call it. */
interface ImageTarget {
  config: ModelConfigRow;
  connection: ImageConnection;
  /** Set for a custom backend, whose size and editing the administrator fixed. */
  customOptions?: CustomImageOptions;
}

function imageTarget(
  config: ModelConfigRow,
  chatId: string | undefined,
): ImageTarget {
  const connection = imageConnection(config, chatId);
  return {
    config,
    connection,
    ...(connection.providerId === "custom"
      ? { customOptions: customImageOptions(connection.providerOptions) }
      : {}),
  };
}

function canEdit(config: ModelConfigRow): boolean {
  return (
    config.providerId !== "custom" ||
    customImageOptions(config.providerOptions).supportsEditing
  );
}

function referencedImageIds(messages: UIMessage[]): Set<string> {
  const ids = new Set<string>();
  for (const message of messages)
    for (const part of message.parts) {
      if (part.type === "file" && part.mediaType.startsWith("image/")) {
        const match = /^\/api\/uploads\/([a-zA-Z0-9_-]+)$/.exec(part.url);
        if (match) ids.add(match[1]);
      }
      if (isImageToolPart(part) && Array.isArray(part.output?.images)) {
        for (const image of part.output.images)
          if (isGeneratedImage(image)) ids.add(image.id);
      }
    }
  return ids;
}

/** Keep references visible to tool-calling models, including ones without vision. */
export function withImageReferences(
  messages: UIMessage[],
  supportsImageInput: boolean,
): UIMessage[] {
  return messages.map((message) => {
    const references = message.parts.flatMap((part) => {
      if (part.type !== "file" || !part.mediaType.startsWith("image/"))
        return [];
      const match = /^\/api\/uploads\/([a-zA-Z0-9_-]+)$/.exec(part.url);
      return match
        ? [{ id: match[1], filename: part.filename ?? "image" }]
        : [];
    });
    if (!references.length) return message;
    return {
      ...message,
      parts: [
        ...message.parts.filter(
          (part) =>
            supportsImageInput ||
            part.type !== "file" ||
            !part.mediaType.startsWith("image/"),
        ),
        {
          type: "text" as const,
          text: `Attached image references (IDs for edit_image): ${JSON.stringify(references)}`,
        },
      ],
    };
  });
}

export function createImageTools({
  userId,
  chatId,
  messages,
  supportsImageInput,
  options,
  modelId,
  preferredModelId,
  onUsage,
}: {
  userId: string;
  /** The chat these tools run in, for the `{{CHAT_ID}}` header placeholder. */
  chatId?: string;
  messages: UIMessage[];
  supportsImageInput: boolean;
  options?: ImageGenerationOptions;
  /** The image model picked for the chat. One no longer offered is ignored. */
  modelId?: string;
  /** The image model the chat's model prefers, used when the chat picked none. */
  preferredModelId?: string | null;
  /** Reported once the provider returns, so a later failure cannot hide the charge. */
  onUsage?: (usage: CompletedImageUsage) => void;
}) {
  // Snapshot the models for this turn so configuration changes cannot expose
  // editing for one backend and execute against another.
  const configs = listImageModelConfigs();
  const chosen = chosenImageModel(configs, modelId, preferredModelId);
  // An edit runs on the chosen model when it can edit, else on the first
  // enabled one that can, the default before the rest.
  const editor =
    chosen && canEdit(chosen) ? chosen : configs.find(canEdit);
  const generation = chosen ? imageTarget(chosen, chatId) : undefined;
  const editing =
    editor === chosen
      ? generation
      : editor
        ? imageTarget(editor, chatId)
        : undefined;
  const allowedIds = referencedImageIds(messages);
  const generatedThisTurn = new Set<string>();
  let calls = 0;
  const fields = {
    prompt: z
      .string()
      .trim()
      .min(1)
      .max(32_000)
      .describe("Describe the desired image or the requested changes."),
    size: z.enum(IMAGE_SIZES).optional(),
    quality: z.enum(IMAGE_QUALITIES).optional(),
  };
  async function execute(
    target: ImageTarget | undefined,
    input: {
      prompt: string;
      image_ids?: string[];
      size?: ImageGenerationOptions["size"];
      quality?: ImageGenerationOptions["quality"];
    },
    toolCallId: string,
    signal?: AbortSignal,
  ): Promise<ImageGenerationOutput> {
    if (++calls > 4)
      throw new Error(
        "At most four image operations can run in one message. Send another message to continue.",
      );
    if (!target)
      throw new Error(
        "Image generation is not configured. Ask an administrator to enable an image model in Settings → Models.",
      );
    const { config, connection, customOptions } = target;
    const referenceImageIds = input.image_ids ?? [];
    if (
      referenceImageIds.length &&
      customOptions &&
      !customOptions.supportsEditing
    )
      throw new Error("This image provider does not support editing.");
    const references: Uint8Array[] = [];
    for (const id of referenceImageIds) {
      if (!allowedIds.has(id))
        throw new Error(
          "The reference image is not attached to this conversation.",
        );
      const image = await readFetchedImage(`/api/uploads/${id}`, userId);
      if (!image)
        throw new Error(
          "The reference image is unavailable. Attach it again before editing.",
        );
      references.push(image.data);
    }
    const size = customOptions
      ? "auto"
      : options?.size !== undefined && options.size !== "auto"
        ? options.size
        : (input.size ?? DEFAULT_IMAGE_OPTIONS.size);
    const quality =
      customOptions || connection.providerId === "google"
        ? "auto"
        : options?.quality !== undefined && options.quality !== "auto"
          ? options.quality
          : (input.quality ?? DEFAULT_IMAGE_OPTIONS.quality);
    const generated = await runImageProvider(
      connection,
      { prompt: input.prompt, references, size, quality },
      signal,
    );
    onUsage?.({
      toolCallId,
      occurredAt: new Date(),
      providerId: connection.providerId,
      model: connection.model,
      inputTokens: generated.usage?.inputTokens,
      outputTokens: generated.usage?.outputTokens,
      totalTokens: generated.usage?.totalTokens,
      ...(generated.reportedCost
        ? {
            costSource: PROVIDER_COST_SOURCE,
            ...generated.reportedCost,
            cacheReadCostNanoUsd: 0,
            cacheWriteCostNanoUsd: 0,
          }
        : (estimateImageGenerationCost({
            providerId: connection.providerId,
            model: connection.model,
            usage: generated.usage,
            pricing: config.pricing,
          }) ?? {})),
    });
    const filename = `generated-image.${generated.mediaType.split("/")[1].replace("jpeg", "jpg")}`;
    const { uploadUrl } = await storeFetchedImage({
      userId,
      filename,
      mediaType: generated.mediaType,
      data: generated.data,
    });
    const id = uploadUrl.split("/").at(-1)!;
    allowedIds.add(id);
    generatedThisTurn.add(id);
    return {
      images: [
        { id, url: uploadUrl, filename, mediaType: generated.mediaType },
      ],
      prompt: input.prompt,
      model: connection.model,
      size,
      quality,
      referenceImageIds,
      ...(customOptions
        ? {
            providerSize: customImageSize(customOptions, references.length > 0),
          }
        : {}),
      usage: generated.usage,
    };
  }
  const toModelOutput = async ({
    output,
  }: {
    output: ImageGenerationOutput;
  }) => {
    const images = Array.isArray(output?.images)
      ? output.images.filter(isGeneratedImage)
      : [];
    const content: Array<
      | { type: "text"; text: string }
      | {
          type: "file";
          mediaType: string;
          filename: string;
          data: { type: "data"; data: Uint8Array };
        }
    > = [
      {
        type: "text",
        text: JSON.stringify({
          images: images.map(({ id, filename }) => ({ id, filename })),
          prompt: output?.prompt,
          model: output?.model,
        }),
      },
    ];
    if (supportsImageInput)
      for (const image of images) {
        // Prior outputs retain IDs, without repeatedly charging for image context.
        if (!generatedThisTurn.has(image.id)) continue;
        const stored = await readFetchedImage(image.url, userId);
        if (stored)
          content.push({
            type: "file",
            mediaType: stored.mediaType,
            filename: stored.filename,
            data: { type: "data", data: stored.data },
          });
      }
    return { type: "content" as const, value: content };
  };
  const inputFields = (target: ImageTarget | undefined) =>
    target?.customOptions
      ? z.object(fields).omit({ size: true, quality: true })
      : z.object(fields);
  return {
    generate_image: tool<
      {
        prompt: string;
        size?: ImageGenerationOptions["size"];
        quality?: ImageGenerationOptions["quality"];
      },
      ImageGenerationOutput,
      Record<string, never>
    >({
      description:
        "Create one new image from a text prompt. Use only when the user requests an image. Results appear in chat.",
      inputSchema: inputFields(generation),
      execute: (input, { abortSignal, toolCallId }) =>
        execute(generation, input, toolCallId, abortSignal),
      toModelOutput,
    }),
    ...(editing || !generation
      ? {
          edit_image: tool<
            {
              prompt: string;
              image_ids: string[];
              size?: ImageGenerationOptions["size"];
              quality?: ImageGenerationOptions["quality"];
            },
            ImageGenerationOutput,
            Record<string, never>
          >({
            description:
              "Edit or combine attached or previously generated images. Use exact image IDs from the conversation. Produces one new image and preserves the originals.",
            inputSchema: inputFields(editing).extend({
              image_ids: z
                .array(z.string().regex(/^[a-zA-Z0-9_-]+$/))
                .min(1)
                .max(8),
            }),
            execute: (input, { abortSignal, toolCallId }) =>
              execute(editing, input, toolCallId, abortSignal),
            toModelOutput,
          }),
        }
      : {}),
  };
}
