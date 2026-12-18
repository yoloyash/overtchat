import { auth } from "@/lib/auth/server";
import {
  deleteModelConfig,
  getModelConfig,
  toAdminModelConfig,
  updateModelConfig,
} from "@/lib/db/modelConfigs";
import {
  adminModelConfigForClient,
  restoreNewerProvider,
} from "@/lib/model-config/legacy-clients";
import {
  ModelConfigSchema,
  connectionForValidation,
} from "@/lib/model-config/schema";
import { isProviderConfigurationError } from "@/lib/providers/server/errors";
import { createConfiguredLanguageModel } from "@/lib/providers/server/registry";

async function requireAdmin(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return { error: new Response("Unauthorized", { status: 401 }) };
  if (session.user.role !== "admin") {
    return { error: new Response("Forbidden", { status: 403 }) };
  }
  return { session };
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(req);
  if (guard.error) return guard.error;

  const { id } = await params;
  const existing = await getModelConfig(id);
  if (!existing) return new Response("Not found", { status: 404 });
  if (existing.isRouter) {
    return Response.json(
      { error: "The Auto router entry is managed by routing settings and cannot be edited." },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // An omitted scope keeps the stored one, so the list's enable toggle and
  // clients that predate per-user credentials never reset a model to shared.
  const parsed = ModelConfigSchema.safeParse(
    body && typeof body === "object" && !("credentialScope" in body)
      ? { ...body, credentialScope: existing.credentialScope }
      : body,
  );
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }
  const restored = restoreNewerProvider(req, parsed.data, existing);
  // Headers a client did not send stay with the provider they were entered
  // for; they may be credentials and must not follow the model to another.
  const input =
    restored.headers === undefined && restored.providerId !== existing.providerId
      ? { ...restored, headers: null }
      : restored;
  try {
    if (input.modelType !== "image")
      createConfiguredLanguageModel(connectionForValidation(input));
  } catch (error) {
    if (!isProviderConfigurationError(error)) throw error;
    return Response.json({ error: error.message }, { status: 400 });
  }
  const row = await updateModelConfig(id, input);
  if (!row) return new Response("Not found", { status: 404 });
  return Response.json({
    modelConfig: adminModelConfigForClient(req, toAdminModelConfig(row)),
  });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin(req);
  if (guard.error) return guard.error;

  const { id } = await params;
  const existing = await getModelConfig(id);
  if (existing?.isRouter) {
    return Response.json(
      { error: "The Auto router entry is managed by routing settings and cannot be deleted." },
      { status: 400 },
    );
  }
  await deleteModelConfig(id);
  return new Response(null, { status: 204 });
}
