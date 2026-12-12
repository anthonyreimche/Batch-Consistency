// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// One run over a selection: match every photo to the reference's brightness and
// cast, or smooth a sequence against itself; then commit every photo's new
// settings together, or nothing when stopped. Safelight comes in through
// EngineDeps, so this runs in tests against a simulated render.

import { type Metrics } from "./measure";
import type { DevelopParams, SafelightAPI } from "./safelight";
import { inCaptureOrder, smoothTargets } from "./sequence";
import { solve, type Look } from "./solve";

export type Mode = "reference" | "sequence";

export type StoredLook = Awaited<ReturnType<SafelightAPI["catalog"]["getLook"]>>;

export interface ParamPatch {
  photoId: string;
  params: Partial<DevelopParams>;
}

export interface EngineDeps {
  getLook(photoId: string): Promise<StoredLook>;
  measure(photoId: string, params: DevelopParams, paramBag: StoredLook["paramBag"]): Promise<Metrics | null>;
  commit(patches: ParamPatch[], label: string): Promise<number>;
  nameOf(photoId: string): string;
  timeOf(photoId: string): number | null;
}

export interface RunRequest {
  mode: Mode;
  /** The selected photos. */
  ids: string[];
  /** For "reference": the photo the others are matched to, among `ids`. */
  referenceId?: string;
  exposure: boolean;
  colour: boolean;
  /** For "sequence": how many frames each frame is averaged over. */
  window: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export interface Failure {
  filename: string;
  reason: string;
}

export interface RunResult {
  /** Photos whose settings changed. */
  changed: number;
  /** Photos the run set out to match. */
  total: number;
  failures: Failure[];
  cancelled: boolean;
  /** Matched photos that didn't fully reach their target (a setting at the end of its range). */
  unsettled: number;
  /** White balance was asked for, but the reference's colour couldn't be read
   *  (nearly all clipped or black), so only brightness was matched. */
  colourSkipped?: boolean;
  /** Why the run didn't start, or stopped before matching anything. */
  error?: string;
  /** The error as the locale files key it: its English with `{name}` left
   *  to fill, and the name. */
  errorMessage?: ErrorMessage;
}

export interface ErrorMessage {
  key: string;
  values?: Readonly<Record<string, string>>;
}

export function labelFor(mode: Mode, exposure: boolean, colour: boolean): string {
  const what = exposure && colour ? "exposure and colour" : exposure ? "exposure" : "colour";
  return `${mode === "reference" ? "Match" : "Smooth"} ${what}`;
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e)) || "Unknown error";
const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const lookOf = (p: DevelopParams): Look => ({ exposure: p.exposure, temperature: p.temperature, tint: p.tint });

interface Job {
  id: string;
  look: StoredLook;
  target: Metrics;
  first?: Metrics;
}

function empty(total: number, error?: ErrorMessage): RunResult {
  const filled = error?.key.replace(/\{(\w+)\}/g, (token, name: string) => error.values?.[name] ?? token);
  return { changed: 0, total, failures: [], cancelled: false, unsettled: 0, ...(error ? { error: filled, errorMessage: error } : {}) };
}

export async function run(req: RunRequest, deps: EngineDeps): Promise<RunResult> {
  if (!req.exposure && !req.colour) return empty(0, { key: "Choose exposure, colour or both." });
  const ids = [...new Set(req.ids)];
  const failures: Failure[] = [];
  const fail = (id: string, e: unknown) => failures.push({ filename: deps.nameOf(id), reason: reasonOf(e) });
  const measureLook = (id: string, look: StoredLook) => deps.measure(id, look.params, look.paramBag);

  let jobs: Job[];
  let colourSkipped = false;
  let total: number;
  // The reference, or every frame of a sequence, is rendered for its target
  // before any photo is matched, and the first render can wait on the develop
  // program's build: each counts as a step.
  let steps = 0;
  let done = 0;
  const step = () => req.onProgress?.(++done, steps);

  if (req.mode === "reference") {
    const ref = req.referenceId;
    if (ids.length < 2 || !ref || !ids.includes(ref)) return empty(0, { key: "Select at least two photos." });
    const others = ids.filter((id) => id !== ref);
    total = others.length;
    steps = total + 1;
    const refLook = await deps.getLook(ref);
    const target = await measureLook(ref, refLook).catch(() => null);
    if (!target) return empty(total, { key: "Couldn't render the reference photo, {name}.", values: { name: deps.nameOf(ref) } });
    step();
    colourSkipped = req.colour && target.colour === null;
    jobs = [];
    for (const id of others) {
      try {
        jobs.push({ id, look: await deps.getLook(id), target });
      } catch (e) {
        fail(id, e);
      }
    }
  } else {
    if (ids.length < 3) return empty(0, { key: "Select at least three photos for a sequence." });
    const ordered = inCaptureOrder(ids, deps.timeOf);
    total = ordered.length;
    steps = 2 * total;
    const measured: { id: string; look: StoredLook; first: Metrics }[] = [];
    for (const id of ordered) {
      if (req.signal?.aborted) return { ...empty(total), failures, cancelled: true };
      try {
        const look = await deps.getLook(id);
        const first = await measureLook(id, look);
        if (!first) throw new Error("Couldn't render the photo to measure it.");
        measured.push({ id, look, first });
      } catch (e) {
        fail(id, e);
      }
      step();
      await yieldToUi();
    }
    const targets = smoothTargets(measured.map((m) => m.first), req.window);
    // Frames that didn't render aren't matched: count their second step now.
    done += total - measured.length;
    jobs = measured.map((m, i) => ({ ...m, target: targets[i] }));
  }

  const patches: ParamPatch[] = [];
  let unsettled = 0;
  for (const job of jobs) {
    if (req.signal?.aborted) return { ...empty(total), failures, cancelled: true };
    try {
      const start = lookOf(job.look.params);
      const solved = await solve(start, job.target, (look) => measureLook(job.id, { ...job.look, params: { ...job.look.params, ...look } }), {
        exposure: req.exposure,
        colour: req.colour,
        first: job.first,
      });
      if (!solved.converged) unsettled++;
      const params: Partial<DevelopParams> = {};
      if (req.exposure && solved.look.exposure !== start.exposure) params.exposure = solved.look.exposure;
      if (req.colour && (solved.look.temperature !== start.temperature || solved.look.tint !== start.tint)) {
        params.temperature = solved.look.temperature;
        params.tint = solved.look.tint;
      }
      if (Object.keys(params).length) patches.push({ photoId: job.id, params });
    } catch (e) {
      fail(job.id, e);
    }
    step();
    await yieldToUi();
  }
  if (req.signal?.aborted) return { ...empty(total), failures, cancelled: true };

  const changed = patches.length ? await deps.commit(patches, labelFor(req.mode, req.exposure, req.colour)) : 0;
  return { changed, total, failures, cancelled: false, unsettled, ...(colourSkipped ? { colourSkipped } : {}) };
}
