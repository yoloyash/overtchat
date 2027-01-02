import { auth } from "@/lib/auth/server";
import {
  createModelConfig,
  listModelConfigs,
  toAdminModelConfig,
  type ModelConfigRow,
} from "@/lib/db/modelConfigs";
import { adminModelConfigForClient } from "@/lib/model-config/legacy-clients";
import { routerModelIds } from "@/lib/model-config/router";
import {
  ModelConfigSchema,
  connectionForValidation,
  type PublicModelConfig,
} from "@/lib/model-config/schema";
import { getProvider, modelIconForModel } from "@/lib/providers/catalog";
import { isProviderConfigurationError } from "@/lib/providers/server/errors";
import {
  resolveModelCapabilities,
  resolveModelContextWindow,
} from "@/lib/providers/server/model-catalog";
import { createConfiguredLanguageModel } from "@/lib/providers/server/registry";

function toPublic(row: ModelConfigRow): PublicModelConfig {
  const provider = getProvider(row.providerId);
  return {
    id: row.id,
    label: row.label,
    displayProvider: provider.label,
    providerIconId: provider.iconId ?? undefined,
    modelIconId: modelIconForModel(row.model) ?? undefined,
    model: row.model,
    contextWindow: resolveModelContextWindow(
      row.contextWindow,
      row.discoveredContextWindow,
      row.providerId,
      row.model,
    ),
    capabilities: resolveModelCapabilities(
      row.discoveredCapabilities,
      row.providerId,
      row.model,
      row.reasoningOverride,
    ),
    hasProviderOptions:
      !!row.providerOptions && Object.keys(row.providerOptions).length > 0,
    toolCallingEnabled: row.toolCallingEnabled,
    ...(row.imageModelId ? { imageModelId: row.imageModelId } : {}),
  };
}

/**
 * A router as the picker lists it: an entry like any model. It offers tools
 * when a model behind it does, and no thinking levels, which belong to one
 * model.
 */
function toPublicRouter(
  row: ModelConfigRow,
  rows: ModelConfigRow[],
): PublicModelConfig {
  const ids = new Set(row.router ? routerModelIds(row.router) : []);
  return {
    id: row.id,
    label: row.label,
    displayProvider: "Router",
    model: row.model,
    hasProviderOptions: false,
    toolCallingEnabled: rows.some(
      (model) => ids.has(model.id) && model.toolCallingEnabled,
    ),
    isRouter: true,
  };
}

export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session)
    return new Response("Unauthorized", { status: 401 });

  const url = new URL(req.url);
  const wantAdmin = url.searchParams.get("admin") === "1";
  const rows = await listModelConfigs();

  if (wantAdmin) {
    if (session.user.role !== "admin") {
      return new Response("Forbidden", { status: 403 });
    }
    // A client that edits models as connections would show a router as a
    // broken one, so routers go only to a client that asks for them.
    const wantRouters = url.searchParams.get("routers") === "1";
    return Response.json({
      modelConfigs: rows
        .filter((row) => wantRouters || !row.router)
        .map((row) => adminModelConfigForClient(req, toAdminModelConfig(row))),
    });
  }
  return Response.json({
    modelConfigs: rows
      .filter((r) => r.enabled && r.modelType !== "image")
      .map((row) => (row.router ? toPublicRouter(row, rows) : toPublic(row))),
  });
}

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (session.user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ModelConfigSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }
  try {
    if (parsed.data.modelType !== "image")
      createConfiguredLanguageModel(connectionForValidation(parsed.data));
  } catch (error) {
    if (!isProviderConfigurationError(error)) throw error;
    return Response.json({ error: error.message }, { status: 400 });
  }
  const row = await createModelConfig(parsed.data);
  return Response.json(
    { modelConfig: adminModelConfigForClient(req, toAdminModelConfig(row)) },
    { status: 201 },
  );
}
