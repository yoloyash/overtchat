import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agentSessionHosts,
  agentSessionLineMarks,
  agentSessionProviders,
  agentSessionSnippet,
  agentSessionTitleMarks,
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

test("archived sessions appear only in explicit searches", () => {
  const archived = [group("app", local, "codex", [session("old", { name: "Old project", archivedAt: 123 })])];
  for (const query of ["", "Old"]) {
    const expected = query ? ["old"] : [];
    assert.deepEqual(searchAgentSessions(archived, { ...all, query }, t).map(entry => entry.item.session.id), expected);
    assert.deepEqual(rankAgentSessions(archived, query, t).map(entry => entry.item.session.id), expected);
  }
});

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

test("a misspelled word is found in a title or a folder's name", () => {
  assert.deepEqual(ids({ query: "pagenation" }), ["pagination"]);
  assert.deepEqual(ids({ query: "flakey" }), ["flaky"]);
  assert.deepEqual(ids({ query: "relaese" }), ["flaky"]);
});

test("letters in order are found in a title or a folder's name", () => {
  assert.deepEqual(ids({ query: "relnot" }), ["flaky"]);
  assert.deepEqual(ids({ query: "pgntn" }), ["pagination"]);
});

test("messages, the agent, the machine and the path are found only as written", () => {
  // A reply and a first message.
  assert.deepEqual(ids({ query: "handshake" }), ["flaky"]);
  assert.deepEqual(ids({ query: "handsake" }), []);
  assert.deepEqual(ids({ query: "websokcet" }), []);
  assert.deepEqual(ids({ query: "hdk" }), []);
  // "codex" is one letter from "Code", and every Claude Code session has that.
  assert.deepEqual(ids({ query: "codex" }), ["docs", "pagination"]);
  assert.deepEqual(ids({ query: "cluade" }), []);
  assert.deepEqual(ids({ query: "home-sevrer" }), []);
  assert.deepEqual(ids({ query: "/wrok/app" }), []);
});

test("only the opening of a long first message is read as a name", () => {
  const long = [
    group("app", local, "codex", [
      session("long", {
        firstMessage: `Tidy the parser. ${"Then look at the next file. ".repeat(8)}Last, check the flaky suite.`,
      }),
    ]),
  ];
  const found = (query) => searchAgentSessions(long, { ...all, query }, t).length;
  assert.equal(found("parsre"), 1);
  assert.equal(found("flaky"), 1);
  assert.equal(found("flakey"), 0);
});

test("a session's text is read again when the session changes", () => {
  const item = session("renamed", { name: "Before" });
  const list = (name) => [group("app", local, "codex", [name ? { ...item, name } : item])];
  const found = (groups, query) => searchAgentSessions(groups, { ...all, query }, t).length;
  assert.equal(found(list(), "before"), 1);
  assert.equal(found(list(), "before"), 1);
  assert.equal(found(list("After"), "before"), 0);
  assert.equal(found(list("After"), "after"), 1);
});

test("a row marks a word where the search found it", () => {
  const marked = (text, marks) => marks.map(({ start, end }) => text.slice(start, end));
  const title = "Fix the flaky test";
  assert.deepEqual(marked(title, agentSessionTitleMarks("flakey fix", title)), ["Fix", "flaky"]);
  const setup = "Claude Code · release-notes · home-server";
  // The folder is read loosely; the agent and the machine as written.
  const folder = { text: "release-notes", at: 14 };
  assert.deepEqual(marked(setup, agentSessionLineMarks("relnot", setup, folder)), ["rel", "not"]);
  assert.deepEqual(marked(setup, agentSessionLineMarks("codex", setup, folder)), []);
  assert.deepEqual(marked(setup, agentSessionLineMarks("code server", setup, folder)), [
    "Code",
    "server",
  ]);
  // A folder named like its agent is marked where the folder is.
  const named = "Claude Code · Code · This server";
  assert.deepEqual(agentSessionLineMarks("coed", named, { text: "Code", at: 14 }), [
    { start: 14, end: 18 },
  ]);
  // A line that is not a name at all.
  assert.deepEqual(marked(title, agentSessionLineMarks("flakey", title, null)), []);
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

test("a line is shown from where its words are", () => {
  const filler = "Then look at the next file. ".repeat(6);
  const deep = (fields) => ({
    item: { provider: "codex", workspaceId: "codex-app", session: session("deep", fields) },
    group: groups[0],
    state: "idle",
    since: 1,
  });
  const text = (snippet) =>
    snippet.marks.map(({ start, end }) => snippet.text.slice(start, end));
  const reply_ = agentSessionSnippet(
    deep({ name: "Tidy", lastTurn: reply(`${filler}Last, check the flaky suite.`) }),
    "flaky",
    t,
  );
  assert.equal(reply_.text, "…next file. Last, check the flaky suite.");
  assert.deepEqual(text(reply_), ["flaky"]);
  // A session titled by its first message shows one line of it; words past that show here.
  const untitled = deep({ firstMessage: `${filler}Last, check the flaky suite.` });
  const prompt = agentSessionSnippet(untitled, "flaky", t);
  assert.equal(prompt.kind, "prompt");
  assert.deepEqual(text(prompt), ["flaky"]);
  assert.equal(agentSessionSnippet(untitled, "look", t), null);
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

test("a switcher ranks a title, then the setup, then messages, then a loose reading", () => {
  // The older a session here, the closer it matches "socket".
  const sessions = [
    group("socket-lab", local, "codex", [
      session("titled", { name: "Tune the socket pool", modifiedAt: 10 }),
      session("folder", { name: "Tune the pool", modifiedAt: 20 }),
    ]),
    group("lab", local, "codex", [
      session("said", {
        name: "Retry budget",
        firstMessage: "The socket closes early",
        modifiedAt: 30,
      }),
      session("loose", { name: "Tune the sokcet pool", modifiedAt: 40 }),
    ]),
  ];
  const ranked = (query) =>
    rankAgentSessions(sessions, query, t).map((entry) => [
      entry.item.session.id,
      entry.said,
    ]);
  assert.deepEqual(ranked("socket"), [
    ["titled", false],
    ["folder", false],
    ["said", true],
    ["loose", false],
  ]);
  // All four titles or folders hold "lab" or "pool" as written; activity orders each class.
  assert.deepEqual(ranked("pool"), [
    ["loose", false],
    ["folder", false],
    ["titled", false],
  ]);
  // The loosest word decides.
  assert.deepEqual(ranked("pool socket"), [
    ["titled", false],
    ["folder", false],
    ["loose", false],
  ]);
  assert.deepEqual(ranked("retry socket"), [["said", true]]);
});

test("a switcher puts a title ahead of an agent or folder every session shares", () => {
  const sessions = [
    group("overtchat", local, "claude", [
      session("review", { name: "Code review for the parser", modifiedAt: 10 }),
      session("newer", { name: "Fix the build", modifiedAt: 50 }),
      session("newest", { name: "Update the docs", modifiedAt: 90 }),
    ]),
  ];
  const ranked = (query) =>
    rankAgentSessions(sessions, query, t).map((entry) => entry.item.session.id);
  // Every session runs Claude Code; only one is about code.
  assert.deepEqual(ranked("code"), ["review", "newest", "newer"]);
  assert.deepEqual(ranked("overtchat"), ["newest", "newer", "review"]);
});
