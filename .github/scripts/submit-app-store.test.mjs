/* global console, URL */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { apiToken, createClient, main, submitForReview } from "./submit-app-store.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const key = {
  keyId: "ABC123DEFG",
  issuerId: "00000000-0000-0000-0000-000000000000",
  privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
};
const NOTES = "Share photos into a chat from any app.";

const version = (id, versionString, state, extra = {}) => ({
  type: "appStoreVersions",
  id,
  attributes: { versionString, appVersionState: state, releaseType: "AFTER_APPROVAL", ...extra.attributes },
  relationships: { build: { data: extra.build ? { type: "builds", id: extra.build } : null } },
});

/** An App Store Connect stand-in holding just enough state to answer the flow. */
function fakeAsc(overrides = {}) {
  const state = {
    builds: [[{ id: "build-45", attributes: { processingState: "VALID", expired: false } }]],
    versions: [version("v-1320", "1.32.0", "READY_FOR_DISTRIBUTION", { build: "build-42" })],
    localizations: [{ id: "loc-en", attributes: { locale: "en-US", whatsNew: "Agent Connection Improvements" } }],
    submissions: [],
    items: [],
    ...overrides,
  };
  const calls = [];
  const ok = (body, status = 200) => ({ ok: true, status, text: async () => JSON.stringify(body) });
  const fetchImpl = async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path: pathname, search: Object.fromEntries(searchParams), body, headers: init.headers });
    const route = `${init.method} ${pathname}`;
    if (route === "GET /v1/apps") return ok({ data: [{ type: "apps", id: "app-1" }] });
    if (route === "GET /v1/builds") return ok({ data: state.builds.length > 1 ? state.builds.shift() : state.builds[0] });
    if (route === "GET /v1/apps/app-1/appStoreVersions") return ok({ data: state.versions });
    if (route === "POST /v1/appStoreVersions") {
      const created = version("v-new", body.data.attributes.versionString, "PREPARE_FOR_SUBMISSION");
      state.versions.unshift(created);
      return ok({ data: created }, 201);
    }
    if (/^PATCH \/v1\/appStoreVersions\/[^/]+$/.test(route)) return ok({ data: {} });
    if (/^GET \/v1\/appStoreVersions\/[^/]+\/appStoreVersionLocalizations$/.test(route)) {
      return ok({ data: state.localizations });
    }
    if (route.startsWith("PATCH /v1/appStoreVersionLocalizations/")) return ok({ data: {} });
    if (/^PATCH \/v1\/appStoreVersions\/[^/]+\/relationships\/build$/.test(route)) {
      return { ok: true, status: 204, text: async () => "" };
    }
    if (route === "GET /v1/reviewSubmissions") return ok({ data: state.submissions });
    if (route === "POST /v1/reviewSubmissions") return ok({ data: { type: "reviewSubmissions", id: "sub-1", attributes: { state: "READY_FOR_REVIEW" } } }, 201);
    if (/^GET \/v1\/reviewSubmissions\/[^/]+\/items$/.test(route)) return ok({ data: state.items });
    if (route === "POST /v1/reviewSubmissionItems") return ok({ data: { type: "reviewSubmissionItems", id: "item-1" } }, 201);
    if (route.startsWith("PATCH /v1/reviewSubmissions/")) return ok({ data: {} });
    throw new Error(`unexpected request ${route}`);
  };
  return { state, calls, request: createClient({ key, fetchImpl }), fetchImpl };
}

const run = (asc, options = {}) =>
  submitForReview({
    request: asc.request,
    bundleId: "com.overtchat.mobile",
    version: "1.33.0",
    buildNumber: "45",
    releaseNotes: NOTES,
    sleep: async () => {},
    log() {},
    ...options,
  });
const writes = (asc) =>
  asc.calls.filter((call) => call.method !== "GET").map((call) => `${call.method} ${call.path}`);

