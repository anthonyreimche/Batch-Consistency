// Batch Consistency in the interface's language (Safelight 3.2.11, #326). Its
// text is keyed by the English: the panel reads it through api.i18n, the run's
// summary is worded in the language in use when it is given, and what it
// registers (the panel's title, Preferences ▸ Batch Consistency) Safelight
// translates under the same keys. en.json holds only English plural forms.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { run, type EngineDeps, type RunRequest, type RunResult } from "../src/engine";
import { activate } from "../src/index";
import { ConsistencyPanel } from "../src/Panel";
import { React, initRuntime } from "../src/rt";
import { createSession, summary, translatedFailures } from "../src/session";
import type { DevelopParams } from "../src/safelight";
import manifest from "../safelight.json";
import { fakeApi, type Message } from "./support/fake-api";

const LOCALES = join(dirname(fileURLToPath(import.meta.url)), "..", "locales");
const locale = (code: string): Record<string, Message> => JSON.parse(readFileSync(join(LOCALES, `${code}.json`), "utf8"));
const texts = (message: Message): string[] => (typeof message === "string" ? [message] : Object.values(message).filter((m): m is string => m !== undefined));
const placeholders = (message: Message) => [...new Set(texts(message).flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();
/** A plural message's form for `category`. */
function form(message: Message, category: "one" | "other"): string {
  if (typeof message === "string") throw new Error(`not a plural message: ${message}`);
  return message[category] ?? message.other;
}
const TRANSLATED = manifest.languages.available.filter((code) => code !== "en");

const PHOTOS = ["a", "b", "c"].map((id) => ({ id, pixels: [] }));

afterEach(cleanup);

/** The engine over photos that never render, or whose looks can't be read. */
const deps = (look: (id: string) => Promise<{ params: DevelopParams; paramBag: Record<string, unknown> }>): EngineDeps => ({
  getLook: look,
  measure: async () => null,
  commit: async () => 0,
  nameOf: (id) => `${id}.NEF`,
  timeOf: () => 0,
});
const readable = deps(async () => ({ params: { exposure: 0, temperature: 5500, tint: 0 } as DevelopParams, paramBag: {} }));
const unreadable = deps(async () => {
  throw new Error("");
});
const request = (over: Partial<RunRequest>): RunRequest => ({ mode: "reference", ids: ["a", "b"], referenceId: "a", exposure: true, colour: true, window: 3, ...over });

/** Every result a run can end in: the engine's refusals and failures, and each of the summary's sentences. */
async function results(): Promise<RunResult[]> {
  const base: RunResult = { changed: 0, total: 2, failures: [], cancelled: false, unsettled: 0 };
  return [
    await run(request({ exposure: false, colour: false }), readable),
    await run(request({ ids: ["a"] }), readable),
    await run(request({}), readable),
    await run(request({ mode: "sequence" }), readable),
    await run(request({ mode: "sequence", ids: ["a", "b", "c"] }), readable),
    await run(request({ mode: "sequence", ids: ["a", "b", "c"] }), unreadable),
    { ...base, cancelled: true },
    { ...base, changed: 2 },
    { ...base, unsettled: 1, colourSkipped: true },
    base,
  ];
}

/** Every key Batch Consistency shows: what it registers, what its panel asks
 *  for in every state it has, and every summary a run can give. */
async function shownKeys(): Promise<Set<string>> {
  const keys = new Set<string>([manifest.name]);
  const rig = fakeApi(PHOTOS);
  activate(rig.api);
  for (const p of rig.panels) keys.add(p.title);
  for (const s of rig.settingsSections) {
    if (s.title) keys.add(s.title);
    for (const f of s.fields) {
      keys.add(f.label);
      if (f.hint) keys.add(f.hint);
      if (f.type === "select") for (const o of f.options) keys.add(o.label);
    }
  }
  initRuntime(rig.api);
  const session = createSession(rig.api);
  render(<ConsistencyPanel session={session} />);
  for (const mode of ["reference", "sequence"] as const) {
    act(() => session.store.setState({ mode, exposure: true, colour: true, busy: false }));
    act(() => rig.select(["a"], "a"));
    act(() => rig.select(["a", "b", "c"], "a"));
    act(() => session.store.setState({ exposure: false, colour: false }));
    act(() => session.store.setState({ busy: true }));
  }
  act(() => session.store.setState({ mode: "reference", exposure: true, colour: true, busy: false, referenceRule: "first" }));
  act(() => rig.select([]));
  act(() => session.store.setState({ status: "Done.", failures: [{ filename: "a.NEF", reason: "Unknown error" }] }));
  act(() => rig.select(["ghost", "a"], "ghost"));
  await act(async () => {
    await session.run();
  });
  for (const res of await results()) {
    summary(res, "reference", "a.NEF", rig.api.i18n.t);
    summary(res, "sequence", "", rig.api.i18n.t);
    translatedFailures(res.failures, rig.api.i18n.t);
  }
  for (const k of rig.asked) keys.add(k);
  return keys;
}

describe("Batch Consistency in other languages", () => {
  it("declares the languages it ships, and needs the Safelight that reads them", () => {
    const files = readdirSync(LOCALES).map((f) => f.replace(/\.json$/, "")).sort();
    expect([...manifest.languages.available].sort()).toEqual(files);
    expect(manifest.minAppVersion).toBe("3.2.11");
  });

  it("translates every key it shows, in every language, with the same placeholders", async () => {
    const keys = [...(await shownKeys())].sort();
    for (const code of TRANSLATED) {
      const table = locale(code);
      expect(keys.filter((k) => !(k in table)), `${code} is missing`).toEqual([]);
      expect(Object.keys(table).filter((k) => !keys.includes(k)), `${code} has unused`).toEqual([]);
      for (const k of keys) expect(placeholders(table[k]), `${code} ${k}`).toEqual(placeholders(k));
    }
  });

  it("gives English only the plural forms of keys it shows, each with the key's placeholders", async () => {
    const keys = await shownKeys();
    for (const [key, message] of Object.entries(locale("en"))) {
      expect(keys.has(key), key).toBe(true);
      expect(typeof message, key).toBe("object");
      expect(placeholders(message), key).toEqual(placeholders(key));
    }
  });

  it("labels the panel in the language in use", () => {
    const fr = locale("fr");
    const rig = fakeApi(PHOTOS, { language: "fr", messages: fr });
    initRuntime(rig.api);
    const session = createSession(rig.api);
    rig.select(["a", "b", "c"], "a");
    render(<ConsistencyPanel session={session} />);
    expect(screen.getByRole("radio", { name: String(fr.Sequence) })).toBeTruthy();
    expect(screen.getByLabelText(String(fr["White balance"]))).toBeTruthy();
    expect(screen.getByRole("button", { name: form(fr["Match {count} photos"], "other").replace("{count}", "2") })).toBeTruthy();
  });

  it("gives the run's summary in the language in use, the count tied to its word", () => {
    const de = locale("de");
    const rig = fakeApi(PHOTOS, { language: "de", messages: de });
    const res: RunResult = { changed: 1, total: 1, failures: [], cancelled: false, unsettled: 0 };
    const one = form(de["Matched {count} photos to {name}."], "one");
    expect(summary(res, "reference", "a.NEF", rig.api.i18n.t)).toBe(one.replace("{count}", "1").replace("{name}", "a.NEF"));
    expect(one).toMatch(/\{count\}\u00a0/);
  });
});
