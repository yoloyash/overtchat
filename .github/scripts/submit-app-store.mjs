#!/usr/bin/env node
/* global console, fetch, process, setTimeout, URLSearchParams */

// Submit an uploaded iOS build for App Review through the App Store Connect
// API: wait for Apple to finish processing the build, prepare the App Store
// version, set its "What's New" from the repository's release notes, select
// the build, and submit. The upload itself stays in upload-ios-ipa.sh; this
// runs afterwards, once the TestFlight check has passed.
//
// --dry-run only reads: it reports what a submission would change.

import { Buffer } from "node:buffer";
import { createPrivateKey, sign } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readReleaseNotes } from "./mobile-release-notes.mjs";

const API = "https://api.appstoreconnect.apple.com";
export const RELEASE_TYPE = "AFTER_APPROVAL";

// Versions App Store Connect lets us edit and submit. Apple reports the state
// as appVersionState; older responses only carry appStoreState.
const EDITABLE = new Set([
  "PREPARE_FOR_SUBMISSION",
  "DEVELOPER_REJECTED",
  "REJECTED",
  "METADATA_REJECTED",
  "INVALID_BINARY",
  "READY_FOR_REVIEW",
]);
const SUBMITTED = new Set([
  "WAITING_FOR_REVIEW",
  "IN_REVIEW",
  "WAITING_FOR_EXPORT_COMPLIANCE",
  "PENDING_APPLE_RELEASE",
  "PENDING_DEVELOPER_RELEASE",
  "PROCESSING_FOR_DISTRIBUTION",
  "ACCEPTED",
  "READY_FOR_DISTRIBUTION",
  "READY_FOR_SALE",
]);

const base64url = (value) =>
  Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");

