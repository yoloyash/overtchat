import { auth } from "@/lib/auth/server";
import { roleAssignmentIds } from "@/lib/db/modelRoleAssignments";
import { MODEL_ROLES } from "@/lib/model-config/roles";

/**
 * Every role and the model it points at, or null for a role nobody assigned.
 * Administrators read this to show and change the assignments.
 */
export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (session.user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  const assigned = roleAssignmentIds();
  return Response.json({
    roles: MODEL_ROLES.map((role) => ({
      role: role.id,
      kind: role.kind,
      modelConfigId: assigned[role.id] ?? null,
    })),
  });
}
