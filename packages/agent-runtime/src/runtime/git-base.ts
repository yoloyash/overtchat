// Chooses the branch a workspace's work is compared against, and the commit
// that comparison starts from. Shared by the status inspection and the files
// script, which run Git differently: each passes `gitText(args)`, returning
// the command's trimmed output, or null when Git exits with an error. The
// function may be synchronous or return a promise.
//
// The base is, in order:
//   1. the ref a worktree OvertChat created was started from;
//   2. the remote's default branch: origin's, else the only remote's, else
//      upstream's, else the first by name;
//   3. a conventionally named branch (main, master, trunk, develop): the
//      branch its local copy tracks, else origin's copy, else the local one;
//   4. the repository's only local branch.
// A comparison always starts at the merge base with that ref, so commits the
// base gained since the branch left it never count as the branch's work.
export const AGENT_WORKSPACE_BASE_FILE = "overtchat-worktree.json";

export const AGENT_WORKSPACE_GIT_BASE = `
const BASE_FILE = ${JSON.stringify(AGENT_WORKSPACE_BASE_FILE)};
const CONVENTIONAL_BASES = ["main", "master", "trunk", "develop"];

function baseDisplayName(ref) {
  if (ref.startsWith("refs/heads/")) return ref.slice(11);
  if (ref.startsWith("refs/remotes/origin/")) return ref.slice(20);
  if (ref.startsWith("refs/remotes/")) return ref.slice(13);
  return ref;
}

async function storedBaseRef(gitText) {
  const gitDir = await gitText(["rev-parse", "--absolute-git-dir"]);
  if (!gitDir) return null;
  try {
    const stored = JSON.parse(
      require("node:fs").readFileSync(require("node:path").join(gitDir, BASE_FILE), "utf8"),
    );
    return stored && typeof stored.baseRef === "string" && stored.baseRef.startsWith("refs/")
      ? stored.baseRef
      : null;
  } catch {
    return null;
  }
}

async function defaultBaseRef(gitText) {
  const lines = async (args) =>
    ((await gitText(args)) || "").split(/\\r?\\n/).filter(Boolean).map((line) => line.split(" "));

  // "refs/remotes/<remote>/HEAD refs/remotes/<remote>/<branch>"
  const heads = (await lines([
    "for-each-ref", "--format=%(refname) %(symref)", "refs/remotes/*/HEAD",
  ])).filter((fields) => fields[1]);
  if (heads.length > 0) {
    const remote = (fields) => fields[0].slice(13, -5);
    const chosen =
      heads.find((fields) => remote(fields) === "origin") ||
      (heads.length === 1 ? heads[0] : null) ||
      heads.find((fields) => remote(fields) === "upstream") ||
      heads.slice().sort((left, right) => (left[0] < right[0] ? -1 : 1))[0];
    return chosen[1];
  }

  // "refs/heads/<name> <upstream>" and "refs/remotes/origin/<name> "
  const conventional = await lines([
    "for-each-ref", "--format=%(refname) %(upstream)",
    ...CONVENTIONAL_BASES.map((name) => "refs/heads/" + name),
    ...CONVENTIONAL_BASES.map((name) => "refs/remotes/origin/" + name),
  ]);
  const found = new Map(conventional.map((fields) => [fields[0], fields[1] || ""]));
  for (const name of CONVENTIONAL_BASES) {
    const upstream = found.get("refs/heads/" + name);
    if (upstream && upstream.startsWith("refs/remotes/")) return upstream;
    if (found.has("refs/remotes/origin/" + name)) return "refs/remotes/origin/" + name;
  }
  for (const name of CONVENTIONAL_BASES) {
    if (found.has("refs/heads/" + name)) return "refs/heads/" + name;
  }

  const local = await lines(["for-each-ref", "--count=2", "--format=%(refname)", "refs/heads"]);
  return local.length === 1 ? local[0][0] : null;
}

// Returns { ref, name, mergeBase }, or null when nothing can be compared
// against: no commit yet, or no branch to serve as a base.
async function resolveComparisonBase(gitText) {
  const head = await gitText(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  if (!head) return null;
  const commitOf = (ref) =>
    gitText(["rev-parse", "--verify", "--quiet", "--end-of-options", ref + "^{commit}"]);
  let ref = await storedBaseRef(gitText);
  let tip = ref ? await commitOf(ref) : null;
  if (!tip) {
    ref = await defaultBaseRef(gitText);
    tip = ref ? await commitOf(ref) : null;
  }
  if (!ref || !tip) return null;
  // Histories with no common ancestor are compared tip to tip.
  const mergeBase = tip === head ? head : (await gitText(["merge-base", tip, head])) || tip;
  return { ref, name: baseDisplayName(ref), head, mergeBase };
}
`;