/** A short-lived App Store Connect API token (Apple allows at most 20 minutes). */
export function apiToken({ keyId, issuerId, privateKey }, now = Math.floor(Date.now() / 1000)) {
  const header = base64url({ alg: "ES256", kid: keyId, typ: "JWT" });
  const claims = base64url({ iss: issuerId, iat: now, exp: now + 600, aud: "appstoreconnect-v1" });
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), {
    key: createPrivateKey(privateKey),
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

const versionState = (version) =>
  version.attributes.appVersionState ?? version.attributes.appStoreState;

export function createClient({ key, fetchImpl = fetch }) {
  return async function request(method, pathAndQuery, body) {
    const response = await fetchImpl(`${API}${pathAndQuery}`, {
      method,
      headers: {
        authorization: `Bearer ${apiToken(key)}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 204) return null;
    const text = await response.text();
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      const detail =
        parsed?.errors?.map((error) => error.detail ?? error.title).join(" ") || text || response.status;
      throw new Error(`App Store Connect refused ${method} ${pathAndQuery.split("?")[0]}: ${detail}`);
    }
    return parsed;
  };
}

const query = (params) => `?${new URLSearchParams(params)}`;
const relation = (type, id) => ({ data: { type, id } });

export async function submitForReview({
  request,
  bundleId,
  version,
  buildNumber,
  releaseNotes,
  dryRun = false,
  waitMinutes = 30,
  pollSeconds = 30,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = console.log,
}) {
  const plan = [];
  const act = async (description, perform) => {
    plan.push(description);
    log(dryRun ? `Would ${description}` : `${description[0].toUpperCase()}${description.slice(1)}`);
    if (!dryRun) return perform();
    return null;
  };

  const apps = await request("GET", `/v1/apps${query({ "filter[bundleId]": bundleId, limit: "1" })}`);
  const app = apps.data?.[0];
  if (!app) throw new Error(`App Store Connect has no app with bundle ID ${bundleId}.`);

  // The build must have finished processing before a version can use it.
  const buildQuery = query({
    "filter[app]": app.id,
    "filter[version]": buildNumber,
    "filter[preReleaseVersion.version]": version,
    limit: "1",
  });
  const deadline = Date.now() + waitMinutes * 60_000;
  let build;
  for (;;) {
    build = (await request("GET", `/v1/builds${buildQuery}`)).data?.[0];
    const state = build?.attributes.processingState;
    if (state === "VALID") break;
    if (state === "FAILED" || state === "INVALID") {
      throw new Error(`Build ${buildNumber} of ${version} has processing state ${state}; upload a new build.`);
    }
    if (build?.attributes.expired) throw new Error(`Build ${buildNumber} of ${version} has expired.`);
    const status = build ? `is ${state}` : "has not appeared yet";
    if (dryRun) {
      throw new Error(`Build ${buildNumber} of ${version} ${status}; nothing could be submitted yet.`);
    }
    if (Date.now() >= deadline) {
      const still = build ? `is still ${state}` : "has still not appeared";
      throw new Error(
        `Build ${buildNumber} of ${version} ${still} after ${waitMinutes} minutes; rerun once Apple finishes processing it.`,
      );
    }
    log(`Build ${buildNumber} of ${version} ${status}; checking again in ${pollSeconds} s.`);
    await sleep(pollSeconds * 1000);
  }
  log(`Build ${buildNumber} of ${version} has finished processing.`);

  const versions = (
    await request(
      "GET",
      `/v1/apps/${app.id}/appStoreVersions${query({ "filter[platform]": "IOS", include: "build", limit: "50" })}`,
    )
  ).data;
  let target = versions.find((entry) => entry.attributes.versionString === version);
  if (target && SUBMITTED.has(versionState(target))) {
    const selected = target.relationships?.build?.data?.id;
    if (selected === build.id) {
      log(`::notice::Version ${version} is already submitted with build ${buildNumber} (${versionState(target)}).`);
      return { status: "already-submitted", plan };
    }
    throw new Error(
      `Version ${version} is already ${versionState(target)} with a different build; raise the version to submit build ${buildNumber}.`,
    );
  }

  // Only one version can be in preparation; reuse it under the new number.
  const editable = versions.find((entry) => EDITABLE.has(versionState(entry)));
  if (!target && editable) {
    target = editable;
    await act(`rename version ${editable.attributes.versionString} in preparation to ${version}`, () =>
      request("PATCH", `/v1/appStoreVersions/${editable.id}`, {
        data: { type: "appStoreVersions", id: editable.id, attributes: { versionString: version } },
      }),
    );
  }
  if (target && !EDITABLE.has(versionState(target))) {
    throw new Error(`Version ${version} is ${versionState(target)} and cannot be edited.`);
  }
  if (!target) {
    target = await act(`create version ${version}`, async () =>
      (
        await request("POST", "/v1/appStoreVersions", {
          data: {
            type: "appStoreVersions",
            attributes: { platform: "IOS", versionString: version, releaseType: RELEASE_TYPE },
            relationships: { app: relation("apps", app.id) },
          },
        })
      ).data,
    );
  }

  if (target) {
    if (target.attributes.releaseType !== RELEASE_TYPE) {
      await act(`release ${version} automatically after approval`, () =>
        request("PATCH", `/v1/appStoreVersions/${target.id}`, {
          data: { type: "appStoreVersions", id: target.id, attributes: { releaseType: RELEASE_TYPE } },
        }),
      );
    }
    const localizations = (
      await request("GET", `/v1/appStoreVersions/${target.id}/appStoreVersionLocalizations${query({ limit: "50" })}`)
    ).data;
    if (!localizations.length) {
      throw new Error(`Version ${version} has no localizations to set What's New on.`);
    }
    for (const localization of localizations) {
      if (localization.attributes.whatsNew === releaseNotes) continue;
      await act(`set What's New for ${localization.attributes.locale}`, () =>
        request("PATCH", `/v1/appStoreVersionLocalizations/${localization.id}`, {
          data: { type: "appStoreVersionLocalizations", id: localization.id, attributes: { whatsNew: releaseNotes } },
        }),
      );
    }
    if (target.relationships?.build?.data?.id !== build.id) {
      await act(`select build ${buildNumber} for ${version}`, () =>
        request("PATCH", `/v1/appStoreVersions/${target.id}/relationships/build`, relation("builds", build.id)),
      );
    }
  } else {
    plan.push(`set What's New on the new version's localizations`, `select build ${buildNumber} for ${version}`);
    log(`Would set What's New on the new version's localizations\nWould select build ${buildNumber} for ${version}`);
  }

  // Reuse a draft submission; anything already with Apple needs a person.
  const open = (
    await request(
      "GET",
      `/v1/reviewSubmissions${query({
        "filter[app]": app.id,
        "filter[platform]": "IOS",
        "filter[state]": "READY_FOR_REVIEW,WAITING_FOR_REVIEW,IN_REVIEW,UNRESOLVED_ISSUES",
      })}`,
    )
  ).data;
  const busy = open.find((submission) => submission.attributes.state !== "READY_FOR_REVIEW");
  if (busy) {
    throw new Error(
      `App Store Connect already has a review submission that is ${busy.attributes.state}; resolve it in App Store Connect first.`,
    );
  }
  let submission = open[0];
  if (!submission) {
    submission = await act("open a review submission", async () =>
      (
        await request("POST", "/v1/reviewSubmissions", {
          data: {
            type: "reviewSubmissions",
            attributes: { platform: "IOS" },
            relationships: { app: relation("apps", app.id) },
          },
        })
      ).data,
    );
  }
  const items = submission
    ? (await request("GET", `/v1/reviewSubmissions/${submission.id}/items${query({ include: "appStoreVersion" })}`)).data
    : [];
  const included = items.some((item) => item.relationships?.appStoreVersion?.data?.id === target?.id);
  if (!included) {
    await act(`add version ${version} to the review submission`, () =>
      request("POST", "/v1/reviewSubmissionItems", {
        data: {
          type: "reviewSubmissionItems",
          relationships: {
            reviewSubmission: relation("reviewSubmissions", submission.id),
            appStoreVersion: relation("appStoreVersions", target.id),
          },
        },
      }),
    );
  }
  await act(`submit version ${version} (build ${buildNumber}) for App Review`, () =>
    request("PATCH", `/v1/reviewSubmissions/${submission.id}`, {
      data: { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } },
    }),
  );
  if (!dryRun) log(`::notice::Submitted ${version} (build ${buildNumber}) for App Review; it releases automatically once approved.`);
  return { status: dryRun ? "dry-run" : "submitted", plan };
}

export async function main(argv = process.argv.slice(2), env = process.env, fetchImpl = fetch) {
  const appJsonPath = argv.find((arg) => !arg.startsWith("--"));
  if (!appJsonPath) throw new Error("Usage: submit-app-store.mjs <app.json> [--dry-run]");
  const dryRun = argv.includes("--dry-run");
  const { expo = {} } = JSON.parse(readFileSync(appJsonPath, "utf8"));
  const bundleId = expo.ios?.bundleIdentifier;
  const buildNumber = expo.ios?.buildNumber;
  if (!bundleId || !expo.version || !buildNumber) {
    throw new Error("The Expo config must declare expo.version, ios.bundleIdentifier, and ios.buildNumber.");
  }
  const releaseNotes = readReleaseNotes(expo.version, path.resolve(path.dirname(appJsonPath), "../.."));
  for (const name of ["ASC_API_KEY_ID", "ASC_API_ISSUER_ID", "ASC_API_PRIVATE_KEY"]) {
    if (!env[name]) throw new Error(`Configure ${name} in GitHub Actions secrets.`);
  }
  const key = { keyId: env.ASC_API_KEY_ID, issuerId: env.ASC_API_ISSUER_ID, privateKey: env.ASC_API_PRIVATE_KEY };
  const lines = [];
  const result = await submitForReview({
    request: createClient({ key, fetchImpl }),
    bundleId,
    version: expo.version,
    buildNumber,
    releaseNotes,
    dryRun,
    log: (line) => {
      lines.push(line);
      console.log(line);
    },
  });
  if (env.GITHUB_STEP_SUMMARY) {
    const heading = dryRun
      ? `### App Review dry run for ${expo.version} (${buildNumber})\n\nNothing was changed. A submission would:\n`
      : `### App Review submission for ${expo.version} (${buildNumber})\n\n`;
    const body = dryRun ? result.plan.map((step) => `- ${step}`).join("\n") : lines.map((line) => `- ${line}`).join("\n");
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${heading}${body || "- nothing; it is already submitted"}\n`);
  }
  return result;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(`::error::${error.message}`);
    process.exit(1);
  });
}
