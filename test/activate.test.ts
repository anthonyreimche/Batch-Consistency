// What activate() registers: the Consistency panel in the Library, named under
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
    expect(rig.panels[0]).toMatchObject({ id: PANEL_ID, title: "Consistency", defaultDock: { module: "library" } });
  });

  it("names its contributions under the manifest's id", () => {
    expect(EXTENSION_ID).toBe(manifest.id);
    expect(PANEL_ID.startsWith(`${manifest.id}.`)).toBe(true);
  });
});
