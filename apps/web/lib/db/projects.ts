import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { ROUTER_MODEL_CONFIG_ID } from "@overtchat/shared";
import { ensureRouterModelConfig } from "@/lib/db/modelConfigs";
import { isSelectableChatModel } from "@/lib/db/modelPreferences";
import { chats, projects, scheduledTasks } from "@/lib/db/schema";
import type { ProjectListItem } from "@/lib/queries/projects";

export type ProjectRow = typeof projects.$inferSelect;

export function toProjectListItem(row: ProjectRow): ProjectListItem {
  return {
    id: row.id,
    name: row.name,
    instructions: row.instructions,
    defaultModelId: row.defaultModelConfigId,
    updatedAt: row.updatedAt.getTime(),
  };
}

export async function listProjects(userId: string): Promise<ProjectRow[]> {
  return db
    .select()
    .from(projects)
    .where(eq(projects.userId, userId))
    .orderBy(desc(projects.updatedAt));
}

export async function getProject(
  id: string,
  userId: string,
): Promise<ProjectRow | null> {
  const [row] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.userId, userId)))
    .limit(1);
  return row ?? null;
}

function normalizeInstructions(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export async function createProject(
  userId: string,
  input: { name: string; instructions?: string | null },
): Promise<ProjectRow> {
  const name = input.name.trim().slice(0, 120);
  if (!name) throw new Error("name required");
  const [row] = await db
    .insert(projects)
    .values({
      id: crypto.randomUUID(),
      userId,
      name,
      instructions: normalizeInstructions(input.instructions),
    })
    .returning();
  return row;
}

/**
 * Null when the project is missing or the name is blank;
 * "model-unavailable" when the default model is not an enabled chat model.
 */
export async function updateProject(
  id: string,
  userId: string,
  input: {
    name?: string;
    instructions?: string | null;
    defaultModelId?: string | null;
  },
): Promise<ProjectRow | null | "model-unavailable"> {
  const patch: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) {
    const name = input.name.trim().slice(0, 120);
    if (!name) return null;
    patch.name = name;
  }
  if (input.instructions !== undefined) {
    patch.instructions = normalizeInstructions(input.instructions);
  }
  return db.transaction((tx) => {
    if (input.defaultModelId !== undefined) {
      if (input.defaultModelId === ROUTER_MODEL_CONFIG_ID) {
        ensureRouterModelConfig(tx);
      }
      if (
        input.defaultModelId !== null &&
        !isSelectableChatModel(tx, input.defaultModelId)
      ) {
        return "model-unavailable";
      }
      patch.defaultModelConfigId = input.defaultModelId;
    }
    return (
      tx
        .update(projects)
        .set(patch)
        .where(and(eq(projects.id, id), eq(projects.userId, userId)))
        .returning()
        .get() ?? null
    );
  });
}

/** Why a task stopped when the project it ran in was deleted. */
export const PROJECT_DELETED_PAUSE =
  "The project this task ran in was deleted. Turn it back on to run it without a project.";

export async function deleteProject(id: string, userId: string): Promise<void> {
  db.transaction((tx) => {
    const owned = tx
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, userId)))
      .get();
    if (!owned) return;
    // A scheduled task that ran here would otherwise go on without the
    // project's instructions and files, and nobody would be told.
    tx.update(scheduledTasks)
      .set({
        enabled: false,
        nextRunAt: null,
        pausedReason: PROJECT_DELETED_PAUSE,
        updatedAt: new Date(),
      })
      .where(eq(scheduledTasks.projectId, id))
      .run();
    tx.delete(projects).where(eq(projects.id, id)).run();
  });
}

/**
 * Sets chats.project_id on a chat the caller owns. If projectId is non-null,
 * also verifies that project belongs to the caller. Returns true on success.
 */
export async function moveChatToProject(
  chatId: string,
  userId: string,
  projectId: string | null,
): Promise<boolean> {
  if (projectId !== null) {
    const project = await getProject(projectId, userId);
    if (!project) return false;
  }
  const res = await db
    .update(chats)
    .set({ projectId, updatedAt: new Date() })
    .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
    .returning({ id: chats.id });
  return res.length > 0;
}
