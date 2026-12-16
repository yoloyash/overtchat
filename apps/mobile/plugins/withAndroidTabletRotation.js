const { withMainActivity } = require("expo/config-plugins");

// `orientation` in app.json stays "portrait". That keeps iPhones in portrait,
// while iPads already rotate, and it keeps Android phones in portrait from
// the first frame of the launch screen. On Android the same setting locks
// tablets too, and Android 12L to 15 then show the app in a narrow portrait
// box when the tablet is turned. So the activity lifts the lock itself as it
// starts: a tablet or an unfolded foldable may rotate, a phone stays as it is.
//
// The test is the shortest side of the whole screen, which is the same in
// every rotation. The size of the app's own window is not: with a taskbar, a
// 600dp tablet's window is only 540dp tall in landscape.
const ROTATION_RULE = `
  // Added by plugins/withAndroidTabletRotation.js.
  // Phones stay in portrait. A screen at least 600dp on its shortest side,
  // Android's own line between phones and tablets, may rotate.
  private fun applyOrientationForScreenSize() {
    val shortestSideDp =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val bounds = windowManager.maximumWindowMetrics.bounds
        minOf(bounds.width(), bounds.height()) / resources.displayMetrics.density
      } else {
        resources.configuration.smallestScreenWidthDp.toFloat()
      }
    val wanted =
      if (shortestSideDp >= 600f) {
        android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
      } else {
        android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      }
    if (requestedOrientation != wanted) requestedOrientation = wanted
  }

  // A foldable changes screens while the app is open.
  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    applyOrientationForScreenSize()
  }
`;

const CLASS_START = /class MainActivity\s*:\s*ReactActivity\(\)\s*\{\n/;
const SUPER_ON_CREATE = /^([ \t]*)super\.onCreate\(/m;

/** Adds the rule to MainActivity.kt. A template it cannot place the rule in fails the build. */
function addRotationRule(source) {
  if (source.includes("applyOrientationForScreenSize")) return source;
  if (
    !CLASS_START.test(source) ||
    !SUPER_ON_CREATE.test(source) ||
    /fun onConfigurationChanged\(/.test(source) ||
    !/^import android\.os\.Build$/m.test(source)
  ) {
    throw new Error(
      "withAndroidTabletRotation: MainActivity.kt no longer has the shape this plugin edits. Update plugins/withAndroidTabletRotation.js.",
    );
  }
  return source
    .replace(
      SUPER_ON_CREATE,
      (line, indent) => `${indent}applyOrientationForScreenSize()\n${line}`,
    )
    .replace(CLASS_START, (line) => `${line}${ROTATION_RULE}\n`);
}

function withAndroidTabletRotation(config) {
  return withMainActivity(config, (next) => {
    if (next.modResults.language !== "kt") {
      throw new Error("withAndroidTabletRotation: MainActivity is not Kotlin.");
    }
    next.modResults.contents = addRotationRule(next.modResults.contents);
    return next;
  });
}

module.exports = withAndroidTabletRotation;
module.exports.addRotationRule = addRotationRule;
