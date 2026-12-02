// What activate() registers: the Batch Consistency panel in the Library, named under
// the manifest's id.

import { describe, expect, it } from "vitest";
import manifest from "../safelight.json";
import { PANEL_ID, activate } from "../src/index";
import { EXTENSION_ID } from "../src/session";
import { fakeApi } from "./support/fake-api";

describe("activate", () => {
  it("registers the panel in the Library", () => {
    const rig = fakeApi([]);
    activate(rig.api);
    expect(rig.panels).toHaveLength(1);
    expect(rig.panels[0]).toMatchObject({ id: PANEL_ID, title: "Batch Consistency", defaultDock: { module: "library" } });
  });

  it("registers Reference photo in Preferences, the active photo by default", () => {
    const rig = fakeApi([]);
    activate(rig.api);
    expect(rig.settingsSections).toHaveLength(1);
    const field = rig.settingsSections[0].fields.find((f) => f.key === "reference");
    expect(field).toMatchObject({ type: "select", default: "active" });
    expect(field?.type === "select" && field.options.map((o) => o.value)).toEqual(["active", "first"]);
  });

  it("names its contributions under the manifest's id", () => {
    expect(EXTENSION_ID).toBe(manifest.id);
    expect(PANEL_ID.startsWith(`${manifest.id}.`)).toBe(true);
  });
});
