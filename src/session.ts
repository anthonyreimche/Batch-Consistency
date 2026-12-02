// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The running extension: its options and run state in one store, and the
// engine's ties to Safelight (the selection, each photo's stored look, the
// headless render, the catalogue commit). The panel only reads the store and
// calls this.

import { run, type EngineDeps, type Failure, type Mode, type RunResult } from "./engine";
import { measureFrame } from "./measure";
import type { AppStore, CatalogPhoto, ModuleId, NoticeTone, SafelightAPI, SettingsField } from "./safelight";

export const EXTENSION_ID = "batch-consistency";

export const WINDOWS = [3, 5, 7, 9, 15, 25] as const;
/** The fewest selected photos each mode runs on. */
export const MIN_PHOTOS: Record<Mode, number> = { reference: 2, sequence: 3 };

/** Which selected photo a Reference run matches to. Ctrl+click makes each photo
 *  it adds active, so "active" is the last one Ctrl+clicked; core keeps the
 *  selection in the order it was made, so "first" is the one picked first. */
export type ReferenceRule = "active" | "first";

/** How each rule picks the reference, as the panel's tooltips say it. */
export const REFERENCE_RULE_TEXT: Record<ReferenceRule, string> = {
  active: "the active photo when it's selected, else the first selected",
  first: "the photo selected first",
};

export const SETTINGS_FIELDS: SettingsField[] = [
  {
    key: "reference",
    label: "Reference photo",
    type: "select",
    default: "active",
    options: [
      { value: "active", label: "The active photo" },
      { value: "first", label: "The photo selected first" },
    ],
  },
];

const asReferenceRule = (value: unknown): ReferenceRule => (value === "first" ? "first" : "active");

export interface ConsistencyState {
  mode: Mode;
  exposure: boolean;
  colour: boolean;
  window: number;
  referenceRule: ReferenceRule;
  busy: boolean;
  progress: { done: number; total: number } | null;
  /** The photo the run in progress matches to, fixed when it starts. */
  runReferenceId: string | null;
  status: string;
  /** The file name the summary speaks of, which the panel keeps whole. */
  statusName: string | null;
  failures: Failure[];
  /** The module the last run's summary was given in; it is cleared in another. */
  statusModule: ModuleId | null;
}

export interface Session {
  store: AppStore<ConsistencyState>;
  /** The photo the selection is matched to, by the Reference photo setting:
   *  the active photo when it is selected, else the first selected; or the
   *  photo selected first. Null with nothing selected. */
  referenceId(): string | null;
  run(): Promise<void>;
  stop(): void;
  /** Drops the last run's summary and failures. */
  clearResult(): void;
  setMode(mode: Mode): void;
  setExposure(on: boolean): void;
  setColour(on: boolean): void;
  setWindow(frames: number): void;
}

// A no-break space ties each count to its word: a wrapped summary never ends a
// line on a lone number.
const NBSP = "\u00a0";
const plural = (n: number, one: string) => `${n}${NBSP}${one}${n === 1 ? "" : "s"}`;

function summary(res: RunResult, mode: Mode, referenceName: string): string {
  if (res.error) return res.error;
  if (res.cancelled) return "Stopped. Nothing was changed.";
  const nothingRan = res.failures.length >= res.total;
  const allMatch = res.changed === 0 && !res.unsettled && !res.failures.length;
  const parts = [
    nothingRan
      ? "No photos were matched."
      : res.changed > 0
      ? mode === "reference"
        ? `Matched ${plural(res.changed, "photo")} to ${referenceName}.`
        : `Smoothed ${plural(res.changed, "photo")}.`
      : !allMatch
      ? "Nothing was changed."
      : mode === "reference"
        ? `Every photo already matches ${referenceName}.`
        : "The sequence is already even.",
  ];
  if (res.colourSkipped) parts.push(`The colour of ${referenceName} couldn't be read, so white balance was left alone.`);
  if (res.unsettled) parts.push(`${plural(res.unsettled, "photo")} reached the end of a slider before matching.`);
  if (res.failures.length) parts.push(`${res.failures.length}${NBSP}couldn't be matched.`);
  return parts.join(" ");
}

const needsAttention = (res: RunResult) => Boolean(res.error || res.failures.length || res.unsettled || res.colourSkipped);

interface Context {
  selectedIds: ReadonlySet<string>;
  activePhotoId: string | null;
}

const sameContext = (a: Context, b: Context) =>
  a.activePhotoId === b.activePhotoId && a.selectedIds.size === b.selectedIds.size && [...a.selectedIds].every((id) => b.selectedIds.has(id));

