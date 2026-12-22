import type { ProjectColorId, ProjectIconId } from "@overtchat/shared";
import { auth } from "@/lib/auth/server";
import {
  createProject,
  invalidProjectAppearance,
  listProjects,
  toProjectListItem,
} from "@/lib/db/projects";

type PostBody = {
  name?: string;
  instructions?: string | null;
  icon?: unknown;
  color?: unknown;
};

export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });

  const rows = await listProjects(session.user.id);
  return Response.json({ projects: rows.map(toProjectListItem) });
}

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });

  const body = (await req.json()) as PostBody;
  if (!body.name?.trim()) {
    return Response.json({ error: "name required" }, { status: 400 });
  }
  const appearance = invalidProjectAppearance(body);
  if (appearance) return Response.json({ error: appearance }, { status: 400 });
  const row = await createProject(session.user.id, {
    name: body.name,
    instructions: body.instructions ?? null,
    icon: body.icon as ProjectIconId | null | undefined,
    color: body.color as ProjectColorId | null | undefined,
  });
  return Response.json({ project: toProjectListItem(row) }, { status: 201 });
}
