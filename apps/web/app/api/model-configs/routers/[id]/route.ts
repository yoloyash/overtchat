import { auth } from "@/lib/auth/server";
import { toAdminModelConfig } from "@/lib/db/modelConfigs";
import { updateModelRouter } from "@/lib/db/modelRouters";
import { ModelRouterInputSchema } from "@/lib/model-config/router";

/** Saves a router's name, switch and routes. Deleting one deletes its model row. */
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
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
  const { id } = await params;
  const result = updateModelRouter(id, parsed.data);
  if (result.status === "not_found") {
    return new Response("Not found", { status: 404 });
  }
  if (result.status === "invalid") {
    return Response.json({ error: result.error }, { status: 400 });
  }
  return Response.json({
    modelConfig: toAdminModelConfig(result.modelConfig),
  });
}
