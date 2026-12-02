// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The entry point: Safelight imports dist/index.js and calls activate() once
// with the API, scoped to this extension.

import { ConsistencyPanel } from "./Panel";
import { initRuntime, React } from "./rt";
import type { SafelightAPI } from "./safelight";
import { EXTENSION_ID, SETTINGS_FIELDS, createSession } from "./session";

export const PANEL_ID = `${EXTENSION_ID}.panel`;

export function activate(host: SafelightAPI): void {
  initRuntime(host);
  const session = createSession(host);
  host.registerPanel({
    id: PANEL_ID,
    title: "Batch Consistency",
    component: () => <ConsistencyPanel session={session} />,
    defaultDock: { module: "library", direction: "right", order: 5, width: 300, height: 260 },
  });
  host.registerSettings({ title: "Batch Consistency", keywords: ["reference", "match", "active photo"], fields: SETTINGS_FIELDS });
}
