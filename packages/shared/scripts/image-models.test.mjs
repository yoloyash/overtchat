import assert from "node:assert/strict";
import { test } from "node:test";
import { chosenImageModel, imageModelOptions } from "../src/images.ts";

const flux = {
  id: "flux",
  label: "Flux",
  model: "flux2",
  supportsQuality: false,
  configuredSize: "512x512",
  supportsEditing: false,
};
const gpt = {
  id: "gpt",
  label: "GPT Image",
  model: "gpt-image-1",
  supportsQuality: true,
  supportsEditing: true,
};

test("a server that lists its image models is offered as listed", () => {
  assert.deepEqual(
    imageModelOptions({
      available: true,
      model: "flux2",
      supportsQuality: false,
      models: [flux, gpt],
    }),
    [flux, gpt],
  );
  assert.deepEqual(
    imageModelOptions({ available: false, model: null, models: [] }),
    [],
  );
});

test("a server from before the list offers the one model it describes", () => {
  // It has no ID to send, so a request names no image model.
  assert.deepEqual(
    imageModelOptions({
      available: true,
      model: "flux2",
      supportsQuality: false,
      configuredSize: "512x512",
      supportsEditing: false,
    }),
    [{ ...flux, id: "", label: "flux2" }],
  );
  // Quality and editing were on unless the server said otherwise.
  assert.deepEqual(imageModelOptions({ available: true, model: "gpt-image-1" }), [
    { ...gpt, id: "", label: "gpt-image-1" },
  ]);
  assert.deepEqual(imageModelOptions({ available: false, model: null }), []);
  assert.deepEqual(imageModelOptions(undefined), []);
});

test("a chat creates with its pick, then its chat model's, then the default", () => {
  const models = [flux, gpt];
  assert.equal(chosenImageModel(models), flux);
  assert.equal(chosenImageModel(models, "gpt"), gpt);
  assert.equal(chosenImageModel(models, null, "gpt"), gpt);
  assert.equal(chosenImageModel(models, "flux", "gpt"), flux);
  // A choice that is no longer offered is passed over.
  assert.equal(chosenImageModel(models, "deleted", "gpt"), gpt);
  assert.equal(chosenImageModel(models, "deleted", "deleted"), flux);
  assert.equal(chosenImageModel([], "gpt"), undefined);
});
