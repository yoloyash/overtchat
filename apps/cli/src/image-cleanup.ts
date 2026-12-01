import {
  APP_IMAGE,
  SANDBOX_IMAGES,
  STT_IMAGES,
  VOICE_IMAGE,
} from "./constants.js";
import { runDocker, type DockerCommand } from "./docker.js";
import { components } from "./management.js";
import type { InstallationConfig } from "./types.js";

// Only OvertChat publishes to these, so every local tag came from an
// installation. Redis, SearXNG and the other shared images are never listed:
// the operator may run their own copies.
const OVERTCHAT_REPOSITORIES: readonly string[] = [
  APP_IMAGE,
  VOICE_IMAGE,
  ...Object.values(SANDBOX_IMAGES),
  ...Object.values(STT_IMAGES),
];

// Built from a worktree by `setup --development`; they cannot be pulled again.
const DEVELOPMENT_IMAGES: readonly string[] = [
  "overtchat-app:setup-dev",
  "overtchat-voice:setup-dev",
];

const LIST_TIMEOUT_MS = 30_000;
const REMOVE_TIMEOUT_MS = 120_000;

/** The images the selected services of this configuration run. */
export function installationImages(config: InstallationConfig): string[] {
  return components(config).flatMap((component) =>
    component.image ? [component.image] : [],
  );
}

async function overtchatImageTags(docker: DockerCommand): Promise<string[]> {
  const listed = await runDocker(
    docker,
    [
      "image",
      "ls",
      "--format",
      "{{.Repository}}:{{.Tag}}",
      ...OVERTCHAT_REPOSITORIES.flatMap((repository) => [
        "--filter",
        `reference=${repository}`,
      ]),
    ],
    { timeoutMs: LIST_TIMEOUT_MS },
  );
  if (listed.exitCode !== 0) return [];
  return listed.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((image) => {
      const separator = image.lastIndexOf(":");
      return (
        OVERTCHAT_REPOSITORIES.includes(image.slice(0, separator)) &&
        image.slice(separator + 1) !== "<none>"
      );
    });
}

/**
 * Removes the images an update or a changed selection left behind: every other
 * local version of OvertChat's own images, and the exact images the previous
 * configuration ran. Call it only once the new stack is healthy.
 *
 * Removal is never forced, so Docker keeps any image a container still uses,
 * including one that belongs to another installation. Nothing here can fail
 * the caller. Returns the images that were removed.
 */
export async function removeUnusedImages(
  docker: DockerCommand,
  config: InstallationConfig,
  previousImages: readonly string[] = [],
): Promise<string[]> {
  // A development installation runs local builds beside the published images
  // its tests pull; leave those alone.
  if (
    DEVELOPMENT_IMAGES.includes(config.appImage) ||
    DEVELOPMENT_IMAGES.includes(config.voiceImage)
  ) {
    return [];
  }
  const keep = new Set([...installationImages(config), ...DEVELOPMENT_IMAGES]);
  const removed: string[] = [];
  try {
    const candidates = new Set([
      ...previousImages,
      ...(await overtchatImageTags(docker)),
    ]);
    for (const image of candidates) {
      if (keep.has(image)) continue;
      const removal = await runDocker(docker, ["image", "rm", image], {
        timeoutMs: REMOVE_TIMEOUT_MS,
      });
      if (removal.exitCode === 0) removed.push(image);
    }
  } catch {
    // Docker became unavailable; the next setup or update retries.
  }
  return removed;
}
