import { z } from "zod";
import { auth } from "@/lib/auth/server";
import {
  RoutingSettingsSchema,
  routingConfigured,
  routingMissingParts,
} from "@overtchat/shared";
import {
  getRoutingSettings,
  setRoutingSettings,
  routingSettingsEpoch,
} from "@/lib/chat/routing/settings";

/**
 * The current user's Auto routing settings. Administrators configure them in
 * Settings → Models → Routing; the router reads the same row on every Auto turn.
 */
export async function GET(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (session.user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  const settings = getRoutingSettings(session.user.id);
  return Response.json({
    settings,
    configured: routingConfigured(settings),
    missingParts: routingMissingParts(settings),
    epoch: routingSettingsEpoch(),
  });
}

const SettingsBody = z.object({ settings: z.unknown() });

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
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  const parsed = SettingsBody.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Expected { settings }." }, { status: 400 });
  }

  const settings = RoutingSettingsSchema.safeParse(parsed.data.settings);
  if (!settings.success) {
    return Response.json(
      { error: "Routing settings did not match the expected shape." },
      { status: 400 },
    );
  }
  const errors = setRoutingSettings(session.user.id, settings.data);
  if (errors) {
    return Response.json({ error: "Some models cannot be used.", errors }, { status: 400 });
  }
  return Response.json({
    settings: settings.data,
    configured: routingConfigured(settings.data),
    missingParts: routingMissingParts(settings.data),
    epoch: routingSettingsEpoch(),
  });
}
