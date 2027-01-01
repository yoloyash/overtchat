import { z } from "zod";
import { auth } from "@/lib/auth/server";
import {
  setDefaultImageModelConfig,
  toAdminModelConfig,
} from "@/lib/db/modelConfigs";
import { adminModelConfigForClient } from "@/lib/model-config/legacy-clients";

const DefaultImageModelSchema = z.object({
  modelConfigId: z.string().trim().min(1),
});

export async function PUT(req: Request) {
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

  const parsed = DefaultImageModelSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }

  const result = setDefaultImageModelConfig(parsed.data.modelConfigId);
  if (result.status === "not_found") {
    return Response.json({ error: "Image model not found" }, { status: 404 });
  }
  if (result.status === "disabled") {
    return Response.json(
      { error: "Enable this image model before making it the default" },
      { status: 400 },
    );
  }

  return Response.json({
    imageDefault: adminModelConfigForClient(
      req,
      toAdminModelConfig(result.modelConfig),
    ),
  });
}
