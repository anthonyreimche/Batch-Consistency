// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The running extension: its options and run state in one store, and the
// engine's ties to Safelight (the selection, each photo's stored look, the
// headless render, the catalogue commit). The panel only reads the store and
// calls this.

import { run, type EngineDeps, type Failure, type Mode, type RunResult } from "./engine";
import { measureFrame } from "./measure";
import type { AppStore, CatalogPhoto, SafelightAPI } from "./safelight";
import { captureTimeMs } from "./sequence";

export const EXTENSION_ID = "batch-consistency";

export const WINDOWS = [3, 5, 7, 9, 15, 25] as const;
/** The fewest selected photos each mode runs on. */
export const MIN_PHOTOS: Record<Mode, number> = { reference: 2, sequence: 3 };

export interface ConsistencyState {
  mode: Mode;
  exposure: boolean;
  colour: boolean;
  window: number;
  busy: boolean;
  progress: { done: number; total: number } | null;
  status: string;
  failures: Failure[];
}

export interface Session {
  store: AppStore<ConsistencyState>;
  /** The photo the selection is matched to: the active photo when it is
   *  selected, else the first selected. Null with nothing selected. */
  referenceId(): string | null;
  run(): Promise<void>;
  stop(): void;
  setMode(mode: Mode): void;
  setExposure(on: boolean): void;
  setColour(on: boolean): void;
  setWindow(frames: number): void;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function summary(res: RunResult, mode: Mode, referenceName: string): string {
  if (res.error) return res.error;
  if (res.cancelled) return "Stopped. Nothing was changed.";
  const nothingRan = res.failures.length >= res.total;
  const parts = [
    nothingRan
      ? "No photos were matched."
      : res.changed === 0
      ? mode === "reference"
        ? `Every photo already matches ${referenceName}.`
        : "The sequence is already even."
      : mode === "reference"
        ? `Matched ${plural(res.changed, "photo")} to ${referenceName}.`
        : `Smoothed ${plural(res.changed, "photo")}.`,
  ];
  if (res.colourSkipped) parts.push(`The colour of ${referenceName} couldn't be read, so white balance was left alone.`);
  if (res.unsettled) parts.push(`${plural(res.unsettled, "photo")} reached the end of a slider before matching.`);
  if (res.failures.length) parts.push(`${res.failures.length} couldn't be matched.`);
  return parts.join(" ");
}

export function createSession(api: SafelightAPI): Session {
  const catalog = api.stores.useCatalogStore;
  const setting = <T>(key: string, fallback: T) => api.settings.get<T>(key, fallback);
  const store = api.stores.create<ConsistencyState>()(() => ({
    mode: setting<Mode>("mode", "reference") === "sequence" ? "sequence" : "reference",
    exposure: setting("exposure", true),
    colour: setting("colour", true),
    window: setting("window", 7),
    busy: false,
    progress: null,
    status: "",
    failures: [],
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
      return photo ? (captureTimeMs(photo.exif) ?? photo.dateCreated) : null;
    },
  };

  function referenceId(): string | null {
    const { selectedIds, activePhotoId } = catalog.getState();
    if (activePhotoId && selectedIds.has(activePhotoId)) return activePhotoId;
    return selectedIds.values().next().value ?? null;
  }

  const remember = <K extends "mode" | "exposure" | "colour" | "window">(key: K, value: ConsistencyState[K]) => {
    store.setState({ [key]: value } as Pick<ConsistencyState, K>);
    api.settings.set(key, value);
  };

  return {
    store,
    referenceId,
    async run() {
      if (store.getState().busy) return;
      const { mode, exposure, colour, window } = store.getState();
      const ref = referenceId();
      abort = new AbortController();
      store.setState({ busy: true, progress: null, status: "", failures: [] });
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
        store.setState({ status: summary(res, mode, ref ? nameOf(ref) : ""), failures: res.failures });
      } catch (error) {
        store.setState({ status: `The run failed: ${error instanceof Error ? error.message : String(error)}` });
      } finally {
        abort = null;
        store.setState({ busy: false, progress: null });
      }
    },
    stop: () => abort?.abort(),
    setMode: (mode) => remember("mode", mode),
    setExposure: (on) => remember("exposure", on),
    setColour: (on) => remember("colour", on),
    setWindow: (frames) => remember("window", frames),
  };
}
