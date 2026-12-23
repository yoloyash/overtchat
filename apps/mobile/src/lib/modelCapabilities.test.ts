import { expect, it } from "vitest";
import { modelCapabilities } from "./modelCapabilities";

it("lists only what a model is known to accept", () => {
  expect(
    modelCapabilities({
      toolCallingEnabled: true,
      capabilities: { inputModalities: ["text", "image", "pdf"] },
    }),
  ).toEqual(["tools", "images", "files"]);
  expect(
    modelCapabilities({
      toolCallingEnabled: true,
      capabilities: { attachment: true },
    }),
  ).toEqual(["tools", "files"]);
});

it("leaves out what is unknown or switched off", () => {
  // No capabilities reported: only the admin's tool switch is known.
  expect(modelCapabilities({ toolCallingEnabled: true })).toEqual(["tools"]);
  expect(modelCapabilities({ toolCallingEnabled: false })).toEqual([]);
  // The provider says the model has no tool calling, whatever the switch says.
  expect(
    modelCapabilities({
      toolCallingEnabled: true,
      capabilities: { toolCalling: false, inputModalities: ["text"] },
    }),
  ).toEqual([]);
});
