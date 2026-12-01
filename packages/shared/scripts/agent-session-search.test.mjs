import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentSessionHosts,
  agentSessionProviders,
  agentSessionSnippet,
  agentSessionWorkspaces,
  rankAgentSessions,
  searchAgentSessions,
} from "../src/agent-session-search.ts";
import { i18n } from "../src/i18n/index.ts";

const t = i18n.t;

function session(id, fields = {}) {
  return {
    id,
    name: null,
    firstMessage: null,
    createdAt: 1,
    modifiedAt: 1,
    runtimeStatus: "idle",
    attention: null,
    lastTurn: null,
    readTurnEndedAt: null,
    ...fields,
  };
}

function group(name, host, provider, sessions) {
  return {
    name,
    path: `/work/${name}`,
    host,
    sessions: sessions.map((item) => ({ provider, workspaceId: `${provider}-${name}`, session: item })),
  };
}

const local = { name: "This machine", sshAlias: null };
const remote = { name: "home-server", sshAlias: "home-server" };
const reply = (preview) => ({ outcome: "completed", endedAt: 50, preview });

const groups = [
  group("app", local, "codex", [
    session("pagination", { name: "Add cursor pagination", createdAt: 30, modifiedAt: 30 }),
    session("docs", {
      name: "Write the docs",
      firstMessage: "Document the Réglages page",
      createdAt: 10,
      modifiedAt: 60,
    }),
  ]),
  group("empty", local, "codex", []),
  group("release-notes", remote, "claude", [
    session("flaky", {
      name: "Fix the flaky test",
      firstMessage: "The websocket suite fails one run in five",
      createdAt: 20,
      modifiedAt: 40,
      readTurnEndedAt: 50,
      lastTurn: reply("Retried the socket handshake"),
    }),
  ]),
];

const all = { query: "", host: null, workspace: null, provider: null, sort: "activity" };
const ids = (search) =>
  searchAgentSessions(groups, { ...all, ...search }, t).map((entry) => entry.item.session.id);
const entry = (id, query = "") =>
  searchAgentSessions(groups, { ...all, query }, t).find(
    (candidate) => candidate.item.session.id === id,
  );

test("sessions stay in date order, searched or not", () => {
  assert.deepEqual(ids({}), ["docs", "flaky", "pagination"]);
  assert.deepEqual(ids({ sort: "created" }), ["pagination", "flaky", "docs"]);
  // "the" is in two titles; the better match does not move ahead.
  assert.deepEqual(ids({ query: "the" }), ["docs", "flaky"]);
});

test("every word is looked for in titles, messages, replies and setup", () => {
  assert.deepEqual(ids({ query: "pagination" }), ["pagination"]);
  assert.deepEqual(ids({ query: "reglages" }), ["docs"]);
  assert.deepEqual(ids({ query: "SOCKET handshake" }), ["flaky"]);
  assert.deepEqual(ids({ query: "home-server" }), ["flaky"]);
  assert.deepEqual(ids({ query: "claude flaky" }), ["flaky"]);
  assert.deepEqual(ids({ query: "/work/app" }), ["docs", "pagination"]);
  assert.deepEqual(ids({ query: "claude docs" }), []);
});

test("a misspelled word is found in names and in messages", () => {
  assert.deepEqual(ids({ query: "pagenation" }), ["pagination"]);
  assert.deepEqual(ids({ query: "flakey" }), ["flaky"]);
  assert.deepEqual(ids({ query: "handsake" }), ["flaky"]);
  assert.deepEqual(ids({ query: "websokcet" }), ["flaky"]);
  assert.deepEqual(ids({ query: "cluade" }), ["flaky"]);
});

test("letters in order are found in names, not in messages", () => {
  assert.deepEqual(ids({ query: "relnot" }), ["flaky"]);
  assert.deepEqual(ids({ query: "pgntn" }), ["pagination"]);
  // "handshake" holds h, d, k in order, but it is a reply, not a name.
  assert.deepEqual(ids({ query: "hdk" }), []);
});

test("filters narrow by machine, folder and agent", () => {
  assert.deepEqual(agentSessionHosts(groups, t), ["This machine", "home-server"]);
  assert.deepEqual(agentSessionWorkspaces(groups, null, t), ["app", "release-notes"]);
  assert.deepEqual(agentSessionWorkspaces(groups, "home-server", t), ["release-notes"]);
  assert.deepEqual(agentSessionProviders(groups, null, "app", t), ["codex"]);
  assert.deepEqual(ids({ host: "home-server" }), ["flaky"]);
  assert.deepEqual(ids({ host: "This machine", workspace: "release-notes" }), []);
  assert.deepEqual(ids({ provider: "codex" }), ["docs", "pagination"]);
});

