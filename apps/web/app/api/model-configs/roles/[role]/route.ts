import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { toAdminModelConfig } from "@/lib/db/modelConfigs";
import { setRoleModelConfig } from "@/lib/db/modelRoleAssignments";
import { adminModelConfigForClient } from "@/lib/model-config/legacy-clients";
import { modelRoleDefinition } from "@/lib/model-config/roles";

const RoleSelectionSchema = z.object({
  modelConfigId: z.string().trim().min(1).nullable(),
});

async function requireAdmin(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (session.user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }
  return null;
}

/**
 * Points a role at a model, or clears it with a null id. The role comes from
 * the code-level registry: an id this server does not know is a 404, not a
 * new role.
 */
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ role: string }> },
) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  const { role } = await params;
  if (!modelRoleDefinition(role)) {
    return Response.json({ error: "Unknown role" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = RoleSelectionSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }

  const result = setRoleModelConfig(role, parsed.data.modelConfigId);
  if (result.status === "unknown_role") {
    return Response.json({ error: "Unknown role" }, { status: 404 });
  }
  if (result.status === "not_found") {
    return Response.json({ error: "Model config not found" }, { status: 404 });
  }
  if (result.status === "per_user") {
    return Response.json(
      { error: "A model with per-user credentials can't serve this role" },
      { status: 400 },
    );
  }

  return Response.json({
    role,
    modelConfig: result.modelConfig
      ? adminModelConfigForClient(req, toAdminModelConfig(result.modelConfig))
      : null,
  });
}
