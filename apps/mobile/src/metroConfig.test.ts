import { createRequire } from "node:module";
import { expect, it } from "vitest";

type TransformOptions = {
  transform: {
    experimentalImportSupport?: boolean;
    inlineRequires: { blockList: object };
  };
};
const config = createRequire(import.meta.url)("../metro.config.js") as {
  transformer: {
    getTransformOptions: (
      entries: string[],
      options: { dev: boolean; platform: string },
      dependencies: () => Promise<string[]>,
    ) => Promise<TransformOptions>;
  };
};

it("puts off this repository's modules and leaves libraries as published", async () => {
  const { transform } = await config.transformer.getTransformOptions(
    [],
    { dev: false, platform: "android" },
    async () => [],
  );
  // Metro inlines a file's requires unless `file in blockList`.
  const kept = (file: string) => file in transform.inlineRequires.blockList;
  expect(kept("/repo/node_modules/react-native-gesture-handler/src/index.ts")).toBe(true);
  expect(kept("/repo/apps/mobile/node_modules/expo-sqlite/build/index.js")).toBe(true);
  expect(kept("/repo/apps/mobile/src/app/_layout.tsx")).toBe(false);
  expect(kept("/repo/packages/shared/src/i18n/i18n.ts")).toBe(false);
  // Expo's own choices for the transform stay as they were.
  expect(transform.experimentalImportSupport).toBe(true);
});
