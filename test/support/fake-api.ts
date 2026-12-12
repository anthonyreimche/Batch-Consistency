// A stand-in Safelight API for unit tests, over real React and zustand. It has
// only what this extension uses: reading any other member throws, naming it.
// Each photo renders through test/support/sim.ts from its stored look, and the
// catalogue's patches land on those looks, so a second run sees the first's.

import * as React from "react";
import { create } from "zustand";
import type {
  ButtonProps,
  CatalogPhoto,
  DevelopParams,
  ExifData,
  FieldProps,
  FloatCaptureOptions,
  NoticeOptions,
  PanelContribution,
  SettingsContribution,
  ProgressBarProps,
  RowProps,
  SafelightAPI,
  SegmentedControlProps,
  SelectProps,
  StackProps,
  TextProps,
  ToggleProps,
  WhiteBalanceModel,
} from "../../src/safelight";
import { EXTENSION_ID } from "../../src/session";
import en from "../../locales/en.json";
import { coreWhiteBalance } from "./core-wb";
import { renderScene, type Rgb } from "./sim";

export interface FakePhoto {
  id: string;
  pixels: Rgb[];
  exif?: CatalogPhoto["exif"];
  bag?: Record<string, unknown>;
}

export interface Rig {
  api: SafelightAPI;
  panels: PanelContribution[];
  /** Every registerSettings call, in order. */
  settingsSections: SettingsContribution[];
  /** Every applyParamPatches call, in order. */
  commits: { patches: { photoId: string; params: Partial<DevelopParams> }[]; label: string }[];
  /** Every render's photo and options, in order. */
  renders: { photoId: string; options?: FloatCaptureOptions }[];
  settings: Record<string, unknown>;
  /** Every api.ui.notify call, in order. */
  notices: NoticeOptions[];
  select(ids: string[], active?: string | null): void;
  /** Show another module, as the main window's tabs do. */
  goTo(module: string): void;
  lookOf(id: string): DevelopParams;
  /** Hold every render until the returned function is called. */
  hold(): () => void;
  /** Every key the extension asked api.i18n for, in any language. */
  asked: Set<string>;
}

/** A locale file's message: text, or plural forms picked by `count`. */
export type Message = string | Readonly<{ other: string } & Partial<Record<string, string>>>;

/** Fills `{name}` placeholders and picks a plural form the way core does. */
function format(message: Message, values: Readonly<Record<string, string | number>> | undefined, language: string): string {
  const count = values?.count;
  const text =
    typeof message === "string"
      ? message
      : typeof count === "number"
        ? (message[`=${count}`] ?? message[new Intl.PluralRules(language).select(count)] ?? message.other)
        : message.other;
  return text.replace(/\{(\w+)\}/g, (token, name: string) => (values?.[name] === undefined ? token : String(values[name])));
}

const BASE = { exposure: 0, temperature: 5500, tint: 0, contrast: 0 } as unknown as DevelopParams;

/** api.library.captureTimeMs for "YYYY:MM:DD HH:MM:SS" with optional sub-seconds. */
function captureTimeMs(exif: Pick<ExifData, "dateTimeOriginal" | "subSecTimeOriginal">): number | null {
  const m = exif.dateTimeOriginal?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const fraction = Number((exif.subSecTimeOriginal ?? "").slice(0, 3).padEnd(3, "0"));
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) + fraction;
}

function catalogPhoto(p: FakePhoto): CatalogPhoto {
  return { id: p.id, filename: `${p.id}.NEF`, dateCreated: 0, exif: p.exif ?? {} } as unknown as CatalogPhoto;
}

export interface FakeOptions {
  /** Core's white-balance model; the stand-in with core's numbers by default. */
  whiteBalance?: WhiteBalanceModel;
  language?: string;
  /** The language's locale file; a key it lacks falls back to en.json, then to the key. */
  messages?: Readonly<Record<string, Message>>;
}

