// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The Library panel: what to even out and how, the reference, and the run.

import { api, React } from "./rt";
import { MIN_PHOTOS, REFERENCE_RULE_TEXT, WINDOWS, type Session } from "./session";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const COUNT_WORD: Record<number, string> = { 2: "two", 3: "three" };

// A file name is set as one box with the punctuation after it, so a wrapped line
// moves it whole instead of breaking it at a hyphen or space. A name wider than the
// line stays a box only while that costs no line, as when it ends the text; else it
// runs inline with the text around it, since a box would start a line of its own
// and push the words after it onto another.
const WHOLE_NAME: React.CSSProperties = { display: "inline-block", maxWidth: "100%", overflowWrap: "anywhere" };
const FLOWING_NAME: React.CSSProperties = { display: "inline", overflowWrap: "anywhere" };

function lineOf(el: HTMLElement): HTMLElement | null {
  let line = el.parentElement;
  while (line && ["inline", "contents"].includes(getComputedStyle(line).display)) line = line.parentElement;
  return line;
}

function measuredAs(name: HTMLElement, style: React.CSSProperties, measure: () => number): number {
  const saved = name.style.cssText;
  Object.assign(name.style, style);
  const size = measure();
  name.style.cssText = saved;
  return size;
}

function boxCostsNoLine(name: HTMLElement, line: HTMLElement, width: number): boolean {
  const oneLine = measuredAs(name, { display: "inline-block", maxWidth: "none", whiteSpace: "nowrap" }, () => name.getBoundingClientRect().width);
  if (oneLine <= width) return true;
  const height = () => line.getBoundingClientRect().height;
  return measuredAs(name, WHOLE_NAME, height) <= measuredAs(name, FLOWING_NAME, height);
}

function WholeName({ text, children = text }: { text: string; children?: React.ReactNode }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [box, setBox] = React.useState(true);

  React.useLayoutEffect(() => {
    const name = ref.current;
    const line = name && lineOf(name);
    if (!name || !line) return;
    const fit = () => {
      const style = getComputedStyle(line);
      const width = line.clientWidth - parseFloat(style.paddingLeft || "0") - parseFloat(style.paddingRight || "0");
      if (width > 0) setBox(boxCostsNoLine(name, line, width));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(line);
    observer.observe(name);
    return () => observer.disconnect();
  }, [text]);

  return (
    <span ref={ref} style={box ? WHOLE_NAME : FLOWING_NAME}>
      {children}
    </span>
  );
}

function withWholeNames(text: string, name: string | null): React.ReactNode {
  if (!name) return text;
  const [first, ...rest] = text.split(name);
  return [
    first,
    ...rest.flatMap((after, i) => {
      const stuck = after.match(/^\S*/)?.[0] ?? "";
      return [<WholeName key={i} text={name + stuck} />, after.slice(stuck.length)];
    }),
  ];
}

export function ConsistencyPanel({ session }: { session: Session }) {
  const ui = api.ui;
  const { mode, exposure, colour, window, referenceRule, busy, progress, runReferenceId, status, statusName, failures, statusModule } =
    session.store((s) => s);
  const selectedIds = api.stores.useCatalogStore((s) => s.selectedIds);
  api.stores.useCatalogStore((s) => s.activePhotoId);
  const photos = api.stores.useCatalogStore((s) => s.photos);
  const module = api.navigation.useCurrent();

  React.useEffect(() => {
    if (statusModule && statusModule !== module) session.clearResult();
  }, [module, statusModule, session]);

  const refId = busy ? runReferenceId : session.referenceId();
  const refLabel = refId ? (photos.find((p) => p.id === refId)?.filename ?? refId) : "none";
  const count = Math.max(0, selectedIds.size - (mode === "reference" ? 1 : 2));
  const enough = selectedIds.size >= MIN_PHOTOS[mode];
  const verb = mode === "reference" ? "Match" : "Smooth";
  const anything = exposure || colour;
  const label = !enough
    ? `Select ${COUNT_WORD[MIN_PHOTOS[mode]]} or more photos`
    : anything
      ? `${verb} ${plural(count, "photo")}`
      : "Turn on Exposure or White balance";
  const runTitle = !anything
    ? `Exposure and White balance are both off, so there is nothing to ${verb.toLowerCase()}`
    : mode === "reference"
      ? "Each photo gets one undoable step"
      : "Each photo gets one undoable step. The first and last frames anchor the sequence and stay as they are";
  const ruleText = REFERENCE_RULE_TEXT[referenceRule];

  return (
    <ui.Stack gap={8} style={{ padding: 12 }}>
      <ui.SegmentedControl
        value={mode}
        onChange={(value) => session.setMode(value === "sequence" ? "sequence" : "reference")}
        disabled={busy}
        options={[
          {
            value: "reference",
            label: "Reference",
            title: `Match every selected photo to one of them: ${ruleText}`,
          },
          {
            value: "sequence",
            label: "Sequence",
            title: "Even out a time-lapse or burst against itself in capture order: flicker goes, a slow change of light stays",
          },
        ]}
      />
      <ui.Stack gap={6}>
        <ui.Toggle
          checked={exposure}
          onChange={session.setExposure}
          disabled={busy}
          label="Exposure"
          ariaLabel="Exposure"
          title="Match brightness with the Exposure slider"
        />
        <ui.Toggle
          checked={colour}
          onChange={session.setColour}
          disabled={busy}
          label="White balance"
          ariaLabel="White balance"
          title="Match the colour cast with Temp and Tint"
        />
      </ui.Stack>
      {mode === "reference" ? (
        <ui.Text tone="muted" title={ruleText.charAt(0).toUpperCase() + ruleText.slice(1)}>
          Reference:{" "}
          <WholeName text={refLabel}>
            <ui.Text>{refLabel}</ui.Text>
          </WholeName>
        </ui.Text>
      ) : (
        <ui.Field label="Smoothing">
          <ui.Select
            value={String(window)}
            onChange={(value) => session.setWindow(Number(value))}
            options={WINDOWS.map((n) => ({ value: String(n), label: `${n} frames` }))}
            disabled={busy}
            title="How many frames each frame is averaged over. More evens out slower changes too"
          />
        </ui.Field>
      )}
      {busy ? (
        <ui.Row gap={8}>
          <ui.ProgressBar
            indeterminate={!progress?.done}
            value={progress ? progress.done / Math.max(1, progress.total) : 0}
            label={mode === "reference" ? "Matching" : "Smoothing"}
          />
          <ui.Button size="sm" onClick={session.stop} title="Stop and change nothing">
            Stop
          </ui.Button>
        </ui.Row>
      ) : (
        <ui.Button
          full
          variant="primary"
          disabled={!enough || !anything}
          onClick={() => void session.run()}
          title={runTitle}
        >
          {label}
        </ui.Button>
      )}
      {status && <ui.Text tone="muted">{withWholeNames(status, statusName)}</ui.Text>}
      {failures.length > 0 && (
        <ui.Stack gap={2}>
          {failures.map((f, i) => (
            <ui.Text key={i} tone="muted">
              {withWholeNames(`${f.filename}: ${f.reason}`, f.filename)}
            </ui.Text>
          ))}
        </ui.Stack>
      )}
    </ui.Stack>
  );
}
