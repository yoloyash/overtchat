import { beforeEach, describe, expect, it } from "vitest";
import {
  chooseWorkspaceChangesComparison,
  resetWorkspaceChangesComparisons,
  workspaceChangesComparison,
} from "./workspaceChangesComparison";

describe("workspace changes comparison", () => {
  beforeEach(resetWorkspaceChangesComparisons);

  it("shows all changes until another comparison is chosen", () => {
    expect(workspaceChangesComparison("one")).toBe("all");
  });

  it("keeps each workspace's choice to itself", () => {
    chooseWorkspaceChangesComparison("one", "committed");
    chooseWorkspaceChangesComparison("two", "uncommitted");

    expect(workspaceChangesComparison("one")).toBe("committed");
    expect(workspaceChangesComparison("two")).toBe("uncommitted");
    expect(workspaceChangesComparison("three")).toBe("all");
  });
});
