import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";
import { parse } from "yaml";

// The merge rule on main requires one job from each of these workflows. A job
// that the required one does not wait for could fail without blocking a merge.
const required = { "validate.yml": "validate-required", "web-e2e.yml": "e2e-required" };

for (const [file, name] of Object.entries(required)) {
  test(`${name} waits for every other job in ${file}`, () => {
    const workflow = parse(readFileSync(new URL(`../workflows/${file}`, import.meta.url), "utf8"));
    const job = workflow.jobs[name];
    assert.equal(job.if, "always()");
    assert.deepEqual(
      [...job.needs].sort(),
      Object.keys(workflow.jobs).filter((other) => other !== name).sort(),
    );
    // A path filter keeps the workflow from starting, and a required check that
    // never reports blocks the pull request for good.
    assert.equal(workflow.on.pull_request, null);
  });
}
