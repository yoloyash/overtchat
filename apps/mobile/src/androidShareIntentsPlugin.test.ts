import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { addShareRules } = require("../plugins/withAndroidShareIntents.js") as {
  addShareRules: (source: string) => string;
};
const { addRotationRule } = require("../plugins/withAndroidTabletRotation.js") as {
  addRotationRule: (source: string) => string;
};

// The parts of Expo's MainActivity.kt template the plugin relies on.
const MAIN_ACTIVITY = `package com.overtchat.mobile

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"
}
`;

describe("the Android share intents plugin", () => {
  it("settles the launch intent before the activity is created", () => {
    const patched = addShareRules(MAIN_ACTIVITY);
    expect(patched).toContain(
      "    dropReplayedShare(savedInstanceState)\n    readSharedTextFileAsFile(intent)\n    super.onCreate(null)",
    );
    expect(patched).toContain("private fun dropReplayedShare(");
    expect(patched).toContain("Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY");
    expect(patched).toContain("import android.content.Intent\nimport android.os.Bundle");
  });

  it("settles a share that reaches the running app", () => {
    const patched = addShareRules(MAIN_ACTIVITY);
    expect(patched).toContain(
      "  override fun onNewIntent(intent: Intent) {\n    readSharedTextFileAsFile(intent)\n    super.onNewIntent(intent)",
    );
  });

  it("changes nothing the second time", () => {
    const patched = addShareRules(MAIN_ACTIVITY);
    expect(addShareRules(patched)).toBe(patched);
  });

  it("works with the tablet rotation plugin in either order", () => {
    for (const patched of [
      addShareRules(addRotationRule(MAIN_ACTIVITY)),
      addRotationRule(addShareRules(MAIN_ACTIVITY)),
    ]) {
      expect(patched).toContain("dropReplayedShare(savedInstanceState)");
      expect(patched).toContain("    applyOrientationForScreenSize()\n");
      expect(patched.match(/import android\.content\.Intent/g)).toHaveLength(1);
    }
  });

  it("fails the build when the template has changed shape", () => {
    expect(() =>
      addShareRules(MAIN_ACTIVITY.replace("super.onCreate(null)", "")),
    ).toThrow(/MainActivity\.kt/);
    expect(() =>
      addShareRules(
        MAIN_ACTIVITY.replace(
          "  override fun getMainComponentName",
          "  override fun onNewIntent(intent: android.content.Intent) {}\n\n  override fun getMainComponentName",
        ),
      ),
    ).toThrow(/MainActivity\.kt/);
  });
});