test("a row says how the session last replied, or how it began", () => {
  assert.deepEqual(agentSessionSnippet(entry("flaky"), "", t), {
    text: "Retried the socket handshake",
    kind: "reply",
    marks: [],
  });
  assert.deepEqual(agentSessionSnippet(entry("docs"), "", t), {
    text: "Document the Réglages page",
    kind: "prompt",
    marks: [],
  });
  assert.equal(agentSessionSnippet(entry("pagination"), "", t), null);
});

test("a search keeps the usual line when its words are there, and marks them", () => {
  assert.deepEqual(agentSessionSnippet(entry("flaky"), "socket", t), {
    text: "Retried the socket handshake",
    kind: "reply",
    marks: [{ start: 12, end: 18 }],
  });
  // Found in the title only: nothing else to show.
  assert.deepEqual(agentSessionSnippet(entry("flaky"), "flaky", t), {
    text: "Retried the socket handshake",
    kind: "reply",
    marks: [],
  });
});

test("a search shows the text that holds its words when the usual line does not", () => {
  assert.deepEqual(agentSessionSnippet(entry("flaky"), "websocket suite", t), {
    text: "The websocket suite fails one run in five",
    kind: "prompt",
    marks: [
      { start: 4, end: 13 },
      { start: 14, end: 19 },
    ],
  });
});

test("a request or a failure is the usual line, and a search can look past it", () => {
  const waiting = {
    item: {
      provider: "claude",
      workspaceId: "claude-app",
      session: session("waiting", {
        name: "Upgrade the parser",
        firstMessage: "Move to the streaming parser",
        attention: { kind: "approval", title: "Run a command", detail: "npm ci", requestedAt: 5 },
        lastTurn: reply("Reading the lock file"),
      }),
    },
    group: groups[0],
    state: "approval",
    since: 5,
  };
  assert.deepEqual(agentSessionSnippet(waiting, "", t), {
    text: "Run a command · npm ci",
    kind: "attention",
    marks: [],
  });
  assert.equal(agentSessionSnippet(waiting, "npm", t).kind, "attention");
  assert.deepEqual(agentSessionSnippet(waiting, "lock", t), {
    text: "Reading the lock file",
    kind: "reply",
    marks: [{ start: 12, end: 16 }],
  });
  // The text holding the most words wins; the first one, when they tie.
  assert.equal(agentSessionSnippet(waiting, "streaming parser lock", t).kind, "prompt");

  const failed = (lastTurn) => ({
    ...waiting,
    state: "failed",
    item: {
      ...waiting.item,
      session: session("failed", { name: "Deploy", firstMessage: "Ship it", lastTurn }),
    },
  });
  assert.deepEqual(
    agentSessionSnippet(failed({ outcome: "failed", endedAt: 9, error: "Rate limit reached" }), "limit", t),
    { text: "Rate limit reached", kind: "error", marks: [{ start: 5, end: 10 }] },
  );
  // The stand-in for a missing error is not the session's text, so it is never marked.
  assert.deepEqual(agentSessionSnippet(failed({ outcome: "failed", endedAt: 9 }), "failed", t), {
    text: "The last turn failed.",
    kind: "error",
    marks: [],
  });
  assert.equal(
    agentSessionSnippet(failed({ outcome: "failed", endedAt: 9 }), "ship", t).kind,
    "prompt",
  );
});

test("a switcher lists every session by activity, and narrows like the search", () => {
  const ranked = (query) =>
    rankAgentSessions(groups, query, t).map((entry) => entry.item.session.id);
  assert.deepEqual(ranked(""), ["docs", "flaky", "pagination"]);
  // Two titles hold "the" as written, so the more recently active leads.
  assert.deepEqual(ranked("the"), ["docs", "flaky"]);
  assert.deepEqual(ranked("flakey"), ["flaky"]);
  // A folder's name finds every session in it.
  assert.deepEqual(ranked("app"), ["docs", "pagination"]);
  assert.deepEqual(ranked("nothing here"), []);
});

test("a switcher ranks names as written, then names read loosely, then messages", () => {
  // The older a session here, the closer it matches "socket".
  const sessions = [
    group("lab", local, "codex", [
      session("named", { name: "Tune the socket pool", modifiedAt: 10 }),
      session("loose", { name: "Tune the sokcet pool", modifiedAt: 30 }),
      session("message", {
        name: "Retry budget",
        firstMessage: "The socket closes early",
        modifiedAt: 50,
      }),
    ]),
  ];
  const ranked = (query) =>
    rankAgentSessions(sessions, query, t).map((entry) => [
      entry.item.session.id,
      entry.byName,
    ]);
  assert.deepEqual(ranked("socket"), [
    ["named", true],
    ["loose", true],
    ["message", false],
  ]);
  // Both titles hold "pool" as written, so activity orders them.
  assert.deepEqual(ranked("pool"), [
    ["loose", true],
    ["named", true],
  ]);
  // The loosest word decides: "socket" is as written in one title and
  // misspelled in the other.
  assert.deepEqual(ranked("pool socket"), [
    ["named", true],
    ["loose", true],
  ]);
  assert.deepEqual(ranked("retry socket"), [["message", false]]);
});
