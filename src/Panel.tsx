// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The Library panel: what to even out and how, the reference, and the run.

import { api, React } from "./rt";
import { MIN_PHOTOS, WINDOWS, type Session } from "./session";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const COUNT_WORD: Record<number, string> = { 2: "two", 3: "three" };

export function ConsistencyPanel({ session }: { session: Session }) {
  const ui = api.ui;
  const { mode, exposure, colour, window, busy, progress, status, failures } = session.store((s) => s);
  const selectedIds = api.stores.useCatalogStore((s) => s.selectedIds);
  api.stores.useCatalogStore((s) => s.activePhotoId);
  const photos = api.stores.useCatalogStore((s) => s.photos);

  const refId = session.referenceId();
  const refName = refId ? (photos.find((p) => p.id === refId)?.filename ?? refId) : null;
  const count = Math.max(0, selectedIds.size - (mode === "reference" ? 1 : 2));
  const enough = selectedIds.size >= MIN_PHOTOS[mode];
  const verb = mode === "reference" ? "Match" : "Smooth";
  const label = enough ? `${verb} ${plural(count, "photo")}` : `Select ${COUNT_WORD[MIN_PHOTOS[mode]]} or more photos`;

  return (
    <ui.Stack gap={8} style={{ padding: 12 }}>
      <ui.SegmentedControl
        value={mode}
        onChange={(value) => session.setMode(value === "sequence" ? "sequence" : "reference")}
        options={[
          { value: "reference", label: "Reference", title: "Match every selected photo to the active one" },
          {
            value: "sequence",
            label: "Sequence",
            title: "Even out a time-lapse or burst against itself in capture order: flicker goes, a slow change of light stays",
          },
        ]}
      />
      <ui.Row gap={12}>
        <span title="Match brightness with the Exposure slider">
          <ui.Toggle checked={exposure} onChange={session.setExposure} label="Exposure" ariaLabel="Exposure" />
        </span>
        <span title="Match the colour cast with Temp and Tint">
          <ui.Toggle checked={colour} onChange={session.setColour} label="White balance" ariaLabel="White balance" />
        </span>
      </ui.Row>
      {mode === "reference" ? (
        <div style={{ color: ui.tokens.textMuted, fontSize: 11 }} title="The active photo when it's selected, else the first selected">
          Reference: <span style={{ color: ui.tokens.textPrimary }}>{refName ?? "none"}</span>
        </div>
      ) : (
        <ui.Field label="Smoothing">
          <span title="How many frames each frame is averaged over. More evens out slower changes too">
            <ui.Select
              value={String(window)}
              onChange={(value) => session.setWindow(Number(value))}
              options={WINDOWS.map((n) => ({ value: String(n), label: `${n} frames` }))}
              disabled={busy}
            />
          </span>
        </ui.Field>
      )}
      {busy ? (
        <ui.Row gap={8}>
          <div style={{ flex: 1 }}>
            <ui.ProgressBar value={progress ? progress.done / Math.max(1, progress.total) : 0} />
          </div>
          <ui.Button size="sm" onClick={session.stop} title="Stop and change nothing">
            Stop
          </ui.Button>
        </ui.Row>
      ) : (
        <ui.Button
          full
          variant="primary"
          disabled={!enough || (!exposure && !colour)}
          onClick={() => void session.run()}
          title={
            mode === "reference"
              ? "Each photo gets one undoable step"
              : "Each photo gets one undoable step. The first and last frames anchor the sequence and stay as they are"
          }
        >
          {label}
        </ui.Button>
      )}
      {status && <div style={{ color: ui.tokens.textMuted, fontSize: 11 }}>{status}</div>}
      {failures.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 16, color: ui.tokens.textMuted, fontSize: 11 }}>
          {failures.map((f, i) => (
            <li key={i}>
              {f.filename}: {f.reason}
            </li>
          ))}
        </ul>
      )}
    </ui.Stack>
  );
}
