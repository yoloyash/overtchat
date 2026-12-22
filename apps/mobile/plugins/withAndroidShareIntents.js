const { withMainActivity } = require("expo/config-plugins");

// expo-sharing hands the app whatever share intent the activity holds. Two
// things about those intents have to be settled before it looks at them, so
// the activity does both itself:
//
// - A share that started the app stays the launch intent of its task, and
//   Android hands it over again each time it recreates the activity, as it
//   does when the app is reopened after being ended in the background. Left
//   alone, the same files would open in a new chat on every such return.
// - A file manager shares a .txt file as text/plain with the file as a stream
//   and no text. expo-sharing reads text/plain as text only and finds nothing.
//   Typed text/*, the same intent is read as a file. expo-sharing reads both
//   from SDK 59, where this half can go.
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

  // A text file shared as text/plain carries a stream and no text.
  private fun readSharedTextFileAsFile(share: Intent?) {
    if (share?.action != Intent.ACTION_SEND || share.type != "text/plain") return
    if (!share.hasExtra(Intent.EXTRA_STREAM)) return
    if (!share.getCharSequenceExtra(Intent.EXTRA_TEXT).isNullOrBlank()) return
    share.setType("text/*")
  }

  override fun onNewIntent(intent: Intent) {
    readSharedTextFileAsFile(intent)
    super.onNewIntent(intent)
  }
`;

const CLASS_START = /class MainActivity\s*:\s*ReactActivity\(\)\s*\{\n/;
const SUPER_ON_CREATE = /^([ \t]*)super\.onCreate\(/m;
const BUNDLE_IMPORT = /^import android\.os\.Bundle$/m;

/** Adds the rules to MainActivity.kt. A template it cannot place them in fails the build. */
function addShareRules(source) {
  if (source.includes("dropReplayedShare")) return source;
  if (
    !CLASS_START.test(source) ||
    !SUPER_ON_CREATE.test(source) ||
    !BUNDLE_IMPORT.test(source) ||
    !/fun onCreate\(savedInstanceState: Bundle\?\)/.test(source) ||
    /fun onNewIntent\(/.test(source)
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
        `${indent}dropReplayedShare(savedInstanceState)\n${indent}readSharedTextFileAsFile(intent)\n${line}`,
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
