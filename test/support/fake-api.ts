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
  PanelContribution,
  ProgressBarProps,
  RowProps,
  SafelightAPI,
  SegmentedControlProps,
  SelectProps,
  StackProps,
  ToggleProps,
} from "../../src/safelight";
import { EXTENSION_ID } from "../../src/session";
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
  /** Every applyParamPatches call, in order. */
  commits: { patches: { photoId: string; params: Partial<DevelopParams> }[]; label: string }[];
  /** Every render's photo and options, in order. */
  renders: { photoId: string; options?: FloatCaptureOptions }[];
  settings: Record<string, unknown>;
  select(ids: string[], active?: string | null): void;
  lookOf(id: string): DevelopParams;
  /** Hold every render until the returned function is called. */
  hold(): () => void;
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

export function fakeApi(photos: FakePhoto[]): Rig {
  const panels: PanelContribution[] = [];
  const commits: Rig["commits"] = [];
  const renders: Rig["renders"] = [];
  const settings: Record<string, unknown> = {};
  const looks = new Map(photos.map((p) => [p.id, { params: { ...BASE }, paramBag: p.bag ?? {} }]));
  const gate: { promise: Promise<void> | null } = { promise: null };

  const catalog = create<{ photos: CatalogPhoto[]; selectedIds: Set<string>; activePhotoId: string | null }>()(() => ({
    photos: photos.map(catalogPhoto),
    selectedIds: new Set<string>(),
    activePhotoId: null,
  }));

  const Button = ({ variant, size: _s, active: _a, full: _f, children, ...rest }: ButtonProps) =>
    React.createElement("button", { ...rest, "data-variant": variant }, children);
  const Toggle = ({ checked, onChange, label, ariaLabel }: ToggleProps) =>
    React.createElement(
      "label",
      null,
      React.createElement("input", { type: "checkbox", checked, "aria-label": ariaLabel, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked) }),
      label,
    );
  const SegmentedControl = ({ value, onChange, options }: SegmentedControlProps) =>
    React.createElement(
      "div",
      { role: "radiogroup" },
      options.map((o) =>
        React.createElement("button", { key: o.value, role: "radio", "aria-checked": o.value === value, title: o.title, onClick: () => onChange(o.value) }, o.label),
      ),
    );
  const Select = ({ value, onChange, options, disabled }: SelectProps) =>
    React.createElement(
      "select",
      { value, disabled, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) },
      (options ?? []).map((o) => React.createElement("option", { key: o.value, value: o.value }, o.label)),
    );
  const Field = ({ label, children }: FieldProps) => React.createElement("label", null, label, children);
  const ProgressBar = ({ value }: ProgressBarProps) => React.createElement("progress", { value }, null);
  const Row = ({ children }: RowProps) => React.createElement("div", null, children);
  const Stack = ({ children, style }: StackProps) => React.createElement("div", { style }, children);

  const members = {
    version: 1,
    extensionId: EXTENSION_ID,
    react: React,
    registerPanel: (c: PanelContribution) => void panels.push(c),
    settings: {
      get: <T>(key: string, fallback: T): T => (key in settings ? (settings[key] as T) : fallback),
      set: (key: string, value: unknown) => void (settings[key] = value),
    },
    stores: { useCatalogStore: catalog, create },
    library: { captureTimeMs },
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
      renderPhotoFloatFrame: async (photoId: string, params: DevelopParams, options?: FloatCaptureOptions) => {
        renders.push({ photoId, options });
        if (gate.promise) await gate.promise;
        const photo = photos.find((p) => p.id === photoId);
        return photo ? renderScene(photo.pixels, params) : null;
      },
    },
    ui: {
      tokens: { textPrimary: "var(--color-text-primary)", textMuted: "var(--color-text-muted)" },
      Button,
      Toggle,
      SegmentedControl,
      Select,
      Field,
      ProgressBar,
      Row,
      Stack,
    },
  };

  return {
    api: strict(members, "api") as unknown as SafelightAPI,
    panels,
    commits,
    renders,
    settings,
    select: (ids, active = null) => catalog.setState({ selectedIds: new Set(ids), activePhotoId: active }),
    lookOf: (id) => looks.get(id)!.params,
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
