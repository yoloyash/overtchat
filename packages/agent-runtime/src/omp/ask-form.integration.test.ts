import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AgentInteractionValue } from "@overtchat/agent-bridge";
import { interactionFormFields } from "@overtchat/shared/agent-interaction";
import { startOmp } from "./client";
import { startModelFixture, toolCall } from "./model-fixture.test-helper";
import { ompProviderAdapter } from "../providers/omp";
import { AgentSessionRuntime } from "../runtime/registry";
import { configureLocalTestProcessSpawner } from "../runtime/local-process.test-helper";

beforeAll(configureLocalTestProcessSpawner);

const CHOICES = `<form>
  <p>The store showed a <strong>human check</strong>. Clear it before submitting.</p>
  <fieldset>
    <legend>Which brands should I include?</legend>
    <label><input type="radio" name="brand_scope" value="first_party" checked> First-party only</label>
    <label><input type="radio" name="brand_scope" value="any"> Any reputable brand</label>
  </fieldset>
  <fieldset>
    <legend>Do you want energy monitoring?</legend>
    <label><input type="radio" name="energy_mon" value="prefer" checked> Nice to have</label>
    <label><input type="radio" name="energy_mon" value="required"> Required</label>
  </fieldset>
</form>`;

const MIXED = `<form>
  <input type="hidden" name="run" value="42">
  <p>Pick targets</p>
  <label><input type="checkbox" name="targets" value="web" checked> Web</label>
  <label><input type="checkbox" name="targets" value="ios"> iOS</label>
  <label>Regions <select name="regions" multiple><option value="us" selected>US</option><option>EU</option></select></label>
  <label>Size <select name="size"><option value="s">Small</option><option value="l">Large</option></select></label>
  <label><input type="checkbox" name="backup" value="yes"> Back up first</label>
  <label>Port <input type="number" name="port" value="8080"></label>
  <label>Notes <textarea name="notes"></textarea></label>
</form>`;

const DECK = `<form>
  <p>Triage these findings.</p>
  <booldeck yes="Fix" no="Ignore">
    <card name="n_plus_one"><p>N+1 queries in /orders</p></card>
    <card name="stale_badge"><p>Badge count lags after logout</p></card>
    <card name="slow_boot"><p>Cold start takes four seconds</p></card>
  </booldeck>
</form>`;

type Answer = { values: Record<string, AgentInteractionValue> } | { cancelled: true };

/** Has the fixture model call `ask` with `html`, answers the card, and returns what OMP made of it. */
async function ask(html: string, answer: (fields: ReturnType<typeof interactionFormFields>) => Answer) {
  const fixture = await startModelFixture((request) =>
    request === 1 ? toolCall("ask-1", "ask", { html }) : { delta: { content: "Thanks." }, finish: "stop" });
  const client = startOmp({ transport: "local" }, {
    executable: process.env.OMP_COMMAND ?? "omp", cwd: fixture.root,
    env: { PI_CODING_AGENT_DIR: fixture.agentDirectory }, model: "fixture/fixture",
    extraArgs: ["--no-extensions", "--no-skills", "--no-rules", "--no-lsp", "--no-pty", "--no-title", "--tools", "ask"],
  });
  const events: Array<Record<string, unknown>> = [];
  client.onEvent((event) => events.push(event));
  let runtime: AgentSessionRuntime | undefined;
  try {
    const state = await client.getState();
    runtime = new AgentSessionRuntime("session", "connection", "workspace", ompProviderAdapter, client, {
      state, messages: [], models: [], commands: [], stats: await client.getSessionStats(),
    }, {}, async () => [], async () => {}, async () => {}, [], () => {});
    await runtime.command({ type: "prompt", message: "Ask the fixture question." });
    await vi.waitFor(() => expect(runtime!.snapshot().pendingInteraction).toMatchObject({ method: "form" }), { timeout: 15_000 });
    const request = runtime.snapshot().pendingInteraction!;
    expect(request).not.toHaveProperty("html");
    const fields = interactionFormFields(request.fields);
    await runtime.command({ type: "interaction_response", id: request.id, ...answer(fields) });
    await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ type: "agent_end", isTerminal: true })), { timeout: 15_000 });
    expect(runtime.snapshot().pendingInteraction).toBeUndefined();
    const result = events
      .filter((event) => event.type === "message_end")
      .map((event) => event.message as Record<string, unknown>)
      .find((message) => message.role === "toolResult" && message.toolName === "ask");
    if (!result) throw new Error("OMP did not report an ask result");
    const text = (result.content as Array<{ text?: string }>).map((part) => part.text ?? "").join("\n");
    const answers = /^User answers:\n(\{[\s\S]*\})\s*$/.exec(text)?.[1];
    return {
      fields,
      isError: result.isError === true,
      text,
      // The form data OMP accepted, as it reports it to the model.
      answers: answers ? (JSON.parse(answers) as Record<string, unknown>) : undefined,
    };
  } finally {
    if (runtime) await runtime.stop();
    else await client.stop();
    await fixture.close();
  }
}

