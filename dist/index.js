//#region src/rt.ts
var e, t;
function n(n) {
	t = n, e = n.react;
}
//#endregion
//#region src/sequence.ts
function r(e, t) {
	return e.map((e, n) => ({
		item: e,
		index: n,
		time: t(e) ?? Infinity
	})).sort((e, t) => e.time - t.time || e.index - t.index).map(({ item: e }) => e);
}
var i = (e) => e.reduce((e, t) => e + t, 0) / e.length;
function a(e, t) {
	let n = Math.max(0, Math.floor(t / 2));
	return e.map((t, r) => {
		let a = Math.min(n, r, e.length - 1 - r), o = e.slice(r - a, r + a + 1), s = o.map((e) => e.colour).filter((e) => e !== null);
		return {
			lum: i(o.map((e) => e.lum)),
			colour: t.colour && s.length ? {
				rb: i(s.map((e) => e.rb)),
				g: i(s.map((e) => e.g))
			} : null
		};
	});
}
//#endregion
//#region src/wb.ts
var o = () => t.develop.whiteBalance;
function s(e, t) {
	let [n, , r] = e.blackbodyLinear(t);
	return Math.log(r / n);
}
function c(e, t) {
	let [n, r, i] = e.blackbodyLinear(t);
	return Math.log(Math.sqrt(n * i) / r);
}
function l(e, t) {
	let n = o();
	return {
		rb: s(n, t.temperature) - s(n, e.temperature),
		g: Math.log(n.tintGain(t.tint) / n.tintGain(e.tint)) + (c(n, t.temperature) - c(n, e.temperature))
	};
}
var u = (e, t, n) => Math.min(n, Math.max(t, e));
function d(e, t, n) {
	let r = s(e, t) + n, i = Math.log(e.TEMPERATURE_MIN), a = Math.log(e.TEMPERATURE_MAX);
	if (r <= s(e, e.TEMPERATURE_MIN)) return e.TEMPERATURE_MIN;
	if (r >= s(e, e.TEMPERATURE_MAX)) return e.TEMPERATURE_MAX;
	for (let t = 0; t < 60; t++) {
		let t = (i + a) / 2;
		s(e, Math.exp(t)) < r ? i = t : a = t;
	}
	return Math.exp((i + a) / 2);
}
var f = .005;
function p(e, t, n) {
	let r = o(), i = Math.abs(t) < f ? e.temperature : u(Math.round(d(r, e.temperature, t) / 10) * 10, r.TEMPERATURE_MIN, r.TEMPERATURE_MAX), a = Math.log(r.tintGain(e.tint)) + n - (c(r, i) - c(r, e.temperature));
	return {
		temperature: i,
		tint: u(Math.round(r.tintForGreenGain(Math.exp(a))), -r.TINT_RANGE, r.TINT_RANGE)
	};
}
var m = .02, h = .01, g = .25, _ = 1.5, v = (e, t, n) => Math.min(n, Math.max(t, e)), y = (e) => Math.round(e * 100) / 100;
function b(e, t, n, r) {
	return Math.abs(t) >= r ? v(e / t, g, _) : n;
}
async function x(e, t, n, r) {
	let i = r.cap ?? 8, a = {
		exposure: e.exposure,
		temperature: e.temperature,
		tint: e.tint
	}, o = r.first ?? null, s = 1, c = 1, u = null, d = null;
	for (let e = 0; e < i; e++) {
		if (o ??= await n(a), !o) throw Error("Couldn't render the photo to measure it.");
		u && (s = b(o.lum - u.measured.lum, a.exposure - u.look.exposure, s, .01), o.colour && u.measured.colour && (c = b(o.colour.rb - u.measured.colour.rb, l(u.look, a).rb, c, .02)));
		let e = t.lum - o.lum, i = r.colour && t.colour && o.colour ? {
			have: o.colour,
			want: t.colour
		} : null, f = i ? i.want.rb - i.have.rb : 0, g = i ? i.want.g - i.have.g : 0, _ = !r.exposure || Math.abs(e) < m, x = !i || Math.abs(f) < h && Math.abs(g) < h;
		if (_ && x) return {
			look: a,
			measured: o,
			converged: !0
		};
		let S = (r.exposure ? Math.abs(e) : 0) + Math.abs(f) + Math.abs(g);
		(!d || S < d.error) && (d = {
			look: a,
			measured: o,
			error: S
		});
		let C = { ...a };
		if (_ || (C.exposure = v(y(a.exposure + e / s), -5, 5)), x || Object.assign(C, p(a, f / c, g)), C.exposure === a.exposure && C.temperature === a.temperature && C.tint === a.tint) return {
			look: a,
			measured: o,
			converged: !1
		};
		u = {
			look: a,
			measured: o
		}, a = C, o = null;
	}
	return {
		look: d.look,
		measured: d.measured,
		converged: !1
	};
}
//#endregion
//#region src/engine.ts
function S(e, t, n) {
	return `${e === "reference" ? "Match" : "Smooth"} ${t && n ? "exposure and colour" : t ? "exposure" : "colour"}`;
}
var C = (e) => (e instanceof Error ? e.message : String(e)) || "Unknown error", w = () => new Promise((e) => setTimeout(e, 0)), T = (e) => ({
	exposure: e.exposure,
	temperature: e.temperature,
	tint: e.tint
});
function E(e, t) {
	let n = t?.key.replace(/\{(\w+)\}/g, (e, n) => t.values?.[n] ?? e);
	return {
		changed: 0,
		total: e,
		failures: [],
		cancelled: !1,
		unsettled: 0,
		...t ? {
			error: n,
			errorMessage: t
		} : {}
	};
}
async function D(e, t) {
	if (!e.exposure && !e.colour) return E(0, { key: "Choose exposure, colour or both." });
	let n = [...new Set(e.ids)], i = [], o = (e, n) => i.push({
		filename: t.nameOf(e),
		reason: C(n)
	}), s = (e, n) => t.measure(e, n.params, n.paramBag), c, l = !1, u, d = 0, f = 0, p = () => e.onProgress?.(++f, d);
	if (e.mode === "reference") {
		let r = e.referenceId;
		if (n.length < 2 || !r || !n.includes(r)) return E(0, { key: "Select at least two photos." });
		let i = n.filter((e) => e !== r);
		u = i.length, d = u + 1;
		let a = await s(r, await t.getLook(r)).catch(() => null);
		if (!a) return E(u, {
			key: "Couldn't render the reference photo, {name}.",
			values: { name: t.nameOf(r) }
		});
		p(), l = e.colour && a.colour === null, c = [];
		for (let e of i) try {
			c.push({
				id: e,
				look: await t.getLook(e),
				target: a
			});
		} catch (t) {
			o(e, t);
		}
	} else {
		if (n.length < 3) return E(0, { key: "Select at least three photos for a sequence." });
		let l = r(n, t.timeOf);
		u = l.length, d = 2 * u;
		let m = [];
		for (let n of l) {
			if (e.signal?.aborted) return {
				...E(u),
				failures: i,
				cancelled: !0
			};
			try {
				let e = await t.getLook(n), r = await s(n, e);
				if (!r) throw Error("Couldn't render the photo to measure it.");
				m.push({
					id: n,
					look: e,
					first: r
				});
			} catch (e) {
				o(n, e);
			}
			p(), await w();
		}
		let h = a(m.map((e) => e.first), e.window);
		f += u - m.length, c = m.map((e, t) => ({
			...e,
			target: h[t]
		}));
	}
	let m = [], h = 0;
	for (let t of c) {
		if (e.signal?.aborted) return {
			...E(u),
			failures: i,
			cancelled: !0
		};
		try {
			let n = T(t.look.params), r = await x(n, t.target, (e) => s(t.id, {
				...t.look,
				params: {
					...t.look.params,
					...e
				}
			}), {
				exposure: e.exposure,
				colour: e.colour,
				first: t.first
			});
			r.converged || h++;
			let i = {};
			e.exposure && r.look.exposure !== n.exposure && (i.exposure = r.look.exposure), e.colour && (r.look.temperature !== n.temperature || r.look.tint !== n.tint) && (i.temperature = r.look.temperature, i.tint = r.look.tint), Object.keys(i).length && m.push({
				photoId: t.id,
				params: i
			});
		} catch (e) {
			o(t.id, e);
		}
		p(), await w();
	}
	return e.signal?.aborted ? {
		...E(u),
		failures: i,
		cancelled: !0
	} : {
		changed: m.length ? await t.commit(m, S(e.mode, e.exposure, e.colour)) : 0,
		total: u,
		failures: i,
		cancelled: !1,
		unsettled: h,
		...l ? { colourSkipped: l } : {}
	};
}
//#endregion
//#region src/measure.ts
var O = 2 ** -12, k = .98, A = .01, j = 8, M = .02;
function N(e) {
	let t = e.width * e.height;
	if (t === 0) return null;
	let { data: n } = e, r = 0, i = 0, a = 0, o = 0, s = 0;
	for (let e = 0; e < t; e++) {
		let t = n[e * 4], c = n[e * 4 + 1], l = n[e * 4 + 2], u = .2126 * t + .7152 * c + .0722 * l;
		r += Math.log2(Math.max(u, O)), u > A && Math.max(t, c, l) < k && Math.min(t, c, l) > 0 && (i += t, a += c, o += l, s++);
	}
	let c = s >= Math.max(j, t * M);
	return {
		lum: r / t,
		colour: c ? {
			rb: Math.log(i / o),
			g: Math.log(a / Math.sqrt(i * o))
		} : null
	};
}
//#endregion
//#region src/session.ts
var P = "batch-consistency", F = [
	3,
	5,
	7,
	9,
	15,
	25
], I = {
	reference: 2,
	sequence: 3
}, L = {
	active: "the active photo when it's selected, else the first selected",
	first: "the photo selected first"
}, R = [{
	key: "reference",
	label: "Reference photo",
	type: "select",
	default: "active",
	options: [{
		value: "active",
		label: "The active photo"
	}, {
		value: "first",
		label: "The photo selected first"
	}]
}], z = (e) => e === "first" ? "first" : "active";
function B(e, t, n, r) {
	if (e.errorMessage) return r(e.errorMessage.key, e.errorMessage.values);
	if (e.error) return e.error;
	if (e.cancelled) return r("Stopped. Nothing was changed.");
	let i = e.failures.length >= e.total, a = e.changed === 0 && !e.unsettled && !e.failures.length, o = n, s = [i ? r("No photos were matched.") : e.changed > 0 ? t === "reference" ? r("Matched {count} photos to {name}.", {
		count: e.changed,
		name: o
	}) : r("Smoothed {count} photos.", { count: e.changed }) : a ? t === "reference" ? r("Every photo already matches {name}.", { name: o }) : r("The sequence is already even.") : r("Nothing was changed.")];
	return e.colourSkipped && s.push(r("The colour of {name} couldn't be read, so white balance was left alone.", { name: o })), e.unsettled && s.push(r("{count} photos reached the end of a slider before matching.", { count: e.unsettled })), e.failures.length && s.push(r("{count} couldn't be matched.", { count: e.failures.length })), s.join(" ");
}
var V = (e, t) => e.map((e) => ({
	...e,
	reason: t(e.reason)
})), H = (e) => !!(e.error || e.failures.length || e.unsettled || e.colourSkipped), U = (e, t) => e.activePhotoId === t.activePhotoId && e.selectedIds.size === t.selectedIds.size && [...e.selectedIds].every((e) => t.selectedIds.has(e));
function W(e) {
	let t = e.stores.useCatalogStore, n = (t, n) => e.settings.get(t, n), r = e.stores.create()(() => ({
		mode: n("mode", "reference") === "sequence" ? "sequence" : "reference",
		exposure: n("exposure", !0),
		colour: n("colour", !0),
		window: n("window", 7),
		referenceRule: z(n("reference", "active")),
		busy: !1,
		progress: null,
		runReferenceId: null,
		status: "",
		statusName: null,
		failures: [],
		statusModule: null
	})), i = null, a = (e) => t.getState().photos.find((t) => t.id === e), o = (e) => a(e)?.filename ?? e, s = {
		getLook: (t) => e.catalog.getLook(t),
		measure: async (t, n, r) => {
			let i = await e.develop.renderPhotoFloatFrame(t, n, {
				point: "output",
				paramBag: r
			});
			return i ? N(i) : null;
		},
		commit: (t, n) => e.catalog.applyParamPatches(t, n),
		nameOf: o,
		timeOf: (t) => {
			let n = a(t);
			return n ? e.library.captureTimeMs(n.exif) ?? n.dateCreated : null;
		}
	};
	function c() {
		let { selectedIds: e, activePhotoId: n } = t.getState();
		return r.getState().referenceRule === "active" && n && e.has(n) ? n : e.values().next().value ?? null;
	}
	let l = () => {
		(r.getState().status || r.getState().failures.length) && r.setState({
			status: "",
			statusName: null,
			failures: [],
			statusModule: null
		});
	};
	t.subscribe((e, t) => {
		!r.getState().busy && !U(e, t) && l();
	}), e.settings.onChange((e, t) => {
		if (e !== "reference") return;
		let n = z(t);
		n !== r.getState().referenceRule && (r.setState({ referenceRule: n }), r.getState().busy || l());
	});
	let u = (n, i, a, o, s) => {
		U(s, t.getState()) ? r.setState({
			status: n,
			statusName: i,
			failures: V(a, e.i18n.t)
		}) : e.ui.notify({
			message: n,
			tone: o
		});
	}, d = (t, n) => {
		r.getState().busy || r.getState()[t] === n || (r.setState({ [t]: n }), e.settings.set(t, n), l());
	};
	return {
		store: r,
		referenceId: c,
		async run() {
			if (r.getState().busy) return;
			let { mode: n, exposure: a, colour: l, window: d } = r.getState(), f = c(), { selectedIds: p, activePhotoId: m } = t.getState(), h = {
				selectedIds: new Set(p),
				activePhotoId: m
			};
			i = new AbortController(), r.setState({
				busy: !0,
				progress: null,
				runReferenceId: f,
				status: "",
				statusName: null,
				failures: [],
				statusModule: null
			});
			try {
				let c = await D({
					mode: n,
					ids: [...t.getState().selectedIds],
					referenceId: f ?? void 0,
					exposure: a,
					colour: l,
					window: d,
					signal: i.signal,
					onProgress: (e, t) => r.setState({ progress: {
						done: e,
						total: t
					} })
				}, s), p = f ? o(f) : null;
				u(B(c, n, p ?? "", e.i18n.t), p, c.failures, H(c) ? "warning" : "info", h);
			} catch (t) {
				u(e.i18n.t("The run failed: {reason}", { reason: t instanceof Error ? t.message : String(t) }), null, [], "error", h);
			} finally {
				i = null, r.setState({
					busy: !1,
					progress: null,
					runReferenceId: null,
					statusModule: e.navigation.current()
				});
			}
		},
		stop: () => i?.abort(),
		clearResult: l,
		setMode: (e) => d("mode", e),
		setExposure: (e) => d("exposure", e),
		setColour: (e) => d("colour", e),
		setWindow: (e) => d("window", e)
	};
}
//#endregion
//#region src/Panel.tsx
var G = {
	2: "Select two or more photos",
	3: "Select three or more photos"
}, K = {
	active: {
		mode: `Match every selected photo to one of them: ${L.active}`,
		readout: L.active.charAt(0).toUpperCase() + L.active.slice(1)
	},
	first: {
		mode: `Match every selected photo to one of them: ${L.first}`,
		readout: L.first.charAt(0).toUpperCase() + L.first.slice(1)
	}
}, q = {
	display: "inline-block",
	maxWidth: "100%",
	overflowWrap: "anywhere"
}, J = {
	display: "inline",
	overflowWrap: "anywhere"
};
function Y(e) {
	let t = e.parentElement;
	for (; t && ["inline", "contents"].includes(getComputedStyle(t).display);) t = t.parentElement;
	return t;
}
function X(e, t, n) {
	let r = e.style.cssText;
	Object.assign(e.style, t);
	let i = n();
	return e.style.cssText = r, i;
}
function ee(e, t, n) {
	if (X(e, {
		display: "inline-block",
		maxWidth: "none",
		whiteSpace: "nowrap"
	}, () => e.getBoundingClientRect().width) <= n) return !0;
	let r = () => t.getBoundingClientRect().height;
	return X(e, q, r) <= X(e, J, r);
}
function Z({ text: t, children: n = t }) {
	let r = e.useRef(null), [i, a] = e.useState(!0);
	return e.useLayoutEffect(() => {
		let e = r.current, t = e && Y(e);
		if (!e || !t) return;
		let n = () => {
			let n = getComputedStyle(t), r = t.clientWidth - parseFloat(n.paddingLeft || "0") - parseFloat(n.paddingRight || "0");
			r > 0 && a(ee(e, t, r));
		};
		n();
		let i = new ResizeObserver(n);
		return i.observe(t), i.observe(e), () => i.disconnect();
	}, [t]), /* @__PURE__ */ e.createElement("span", {
		ref: r,
		style: i ? q : J
	}, n);
}
function Q(t, n) {
	if (!n) return t;
	let [r, ...i] = t.split(n);
	return [r, ...i.flatMap((t, r) => {
		let i = t.match(/^\S*/)?.[0] ?? "";
		return [/* @__PURE__ */ e.createElement(Z, {
			key: r,
			text: n + i
		}), t.slice(i.length)];
	})];
}
function te({ session: n }) {
	let r = t.ui, { mode: i, exposure: a, colour: o, window: s, referenceRule: c, busy: l, progress: u, runReferenceId: d, status: f, statusName: p, failures: m, statusModule: h } = n.store((e) => e), g = t.stores.useCatalogStore((e) => e.selectedIds);
	t.stores.useCatalogStore((e) => e.activePhotoId);
	let _ = t.stores.useCatalogStore((e) => e.photos), v = t.navigation.useCurrent(), y = t.i18n.useT();
	e.useEffect(() => {
		h && h !== v && n.clearResult();
	}, [
		v,
		h,
		n
	]);
	let b = l ? d : n.referenceId(), x = b ? _.find((e) => e.id === b)?.filename ?? b : y("none"), S = Math.max(0, g.size - (i === "reference" ? 1 : 2)), C = g.size >= I[i], w = a || o, T = C ? w ? y(i === "reference" ? "Match {count} photos" : "Smooth {count} photos", { count: S }) : y("Turn on Exposure or White balance") : y(G[I[i]]), E = y(w ? i === "reference" ? "Each photo gets one undoable step" : "Each photo gets one undoable step. The first and last frames anchor the sequence and stay as they are" : i === "reference" ? "Exposure and White balance are both off, so there is nothing to match" : "Exposure and White balance are both off, so there is nothing to smooth"), D = K[c], [O, k = ""] = y("Reference: {name}").split("{name}");
	return /* @__PURE__ */ e.createElement(r.Stack, {
		gap: 8,
		style: { padding: 12 }
	}, /* @__PURE__ */ e.createElement(r.SegmentedControl, {
		value: i,
		onChange: (e) => n.setMode(e === "sequence" ? "sequence" : "reference"),
		disabled: l,
		options: [{
			value: "reference",
			label: y("Reference"),
			title: y(D.mode)
		}, {
			value: "sequence",
			label: y("Sequence"),
			title: y("Even out a time-lapse or burst against itself in capture order: flicker goes, a slow change of light stays")
		}]
	}), /* @__PURE__ */ e.createElement(r.Stack, { gap: 6 }, /* @__PURE__ */ e.createElement(r.Toggle, {
		checked: a,
		onChange: n.setExposure,
		disabled: l,
		label: y("Exposure"),
		ariaLabel: y("Exposure"),
		title: y("Match brightness with the Exposure slider")
	}), /* @__PURE__ */ e.createElement(r.Toggle, {
		checked: o,
		onChange: n.setColour,
		disabled: l,
		label: y("White balance"),
		ariaLabel: y("White balance"),
		title: y("Match the colour cast with Temp and Tint")
	})), i === "reference" ? /* @__PURE__ */ e.createElement(r.Text, {
		tone: "muted",
		title: y(D.readout)
	}, O, /* @__PURE__ */ e.createElement(Z, { text: x }, /* @__PURE__ */ e.createElement(r.Text, null, x)), k) : /* @__PURE__ */ e.createElement(r.Field, { label: y("Smoothing") }, /* @__PURE__ */ e.createElement(r.Select, {
		value: String(s),
		onChange: (e) => n.setWindow(Number(e)),
		options: F.map((e) => ({
			value: String(e),
			label: y("{count} frames", { count: e })
		})),
		disabled: l,
		title: y("How many frames each frame is averaged over. More evens out slower changes too")
	})), l ? /* @__PURE__ */ e.createElement(r.Row, { gap: 8 }, /* @__PURE__ */ e.createElement(r.ProgressBar, {
		indeterminate: !u?.done,
		value: u ? u.done / Math.max(1, u.total) : 0,
		label: y(i === "reference" ? "Matching" : "Smoothing")
	}), /* @__PURE__ */ e.createElement(r.Button, {
		size: "sm",
		onClick: n.stop,
		title: y("Stop and change nothing")
	}, y("Stop"))) : /* @__PURE__ */ e.createElement(r.Button, {
		full: !0,
		variant: "primary",
		disabled: !C || !w,
		onClick: () => void n.run(),
		title: E
	}, T), f && /* @__PURE__ */ e.createElement(r.Text, { tone: "muted" }, Q(f, p)), m.length > 0 && /* @__PURE__ */ e.createElement(r.Stack, { gap: 2 }, m.map((t, n) => /* @__PURE__ */ e.createElement(r.Text, {
		key: n,
		tone: "muted"
	}, Q(y("{name}: {reason}", {
		name: t.filename,
		reason: t.reason
	}), t.filename)))));
}
//#endregion
//#region src/index.tsx
var $ = `${P}.panel`;
function ne(t) {
	n(t);
	let r = W(t);
	t.registerPanel({
		id: $,
		title: "Batch Consistency",
		component: () => /* @__PURE__ */ e.createElement(te, { session: r }),
		defaultDock: {
			module: "library",
			direction: "right",
			order: 5,
			width: 300,
			height: 260
		}
	}), t.registerSettings({
		title: "Batch Consistency",
		keywords: [
			"reference",
			"match",
			"active photo"
		],
		fields: R
	});
}
//#endregion
export { $ as PANEL_ID, ne as activate };

//# sourceMappingURL=index.js.map