describe("App Store submission", () => {
  it("signs an ES256 token Apple accepts for twenty minutes or less", () => {
    const token = apiToken(key, 1_700_000_000);
    const [header, claims, signature] = token.split(".");
    assert.deepEqual(JSON.parse(Buffer.from(header, "base64url")), { alg: "ES256", kid: key.keyId, typ: "JWT" });
    const payload = JSON.parse(Buffer.from(claims, "base64url"));
    assert.deepEqual(payload, { iss: key.issuerId, iat: 1_700_000_000, exp: 1_700_000_600, aud: "appstoreconnect-v1" });
    assert.ok(
      verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url")),
    );
  });

  it("creates the version, sets What's New, selects the build, and submits", async () => {
    const asc = fakeAsc();
    const result = await run(asc);
    assert.equal(result.status, "submitted");
    assert.deepEqual(writes(asc), [
      "POST /v1/appStoreVersions",
      "PATCH /v1/appStoreVersionLocalizations/loc-en",
      "PATCH /v1/appStoreVersions/v-new/relationships/build",
      "POST /v1/reviewSubmissions",
      "POST /v1/reviewSubmissionItems",
      "PATCH /v1/reviewSubmissions/sub-1",
    ]);
    const body = (method, pathname) => asc.calls.find((call) => call.method === method && call.path === pathname).body;
    assert.deepEqual(body("POST", "/v1/appStoreVersions").data.attributes, {
      platform: "IOS",
      versionString: "1.33.0",
      releaseType: "AFTER_APPROVAL",
    });
    assert.equal(body("PATCH", "/v1/appStoreVersionLocalizations/loc-en").data.attributes.whatsNew, NOTES);
    assert.deepEqual(body("PATCH", "/v1/appStoreVersions/v-new/relationships/build"), { data: { type: "builds", id: "build-45" } });
    assert.deepEqual(body("POST", "/v1/reviewSubmissionItems").data.relationships, {
      reviewSubmission: { data: { type: "reviewSubmissions", id: "sub-1" } },
      appStoreVersion: { data: { type: "appStoreVersions", id: "v-new" } },
    });
    assert.deepEqual(body("PATCH", "/v1/reviewSubmissions/sub-1").data.attributes, { submitted: true });
    const builds = asc.calls.find((call) => call.path === "/v1/builds").search;
    assert.equal(builds["filter[version]"], "45");
    assert.equal(builds["filter[preReleaseVersion.version]"], "1.33.0");
    assert.match(asc.calls[0].headers.authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it("only reads during a dry run and reports what it would change", async () => {
    const asc = fakeAsc();
    const result = await run(asc, { dryRun: true });
    assert.equal(result.status, "dry-run");
    assert.deepEqual(writes(asc), []);
    assert.deepEqual(result.plan, [
      "create version 1.33.0",
      "set What's New on the new version's localizations",
      "select build 45 for 1.33.0",
      "open a review submission",
      "add version 1.33.0 to the review submission",
      "submit version 1.33.0 (build 45) for App Review",
    ]);
  });

  it("waits for Apple to finish processing the build", async () => {
    const asc = fakeAsc({
      builds: [[], [{ id: "build-45", attributes: { processingState: "PROCESSING" } }], [{ id: "build-45", attributes: { processingState: "VALID" } }]],
    });
    let slept = 0;
    await run(asc, { sleep: async () => { slept += 1; } });
    assert.equal(slept, 2);
    assert.equal(writes(asc).at(-1), "PATCH /v1/reviewSubmissions/sub-1");
  });

  it("stops when the build is still processing at the deadline, or failed", async () => {
    const processing = fakeAsc({ builds: [[{ id: "build-45", attributes: { processingState: "PROCESSING" } }]] });
    await assert.rejects(run(processing, { waitMinutes: 0 }), /is still PROCESSING after 0 minutes/);
    assert.deepEqual(writes(processing), []);
    const failed = fakeAsc({ builds: [[{ id: "build-45", attributes: { processingState: "INVALID" } }]] });
    await assert.rejects(run(failed), /processing state INVALID; upload a new build/);
    const dry = fakeAsc({ builds: [[]] });
    await assert.rejects(run(dry, { dryRun: true }), /has not appeared yet; nothing could be submitted yet/);
  });

  it("renames a version left in preparation instead of creating a second one", async () => {
    const asc = fakeAsc({
      versions: [
        version("v-1321", "1.32.1", "PREPARE_FOR_SUBMISSION", { build: "build-44" }),
        version("v-1320", "1.32.0", "READY_FOR_DISTRIBUTION", { build: "build-42" }),
      ],
    });
    await run(asc);
    assert.deepEqual(writes(asc).slice(0, 3), [
      "PATCH /v1/appStoreVersions/v-1321",
      "PATCH /v1/appStoreVersionLocalizations/loc-en",
      "PATCH /v1/appStoreVersions/v-1321/relationships/build",
    ]);
    assert.deepEqual(asc.calls.find((call) => call.path === "/v1/appStoreVersions/v-1321").body.data.attributes, {
      versionString: "1.33.0",
    });
  });

  it("switches a version set to manual release back to automatic", async () => {
    const asc = fakeAsc({
      versions: [version("v-1330", "1.33.0", "PREPARE_FOR_SUBMISSION", { attributes: { releaseType: "MANUAL" } })],
    });
    await run(asc);
    assert.deepEqual(asc.calls.find((call) => call.method === "PATCH" && call.path === "/v1/appStoreVersions/v-1330").body.data.attributes, {
      releaseType: "AFTER_APPROVAL",
    });
  });

  it("treats a rerun after submission as done", async () => {
    const asc = fakeAsc({ versions: [version("v-1330", "1.33.0", "WAITING_FOR_REVIEW", { build: "build-45" })] });
    assert.equal((await run(asc)).status, "already-submitted");
    assert.deepEqual(writes(asc), []);
    const other = fakeAsc({ versions: [version("v-1330", "1.33.0", "IN_REVIEW", { build: "build-44" })] });
    await assert.rejects(run(other), /already IN_REVIEW with a different build/);
  });

  it("leaves a submission that is already with Apple to a person", async () => {
    const asc = fakeAsc({ submissions: [{ id: "sub-9", attributes: { state: "UNRESOLVED_ISSUES" } }] });
    await assert.rejects(run(asc), /review submission that is UNRESOLVED_ISSUES; resolve it in App Store Connect first/);
    assert.ok(!writes(asc).some((call) => call.includes("reviewSubmission")));
  });

  it("reuses a draft submission that already holds the version", async () => {
    const asc = fakeAsc({
      versions: [version("v-1330", "1.33.0", "READY_FOR_REVIEW", { build: "build-45" })],
      localizations: [{ id: "loc-en", attributes: { locale: "en-US", whatsNew: NOTES } }],
      submissions: [{ id: "sub-2", attributes: { state: "READY_FOR_REVIEW" } }],
      items: [{ id: "item-2", relationships: { appStoreVersion: { data: { type: "appStoreVersions", id: "v-1330" } } } }],
    });
    await run(asc);
    assert.deepEqual(writes(asc), ["PATCH /v1/reviewSubmissions/sub-2"]);
  });

  it("surfaces Apple's error detail", async () => {
    const request = createClient({
      key,
      fetchImpl: async () => ({
        ok: false,
        status: 409,
        text: async () => JSON.stringify({ errors: [{ title: "Conflict", detail: "You cannot create a new version of the App in the current state." }] }),
      }),
    });
    await assert.rejects(request("POST", "/v1/appStoreVersions?x=1", {}), /refused POST \/v1\/appStoreVersions: You cannot create a new version/);
  });
});

describe("App Store submission command", () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "asc-submit-"));
    mkdirSync(path.join(root, "apps/mobile/store/release-notes"), { recursive: true });
    writeFileSync(
      path.join(root, "apps/mobile/app.json"),
      JSON.stringify({ expo: { version: "1.33.0", ios: { bundleIdentifier: "com.overtchat.mobile", buildNumber: "45" } } }),
    );
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("needs release notes and the Apple key before calling Apple", async () => {
    const appJson = path.join(root, "apps/mobile/app.json");
    await assert.rejects(main([appJson], {}), /Missing release notes for mobile 1\.33\.0/);
    writeFileSync(path.join(root, "apps/mobile/store/release-notes/1.33.0.txt"), `${NOTES}\n`);
    await assert.rejects(main([appJson], {}), /Configure ASC_API_KEY_ID/);
    await assert.rejects(main([]), /Usage/);
  });

  it("writes the dry-run plan to the job summary", async () => {
    const appJson = path.join(root, "apps/mobile/app.json");
    writeFileSync(path.join(root, "apps/mobile/store/release-notes/1.33.0.txt"), NOTES);
    const summary = path.join(root, "summary.md");
    const asc = fakeAsc();
    const env = {
      ASC_API_KEY_ID: key.keyId,
      ASC_API_ISSUER_ID: key.issuerId,
      ASC_API_PRIVATE_KEY: key.privateKey,
      GITHUB_STEP_SUMMARY: summary,
    };
    const log = console.log;
    console.log = () => {};
    try {
      await main([appJson, "--dry-run"], env, asc.fetchImpl);
    } finally {
      console.log = log;
    }
    assert.deepEqual(writes(asc), []);
    const text = readFileSync(summary, "utf8");
    assert.match(text, /App Review dry run for 1\.33\.0 \(45\)/);
    assert.match(text, /- create version 1\.33\.0/);
  });
});
