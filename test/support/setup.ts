// Every test starts against the fake API, so modules that read core's models
// through ./rt find them; a test that needs its own rig initializes over it.
// jsdom has no ResizeObserver, which the panel uses to fit file names to the
// dock; a test that lays the panel out stubs its own over this one.

import { initRuntime } from "../../src/rt";
import { fakeApi } from "./fake-api";

initRuntime(fakeApi([]).api);

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