export function fakeApi(photos: FakePhoto[], options: FakeOptions = {}): Rig {
  const { language = "en", messages = {} } = options;
  const asked = new Set<string>();
  const english: Readonly<Record<string, Message>> = en;
  const t = (key: string, values?: Readonly<Record<string, string | number>>): string => {
    asked.add(key);
    return format(messages[key] ?? english[key] ?? key, values, language);
  };
  const panels: PanelContribution[] = [];
  const settingsSections: SettingsContribution[] = [];
  const settingsListeners = new Set<(key: string, value: unknown) => void>();
  const commits: Rig["commits"] = [];
  const renders: Rig["renders"] = [];
  const settings: Record<string, unknown> = {};
  const notices: NoticeOptions[] = [];
  const looks = new Map(photos.map((p) => [p.id, { params: { ...BASE }, paramBag: p.bag ?? {} }]));
  const gate: { promise: Promise<void> | null } = { promise: null };

  const navigation = create<{ module: string }>()(() => ({ module: "library" }));

  const catalog = create<{ photos: CatalogPhoto[]; selectedIds: Set<string>; activePhotoId: string | null }>()(() => ({
    photos: photos.map(catalogPhoto),
    selectedIds: new Set<string>(),
    activePhotoId: null,
  }));

  const Button = ({ variant, size: _s, active: _a, full: _f, children, ...rest }: ButtonProps) =>
    React.createElement("button", { ...rest, "data-variant": variant }, children);
  const Toggle = ({ checked, onChange, label, ariaLabel, title, disabled }: ToggleProps) =>
    React.createElement(
      "label",
      { title },
      React.createElement("input", {
        type: "checkbox",
        checked,
        disabled,
        "aria-label": ariaLabel,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked),
      }),
      label,
    );
  const SegmentedControl = ({ value, onChange, options, disabled }: SegmentedControlProps) =>
    React.createElement(
      "div",
      { role: "radiogroup" },
      options.map((o) =>
        React.createElement(
          "button",
          { key: o.value, role: "radio", "aria-checked": o.value === value, title: o.title, disabled, onClick: () => onChange(o.value) },
          o.label,
        ),
      ),
    );
  const Select = ({ value, onChange, options, disabled, title }: SelectProps) =>
    React.createElement(
      "select",
      { value, disabled, title, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) },
      (options ?? []).map((o) => React.createElement("option", { key: o.value, value: o.value }, o.label)),
    );
  const Field = ({ label, children }: FieldProps) => React.createElement("label", null, label, children);
  const ProgressBar = ({ value, indeterminate }: ProgressBarProps) =>
    React.createElement("progress", indeterminate ? {} : { value }, null);
  const Row = ({ children }: RowProps) => React.createElement("div", { "data-kit": "row" }, children);
  const Stack = ({ children, style }: StackProps) => React.createElement("div", { "data-kit": "stack", style }, children);
  const Text = ({ tone = "primary", size = "sm", role, title, children }: TextProps) =>
    React.createElement("span", { role, title, "data-tone": tone, "data-size": size }, children);

  const members = {
    version: 1,
    extensionId: EXTENSION_ID,
    react: React,
    i18n: {
      t,
      useT: () => t,
      language: () => language,
      useLanguage: () => language,
      onChange: () => () => {},
    },
    registerPanel: (c: PanelContribution) => void panels.push(c),
    registerSettings: (c: SettingsContribution) => void settingsSections.push(c),
    settings: {
      get: <T>(key: string, fallback: T): T => (key in settings ? (settings[key] as T) : fallback),
      set: (key: string, value: unknown) => {
        settings[key] = value;
        for (const listener of settingsListeners) listener(key, value);
      },
      onChange: (listener: (key: string, value: unknown) => void) => {
        settingsListeners.add(listener);
        return () => void settingsListeners.delete(listener);
      },
    },
    stores: { useCatalogStore: catalog, create },
    library: { captureTimeMs },
    navigation: {
      current: () => navigation.getState().module,
      useCurrent: () => navigation((s) => s.module),
    },
    catalog: {
      getLook: async (id: string) => {
        const look = looks.get(id);
        if (!look) throw new Error(`photo ${id} is not in the catalogue`);
        return { params: { ...look.params }, paramBag: { ...look.paramBag } };
      },
      applyParamPatches: async (patches: { photoId: string; params: Partial<DevelopParams> }[], label: string) => {
        commits.push({ patches, label });
        for (const p of patches) {
          const look = looks.get(p.photoId)!;
          look.params = { ...look.params, ...p.params };
        }
        return patches.length;
      },
    },
    develop: {
      whiteBalance: options.whiteBalance ?? coreWhiteBalance,
      renderPhotoFloatFrame: async (photoId: string, params: DevelopParams, options?: FloatCaptureOptions) => {
        renders.push({ photoId, options });
        if (gate.promise) await gate.promise;
        const photo = photos.find((p) => p.id === photoId);
        return photo ? renderScene(photo.pixels, params) : null;
      },
    },
    ui: {
      tokens: { textMuted: "var(--color-text-muted)", textSm: "var(--sl-text-sm)" },
      Button,
      Toggle,
      SegmentedControl,
      Select,
      Field,
      ProgressBar,
      Row,
      Stack,
      Text,
      notify: (notice: string | NoticeOptions) => {
        notices.push(typeof notice === "string" ? { message: notice } : notice);
        return { update: () => {}, close: () => {} };
      },
    },
  };

  return {
    api: strict(members, "api") as unknown as SafelightAPI,
    panels,
    settingsSections,
    commits,
    renders,
    settings,
    notices,
    goTo: (module) => navigation.setState({ module }),
    select: (ids, active = null) => catalog.setState({ selectedIds: new Set(ids), activePhotoId: active }),
    lookOf: (id) => looks.get(id)!.params,
    asked,
    hold: () => {
      let release!: () => void;
      gate.promise = new Promise<void>((resolve) => (release = resolve));
      return () => {
        gate.promise = null;
        release();
      };
    },
  };
}

/** Wraps a plain object so reading a member it lacks throws, naming the member. */
function strict<T extends object>(target: T, path: string): T {
  return new Proxy(target, {
    get(obj, key, receiver) {
      if (typeof key === "symbol" || key === "then" || key === "toJSON") return Reflect.get(obj, key, receiver);
      if (!(key in obj)) throw new Error(`The fake API has no ${path}.${key}. Add it to test/support/fake-api.ts.`);
      const value: unknown = Reflect.get(obj, key, receiver);
      const isPlainObject = typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
      return isPlainObject && key !== "react" ? strict(value, `${path}.${key}`) : value;
    },
  });
}
