import { auth } from "@/lib/auth/server";
import { toAdminModelConfig } from "@/lib/db/modelConfigs";
import { createModelRouter } from "@/lib/db/modelRouters";
import { ModelRouterInputSchema } from "@/lib/model-config/router";

/** Adds a router: an entry in the model list that picks a model for each turn. */
export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (session.user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  const parsed = ModelRouterInputSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }
  const result = createModelRouter(parsed.data);
  if (result.status !== "saved") {
    return Response.json(
      { error: result.status === "invalid" ? result.error : "Not found" },
      { status: 400 },
    );
  }
  return Response.json(
    { modelConfig: toAdminModelConfig(result.modelConfig) },
    { status: 201 },
  );
}