// Real OMP, with an isolated profile and a loopback model fixture. OMP checks
// each answer against its own reading of the form and fails the tool on any
// name or value it did not expect.
describe.runIf(process.env.RUN_OMP_ASK_INTEGRATION === "1")("installed OMP ask form", () => {
  it("takes a chosen option and a typed answer for radio groups", async () => {
    const result = await ask(CHOICES, () => ({ values: { brand_scope: "Two specific brands", energy_mon: "required" } }));
    expect(result.fields.map((field) => [field.id, field.type, field.defaultValue])).toEqual([
      ["brand_scope", "select", "first_party"],
      ["energy_mon", "select", "prefer"],
    ]);
    expect(result.fields[0]?.description).toBe(
      "The store showed a human check. Clear it before submitting.\n\nWhich brands should I include?",
    );
    expect(result).toMatchObject({
      isError: false,
      answers: { brand_scope: "Two specific brands", energy_mon: "required" },
    });
  }, 45_000);

  it("takes every kind of control", async () => {
    const result = await ask(MIXED, () => ({
      values: { targets: ["ios", "Android"], regions: ["us", "EU"], size: "l", backup: true, port: 9090, notes: "after lunch" },
    }));
    expect(result.fields.map((field) => [field.id, field.type])).toEqual([
      ["targets", "multiselect"],
      ["regions", "multiselect"],
      ["size", "select"],
      ["backup", "boolean"],
      ["port", "number"],
      ["notes", "text"],
    ]);
    expect(result.isError).toBe(false);
    // OMP adds the hidden input itself.
    expect(result.answers).toEqual({
      run: "42", targets: ["ios", "Android"], regions: ["us", "EU"], size: "l", backup: "yes", port: 9090, notes: "after lunch",
    });
  }, 45_000);

  it("takes the card's untouched defaults and blanks", async () => {
    const result = await ask(MIXED, (fields) => ({
      // What the card submits when the user changes nothing.
      values: Object.fromEntries(fields.flatMap((field) => (field.defaultValue === undefined ? [] : [[field.id, field.defaultValue]]))),
    }));
    expect(result.isError).toBe(false);
    expect(result.answers).toEqual({ run: "42", targets: ["web"], regions: ["us"], size: "s", port: 8080, notes: "" });
  }, 45_000);

  it("takes yes, no and skipped cards of a deck", async () => {
    const result = await ask(DECK, () => ({ values: { n_plus_one: "true", stale_badge: "false" } }));
    expect(result.fields.map((field) => [field.id, field.options.map((option) => option.label)])).toEqual([
      ["n_plus_one", ["Fix", "Ignore"]],
      ["stale_badge", ["Fix", "Ignore"]],
      ["slow_boot", ["Fix", "Ignore"]],
    ]);
    expect(result.isError).toBe(false);
    expect(result.answers).toEqual({ n_plus_one: true, stale_badge: false });
  }, 45_000);

  it("reports a dismissed form as cancelled", async () => {
    const result = await ask(CHOICES, () => ({ cancelled: true }));
    expect(result.answers).toBeUndefined();
    expect(result.text).toMatch(/cancelled/i);
  }, 45_000);

  it("closes the card when the turn is stopped", async () => {
    const fixture = await startModelFixture((request) =>
      request === 1 ? toolCall("ask-1", "ask", { html: CHOICES }) : { delta: { content: "Stopped." }, finish: "stop" });
    const client = startOmp({ transport: "local" }, {
      executable: process.env.OMP_COMMAND ?? "omp", cwd: fixture.root,
      env: { PI_CODING_AGENT_DIR: fixture.agentDirectory }, model: "fixture/fixture",
      extraArgs: ["--no-extensions", "--no-skills", "--no-rules", "--no-lsp", "--no-pty", "--no-title", "--tools", "ask"],
    });
    const events: Array<Record<string, unknown>> = [];
    client.onEvent((event) => events.push(event));
    try {
      await client.getState();
      await client.prompt("Ask the fixture question.");
      await vi.waitFor(() => expect(events).toContainEqual(expect.objectContaining({ type: "interaction_request", method: "form" })), { timeout: 15_000 });
      const request = events.find((event) => event.type === "interaction_request" && event.method === "form")!;
      await client.abort();
      await vi.waitFor(() => expect(events).toContainEqual({ type: "interaction_resolved", id: request.id }), { timeout: 15_000 });
    } finally {
      await client.stop();
      await fixture.close();
    }
  }, 45_000);

  // Point OMP_ASK_FORMS at a directory of .html files, one form each, to try
  // forms from real sessions: each is answered untouched, then with every option.
  describe.runIf(process.env.OMP_ASK_FORMS)("forms in OMP_ASK_FORMS", () => {
    const directory = process.env.OMP_ASK_FORMS ?? "";
    const files = directory ? fs.readdirSync(directory).filter((file) => file.endsWith(".html")).sort() : [];
    it.each(files)("%s untouched", async (file) => {
      const result = await ask(fs.readFileSync(path.join(directory, file), "utf8"), (fields) => ({
        values: Object.fromEntries(fields.flatMap((field) => (field.defaultValue === undefined ? [] : [[field.id, field.defaultValue]]))),
      }));
      expect(result, result.text).toMatchObject({ isError: false, answers: expect.any(Object) });
    }, 45_000);
    it.each(files)("%s with every option", async (file) => {
      const result = await ask(fs.readFileSync(path.join(directory, file), "utf8"), (fields) => ({
        values: Object.fromEntries(fields.map((field): [string, AgentInteractionValue] => [
          field.id,
          field.type === "multiselect"
            ? [...field.options.map((option) => option.value), ...(field.allowOther ? ["typed answer"] : [])]
            : field.type === "select"
              ? field.allowOther ? "typed answer" : field.options.at(-1)!.value
              : field.type === "boolean" ? true : field.type === "number" ? 7 : "typed answer",
        ])),
      }));
      expect(result, result.text).toMatchObject({ isError: false, answers: expect.any(Object) });
    }, 45_000);
  });
});
