const { withMainActivity } = require("expo/config-plugins");

// expo-sharing hands the app whatever share intent the activity holds. A share
// that started the app stays the launch intent of its task, and Android hands
// it over again each time it recreates the activity, as it does when the app
// is reopened after being ended in the background. Left alone, the same files
// would open in a new chat on every such return, so the activity drops a
// share that comes back this way before expo-sharing looks at it.
const SHARE_RULES = `
  // Added by plugins/withAndroidShareIntents.js.
  // Only the first delivery of a share is a share: one that comes back with a
  // restored or reopened activity is replaced by an ordinary launch.
  private fun dropReplayedShare(savedInstanceState: Bundle?) {
    val launch = intent ?: return
    if (launch.action != Intent.ACTION_SEND && launch.action != Intent.ACTION_SEND_MULTIPLE) return
    val replayed =
      savedInstanceState != null ||
        (launch.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
    if (replayed) {
      setIntent(
        Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(packageName)
      )
    }
  }
`;

const CLASS_START = /class MainActivity\s*:\s*ReactActivity\(\)\s*\{\n/;
const SUPER_ON_CREATE = /^([ \t]*)super\.onCreate\(/m;
const BUNDLE_IMPORT = /^import android\.os\.Bundle$/m;

/** Adds the rule to MainActivity.kt. A template it cannot place it in fails the build. */
function addShareRules(source) {
  if (source.includes("dropReplayedShare")) return source;
  if (
    !CLASS_START.test(source) ||
    !SUPER_ON_CREATE.test(source) ||
    !BUNDLE_IMPORT.test(source) ||
    !/fun onCreate\(savedInstanceState: Bundle\?\)/.test(source)
  ) {
    throw new Error(
      "withAndroidShareIntents: MainActivity.kt no longer has the shape this plugin edits. Update plugins/withAndroidShareIntents.js.",
    );
  }
  const withImport = /^import android\.content\.Intent$/m.test(source)
    ? source
    : source.replace(BUNDLE_IMPORT, (line) => `import android.content.Intent\n${line}`);
  return withImport
    .replace(
      SUPER_ON_CREATE,
      (line, indent) =>
        `${indent}dropReplayedShare(savedInstanceState)\n${line}`,
    )
    .replace(CLASS_START, (line) => `${line}${SHARE_RULES}\n`);
}

function withAndroidShareIntents(config) {
  return withMainActivity(config, (next) => {
    if (next.modResults.language !== "kt") {
      throw new Error("withAndroidShareIntents: MainActivity is not Kotlin.");
    }
    next.modResults.contents = addShareRules(next.modResults.contents);
    return next;
  });
}

module.exports = withAndroidShareIntents;
module.exports.addShareRules = addShareRules;
