import { describe, expect, it } from "vitest";
import { interactionFormFields } from "@overtchat/shared/agent-interaction";
import { parseOmpAskForm } from "./ask-form";

describe("OMP ask form", () => {
  it("asks each radio group of a form with the text around it", () => {
    const form = parseOmpAskForm(`<form>
  <p>Amazon showed an <strong>"I am human"</strong> check on the <code>Amazon.com</code> tab. Clear it before submitting.</p>
  <fieldset>
    <legend>Which brands should I include?</legend>
    <label><input type="radio" name="brand_scope" value="kasa_tapo" checked> Kasa &amp; Tapo first</label>
    <label><input type="radio" name="brand_scope" value="kasa_only"> Kasa only</label>
  </fieldset>
  <fieldset>
    <legend>Do you want energy monitoring?</legend>
    <label><input type="radio" name="energy_mon" value="prefer" checked> Nice to have</label>
    <label><input type="radio" name="energy_mon" value="required"> Required</label>
  </fieldset>
</form>`);

    expect(form.fields).toEqual([
      {
        id: "brand_scope",
        label: "Brand scope",
        description:
          'Amazon showed an "I am human" check on the Amazon.com tab. Clear it before submitting.\n\nWhich brands should I include?',
        type: "select",
        required: false,
        secret: false,
        allowOther: true,
        options: [
          { value: "kasa_tapo", label: "Kasa & Tapo first" },
          { value: "kasa_only", label: "Kasa only" },
        ],
        defaultValue: "kasa_tapo",
      },
      {
        id: "energy_mon",
        label: "Energy mon",
        description: "Do you want energy monitoring?",
        type: "select",
        required: false,
        secret: false,
        allowOther: true,
        options: [
          { value: "prefer", label: "Nice to have" },
          { value: "required", label: "Required" },
        ],
        defaultValue: "prefer",
      },
    ]);
    // The question card draws exactly these fields.
    expect(interactionFormFields(form.fields)).toEqual(form.fields);
    expect(form.title).toBe("Oh My Pi needs your input");
    expect(form.data({ brand_scope: "kasa_only", energy_mon: "prefer" })).toEqual({
      brand_scope: "kasa_only",
      energy_mon: "prefer",
    });
    // A typed answer stands in for the radio's value; an unanswered group is left out.
    expect(form.data({ brand_scope: "Meross too" })).toEqual({ brand_scope: "Meross too" });
  });

  it("names a single question by its field and shows the question as its message", () => {
    const form = parseOmpAskForm(
      '<form><p>Which store?</p><label><input type="radio" name="store" value="sqlite"> SQLite</label><label><input type="radio" name="store" value="redis"> Redis</label></form>',
    );
    expect(form).toMatchObject({ title: "Store", message: "Which store?" });
    expect(form.fields[0]).toMatchObject({ description: "Which store?", allowOther: true });
    expect(form.fields[0]).not.toHaveProperty("defaultValue");
  });

  it("answers checkbox groups and multi-selects with arrays", () => {
    const form = parseOmpAskForm(`<form>
      <p>Pick targets</p>
      <label><input type="checkbox" name="targets" value="web" checked> Web</label>
      <label><input type="checkbox" name="targets" value="ios"> iOS</label>
      <label><input type="checkbox" name="targets" value="tv" disabled> TV</label>
      <label>Regions <select name="regions" multiple><option value="us" selected>US</option><option>EU</option></select></label>
    </form>`);
    expect(form.fields).toMatchObject([
      {
        id: "targets",
        type: "multiselect",
        allowOther: true,
        description: "Pick targets",
        options: [
          { value: "web", label: "Web" },
          { value: "ios", label: "iOS" },
        ],
        defaultValue: ["web"],
      },
      {
        id: "regions",
        type: "multiselect",
        allowOther: false,
        description: "Regions",
        options: [
          { value: "us", label: "US" },
          { value: "EU", label: "EU" },
        ],
        defaultValue: ["us"],
      },
    ]);
    expect(form.data({ targets: ["ios", "web"], regions: ["EU"] })).toEqual({
      targets: ["ios", "web"],
      regions: ["EU"],
    });
    // One typed answer joins the group; a select takes none, and a disabled option is never sent.
    expect(form.data({ targets: ["Android"], regions: ["Mars", "tv"] })).toEqual({
      targets: ["Android"],
      regions: [],
    });
  });

  it("does not offer a typed answer when the group has its own Other option", () => {
    const form = parseOmpAskForm(
      '<form><label><input type="radio" name="db" value="pg"> Postgres</label><label><input type="radio" name="db" value="other"> Other database</label></form>',
    );
    expect(form.fields[0]).toMatchObject({ allowOther: false });
    expect(form.data({ db: "mysql" })).toEqual({});
  });

  it("asks a single select with its marked or first option chosen", () => {
    const form = parseOmpAskForm(`<form>
      <label for="size">Size</label>
      <select id="size" name="size"><option value="">Choose one</option><option value="s">Small</option><option value="l" selected>Large</option></select>
      <select name="tier" aria-label="Tier"><option disabled>Free</option><option>Pro</option></select>
    </form>`);
    expect(form.fields).toMatchObject([
      {
        id: "size",
        type: "select",
        description: "Size",
        allowOther: false,
        options: [
          { value: "s", label: "Small" },
          { value: "l", label: "Large" },
        ],
        defaultValue: "l",
      },
      { id: "tier", description: "Tier", options: [{ value: "Pro", label: "Pro" }], defaultValue: "Pro" },
    ]);
    expect(form.data({ size: "s", tier: "Free" })).toEqual({ size: "s" });
  });

  it("asks a lone checkbox as yes or no", () => {
    const form = parseOmpAskForm(
      '<form><p>Before I start</p><label><input type="checkbox" name="backup" value="yes" checked> Back up the database first</label></form>',
    );
    expect(form.fields).toEqual([
      {
        id: "backup",
        label: "Backup",
        description: "Before I start\n\nBack up the database first",
        type: "boolean",
        required: false,
        secret: false,
        allowOther: false,
        options: [],
        defaultValue: true,
      },
    ]);
    expect(form.data({ backup: true })).toEqual({ backup: "yes" });
    expect(form.data({ backup: false })).toEqual({});
  });

  it("asks text, number and secret inputs with their hints", () => {
    const form = parseOmpAskForm(`<form>
      <label>Project name <input name="project_name" value="atlas" required></label>
      <label>Port <input type="number" name="port" value="8080" min="1"></label>
      <label>Token <input type="password" name="token" placeholder="Paste it here"></label>
      <textarea name="notes" placeholder="Anything else?"></textarea>
      <input type="hidden" name="run" value="42">
      <input type="submit" value="Go">
    </form>`);
    expect(form.fields).toMatchObject([
      { id: "project_name", type: "text", description: "Project name", required: true, defaultValue: "atlas" },
      { id: "port", type: "number", description: "Port", defaultValue: 8080 },
      { id: "token", type: "text", secret: true, placeholder: "Paste it here" },
      { id: "notes", type: "text", description: "notes", placeholder: "Anything else?" },
    ]);
    expect(form.fields[2]).not.toHaveProperty("defaultValue");
    expect(form.data({ project_name: "atlas", port: 9090, token: "s3cret" })).toEqual({
      project_name: "atlas",
      port: 9090,
      token: "s3cret",
    });
  });

  it("keeps lists, tables and code as context and gives the last field the text after it", () => {
    const form = parseOmpAskForm(`<form>
      <h3>Migration plan</h3>
      <ul><li>Add the column</li><li>Backfill<br>in batches</li></ul>
      <table><tr><th>Step</th><th>Risk</th></tr><tr><td>Backfill</td><td>Slow</td></tr></table>
      <pre>ALTER TABLE users
  ADD COLUMN plan text;</pre>
      <p>Run it now?</p>
      <label><input type="radio" name="run" value="now"> Now</label>
      <img src="chart.png" alt="Load chart">
      <label><input type="radio" name="run" value="later"> Tonight</label>
      <p>I will not touch production without an answer.</p>
    </form>`);
    expect(form.fields).toHaveLength(1);
    expect(form.fields[0]?.description).toBe(
      [
        "Migration plan",
        "- Add the column\n- Backfill\nin batches",
        "Step | Risk\nBackfill | Slow",
        "ALTER TABLE users\n  ADD COLUMN plan text;",
        "Run it now?",
        "I will not touch production without an answer.",
      ].join("\n\n"),
    );
  });

  it("labels the controls of a decision table by row and column", () => {
    const form = parseOmpAskForm(`<form><table>
      <tr><th>Finding</th><th>Fix</th><th>Note</th></tr>
      <tr><td>N+1 queries</td><td><input type="checkbox" name="fix_n1" value="y"></td><td><input name="note_n1"></td></tr>
    </table></form>`);
    expect(form.fields).toMatchObject([
      { id: "fix_n1", type: "boolean", description: "N+1 queries\n\nFix" },
      { id: "note_n1", type: "text", description: "Note" },
    ]);
  });

  it("asks each card of a deck as a skippable yes or no", () => {
    const form = parseOmpAskForm(`<form>
      <p>Triage these findings.</p>
      <booldeck yes="Fix" no="Ignore">
        <card name="n_plus_one"><p>N+1 queries in /orders</p><p>Seen on every page load.</p></card>
        <card name="stale_badge" no="Later"><p>Badge count lags after logout</p></card>
        <card><p>No name, no answer</p></card>
      </booldeck>
    </form>`);
    expect(form.fields).toEqual([
      {
        id: "n_plus_one",
        label: "N plus one",
        description: "Triage these findings.\n\nSeen on every page load.\n\nN+1 queries in /orders",
        type: "select",
        required: false,
        secret: false,
        allowOther: false,
        options: [
          { value: "true", label: "Fix" },
          { value: "false", label: "Ignore" },
        ],
      },
      {
        id: "stale_badge",
        label: "Stale badge",
        description: "Badge count lags after logout",
        type: "select",
        required: false,
        secret: false,
        allowOther: false,
        options: [
          { value: "true", label: "Fix" },
          { value: "false", label: "Later" },
        ],
      },
    ]);
    expect(form.data({ n_plus_one: "true", stale_badge: "false" })).toEqual({
      n_plus_one: true,
      stale_badge: false,
    });
    expect(form.data({ n_plus_one: "false" })).toEqual({ n_plus_one: false });
  });

  it("offers Continue for a form with nothing to answer", () => {
    const form = parseOmpAskForm("<form><p>The build finished.</p><p>Read the log before going on.</p></form>");
    expect(form.fields).toEqual([
      {
        id: "continue",
        label: "Continue",
        description: "The build finished.\n\nRead the log before going on.",
        type: "select",
        required: true,
        secret: false,
        allowOther: false,
        options: [{ value: "continue", label: "Continue" }],
      },
    ]);
    expect(form.data({ continue: "continue" })).toEqual({});
  });

  it("reads loose and malformed HTML without dropping the question", () => {
    const form = parseOmpAskForm(
      '<p>Deploy to <b>prod</p><input type=radio name=go value=yes>Yes<input type=radio name=go value=no>No<script>alert(1)</script>',
    );
    expect(form.fields).toMatchObject([
      {
        id: "go",
        // Loose text between a group's options is its context; text after it follows the question.
        description: "Yes\n\nDeploy to prod\n\nNo",
        options: [
          { value: "yes", label: "yes" },
          { value: "no", label: "no" },
        ],
      },
    ]);
    expect(form.data({ go: "no", __proto__: "x" } as never)).toEqual({ go: "no" });
  });

  it("asks once for controls that share a name", () => {
    const form = parseOmpAskForm(
      '<form><label>Name <input name="who"></label><label>Name again <input name="who"></label><input aria-label="No name"></form>',
    );
    expect(form.fields.map((field) => field.id)).toEqual(["who"]);
  });
});
