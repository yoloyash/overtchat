import { auth } from "@/lib/auth/server";
import { listServerCapabilities } from "@/lib/db/serverCapabilities";
import { getImageCapability } from "@/lib/images/capability";
import { getCodeExecutionCapability } from "@/lib/sandbox/client";
import { getVoiceCapability } from "@/lib/voice/capability";

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  const configuredCapabilities = listServerCapabilities();
  return Response.json({
    capabilities: {
      ...Object.fromEntries(
        configuredCapabilities.map((capability) => [
          capability.id,
          {
            provider: capability.provider,
            available: capability.provider !== "disabled",
            bundledInstalled: capability.bundledInstalled,
          },
        ]),
      ),
      chatPinning: true,
      chatMarkdownExport: true,
      chatForking: true,
      chatMcpServers: true,
      // A chat can follow the router: the model picker offers Auto, and the
      // server decides a tier per turn from the user's routing settings.
      autoRouting: true,
      scheduledTasks: true,
      images: getImageCapability(),
      voice: getVoiceCapability(),
      codeExecution: await getCodeExecutionCapability(),
    },
  });
}