export function createSession(api: SafelightAPI): Session {
  const catalog = api.stores.useCatalogStore;
  const setting = <T>(key: string, fallback: T) => api.settings.get<T>(key, fallback);
  const store = api.stores.create<ConsistencyState>()(() => ({
    mode: setting<Mode>("mode", "reference") === "sequence" ? "sequence" : "reference",
    exposure: setting("exposure", true),
    colour: setting("colour", true),
    window: setting("window", 7),
    referenceRule: asReferenceRule(setting<unknown>("reference", "active")),
    busy: false,
    progress: null,
    runReferenceId: null,
    status: "",
    statusName: null,
    failures: [],
    statusModule: null,
  }));

  let abort: AbortController | null = null;

  const photoOf = (id: string): CatalogPhoto | undefined => catalog.getState().photos.find((p) => p.id === id);
  const nameOf = (id: string) => photoOf(id)?.filename ?? id;

  const deps: EngineDeps = {
    getLook: (id) => api.catalog.getLook(id),
    measure: async (id, params, paramBag) => {
      const frame = await api.develop.renderPhotoFloatFrame(id, params, { point: "output", paramBag });
      return frame ? measureFrame(frame) : null;
    },
    commit: (patches, label) => api.catalog.applyParamPatches(patches, label),
    nameOf,
    timeOf: (id) => {
      const photo = photoOf(id);
      return photo ? (api.library.captureTimeMs(photo.exif) ?? photo.dateCreated) : null;
    },
  };

  function referenceId(): string | null {
    const { selectedIds, activePhotoId } = catalog.getState();
    if (store.getState().referenceRule === "active" && activePhotoId && selectedIds.has(activePhotoId)) return activePhotoId;
    return selectedIds.values().next().value ?? null;
  }

  const clearResult = () => {
    if (store.getState().status || store.getState().failures.length) store.setState({ status: "", statusName: null, failures: [], statusModule: null });
  };

  // A summary stands only under the selection, reference and options it ran
  // with. A run whose selection changed under it reports in a notice instead.
  catalog.subscribe((now, before) => {
    if (!store.getState().busy && !sameContext(now, before)) clearResult();
  });

  api.settings.onChange((key, value) => {
    if (key !== "reference") return;
    const referenceRule = asReferenceRule(value);
    if (referenceRule === store.getState().referenceRule) return;
    store.setState({ referenceRule });
    if (!store.getState().busy) clearResult();
  });

  const report = (status: string, statusName: string | null, failures: Failure[], tone: NoticeTone, started: Context) => {
    if (sameContext(started, catalog.getState())) store.setState({ status, statusName, failures });
    else api.ui.notify({ message: status, tone });
  };

  const remember = <K extends "mode" | "exposure" | "colour" | "window">(key: K, value: ConsistencyState[K]) => {
    if (store.getState().busy || store.getState()[key] === value) return;
    store.setState({ [key]: value } as Pick<ConsistencyState, K>);
    api.settings.set(key, value);
    clearResult();
  };

  return {
    store,
    referenceId,
    async run() {
      if (store.getState().busy) return;
      const { mode, exposure, colour, window } = store.getState();
      const ref = referenceId();
      const { selectedIds, activePhotoId } = catalog.getState();
      const started: Context = { selectedIds: new Set(selectedIds), activePhotoId };
      abort = new AbortController();
      store.setState({ busy: true, progress: null, runReferenceId: ref, status: "", statusName: null, failures: [], statusModule: null });
      try {
        const res = await run(
          {
            mode,
            ids: [...catalog.getState().selectedIds],
            referenceId: ref ?? undefined,
            exposure,
            colour,
            window,
            signal: abort.signal,
            onProgress: (done, total) => store.setState({ progress: { done, total } }),
          },
          deps,
        );
        const refName = ref ? nameOf(ref) : null;
        report(summary(res, mode, refName ?? ""), refName, res.failures, needsAttention(res) ? "warning" : "info", started);
      } catch (error) {
        report(`The run failed: ${error instanceof Error ? error.message : String(error)}`, null, [], "error", started);
      } finally {
        abort = null;
        store.setState({ busy: false, progress: null, runReferenceId: null, statusModule: api.navigation.current() });
      }
    },
    stop: () => abort?.abort(),
    clearResult,
    setMode: (mode) => remember("mode", mode),
    setExposure: (on) => remember("exposure", on),
    setColour: (on) => remember("colour", on),
    setWindow: (frames) => remember("window", frames),
  };
}
