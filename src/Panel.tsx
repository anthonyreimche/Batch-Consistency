// Batch Consistency, a Safelight extension (GPL-3.0-or-later).
//
// The Library panel: what to even out and how, the reference, and the run.

import { api, React } from "./rt";
import { MIN_PHOTOS, REFERENCE_RULE_TEXT, WINDOWS, type ReferenceRule, type Session } from "./session";

/** What the run button asks for while too few photos are selected, by the fewest a mode runs on. */
const TOO_FEW: Record<number, string> = { 2: "Select two or more photos", 3: "Select three or more photos" };

/** How each rule picks the reference, as the Reference option's tooltip and the readout's say it. */
const RULE_TIPS: Record<ReferenceRule, { mode: string; readout: string }> = {
  active: {
    mode: `Match every selected photo to one of them: ${REFERENCE_RULE_TEXT.active}`,
    readout: REFERENCE_RULE_TEXT.active.charAt(0).toUpperCase() + REFERENCE_RULE_TEXT.active.slice(1),
  },
  first: {
    mode: `Match every selected photo to one of them: ${REFERENCE_RULE_TEXT.first}`,
    readout: REFERENCE_RULE_TEXT.first.charAt(0).toUpperCase() + REFERENCE_RULE_TEXT.first.slice(1),
  },
};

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
  const t = api.i18n.useT();

  React.useEffect(() => {
    if (statusModule && statusModule !== module) session.clearResult();
  }, [module, statusModule, session]);

  const refId = busy ? runReferenceId : session.referenceId();
  const refLabel = refId ? (photos.find((p) => p.id === refId)?.filename ?? refId) : t("none");
  const count = Math.max(0, selectedIds.size - (mode === "reference" ? 1 : 2));
  const enough = selectedIds.size >= MIN_PHOTOS[mode];
  const anything = exposure || colour;
  const label = !enough
    ? t(TOO_FEW[MIN_PHOTOS[mode]])
    : anything
      ? t(mode === "reference" ? "Match {count} photos" : "Smooth {count} photos", { count })
      : t("Turn on Exposure or White balance");
  const runTitle = !anything
    ? t(
        mode === "reference"
          ? "Exposure and White balance are both off, so there is nothing to match"
          : "Exposure and White balance are both off, so there is nothing to smooth",
      )
    : mode === "reference"
      ? t("Each photo gets one undoable step")
      : t("Each photo gets one undoable step. The first and last frames anchor the sequence and stay as they are");
  const ruleTips = RULE_TIPS[referenceRule];
  const [beforeName, afterName = ""] = t("Reference: {name}").split("{name}");

  return (
    <ui.Stack gap={8} style={{ padding: 12 }}>
      <ui.SegmentedControl
        value={mode}
        onChange={(value) => session.setMode(value === "sequence" ? "sequence" : "reference")}
        disabled={busy}
        options={[
          {
            value: "reference",
            label: t("Reference"),
            title: t(ruleTips.mode),
          },
          {
            value: "sequence",
            label: t("Sequence"),
            title: t("Even out a time-lapse or burst against itself in capture order: flicker goes, a slow change of light stays"),
          },
        ]}
      />
      <ui.Stack gap={6}>
        <ui.Toggle
          checked={exposure}
          onChange={session.setExposure}
          disabled={busy}
          label={t("Exposure")}
          ariaLabel={t("Exposure")}
          title={t("Match brightness with the Exposure slider")}
        />
        <ui.Toggle
          checked={colour}
          onChange={session.setColour}
          disabled={busy}
          label={t("White balance")}
          ariaLabel={t("White balance")}
          title={t("Match the colour cast with Temp and Tint")}
        />
      </ui.Stack>
      {mode === "reference" ? (
        <ui.Text tone="muted" title={t(ruleTips.readout)}>
          {beforeName}
          <WholeName text={refLabel}>
            <ui.Text>{refLabel}</ui.Text>
          </WholeName>
          {afterName}
        </ui.Text>
      ) : (
        <ui.Field label={t("Smoothing")}>
          <ui.Select
            value={String(window)}
            onChange={(value) => session.setWindow(Number(value))}
            options={WINDOWS.map((n) => ({ value: String(n), label: t("{count} frames", { count: n }) }))}
            disabled={busy}
            title={t("How many frames each frame is averaged over. More evens out slower changes too")}
          />
        </ui.Field>
      )}
      {busy ? (
        <ui.Row gap={8}>
          <ui.ProgressBar
            indeterminate={!progress?.done}
            value={progress ? progress.done / Math.max(1, progress.total) : 0}
            label={mode === "reference" ? t("Matching") : t("Smoothing")}
          />
          <ui.Button size="sm" onClick={session.stop} title={t("Stop and change nothing")}>
            {t("Stop")}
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
              {withWholeNames(t("{name}: {reason}", { name: f.filename, reason: f.reason }), f.filename)}
            </ui.Text>
          ))}
        </ui.Stack>
      )}
    </ui.Stack>
  );
}
