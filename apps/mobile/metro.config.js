// Sentry-aware Metro config. getSentryExpoConfig wraps the default
// Expo metro config so source maps are emitted in the format Sentry's
// EAS build hook expects.
// https://docs.sentry.io/platforms/react-native/manual-setup/expo/

const path = require("node:path");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

const config = getSentryExpoConfig(__dirname);
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // The realtime SDK exposes browser and Node shims. Native supplies its own
  // WebSocket/audio; select the web-safe shims instead of Node's ws/crypto.
  const scoped = moduleName.startsWith("@openai/agents")
    ? { ...context, unstable_conditionNames: ["browser", "import"] }
    : context;
  return resolveRequest
    ? resolveRequest(scoped, moduleName, platform)
    : scoped.resolveRequest(scoped, moduleName, platform);
};

// A module of this repository is evaluated when the code that uses it first
// runs, not when the bundle loads, so a cold start evaluates what the first
// screen needs instead of every screen in the app. An `import "x"` with no
// names stays where it is, in order, which is how the root layout loads its
// polyfills first. Libraries keep loading as they were published: some set
// themselves up as they are imported, and the gesture library's root view
// crashed at launch when that was put off.
const inlineRequires = {
  // Metro asks `path in blockList` for each file it transforms.
  blockList: new Proxy(
    {},
    {
      has: (_target, file) =>
        typeof file === "string" &&
        file.includes(`${path.sep}node_modules${path.sep}`),
    },
  ),
};
const getTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (...args) => {
  const options = await getTransformOptions(...args);
  return { ...options, transform: { ...options.transform, inlineRequires } };
};
module.exports = config;
