//#region src/rt.ts
var e, t;
function n(n) {
	t = n, e = n.react;
}
//#endregion
//#region src/sequence.ts
var r = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/;
function i(e) {
	let t = e.dateTimeOriginal ? r.exec(e.dateTimeOriginal.trim()) : null;
	if (!t) return null;
	let [n, i, a, o, s, c] = t.slice(1).map(Number);
	if (i < 1 || i > 12 || a < 1 || a > 31 || o > 23 || s > 59 || c > 59) return null;
	let l = (e.subSecTimeOriginal ?? "").replace(/\D/g, "").slice(0, 3).padEnd(3, "0");
	return Date.UTC(n, i - 1, a, o, s, c) + Number(l);
}
function a(e, t) {
	return e.map((e, n) => ({
		item: e,
		index: n,
		time: t(e) ?? Infinity
	})).sort((e, t) => e.time - t.time || e.index - t.index).map(({ item: e }) => e);
}
var o = (e) => e.reduce((e, t) => e + t, 0) / e.length;
function s(e, t) {
	let n = Math.max(0, Math.floor(t / 2));
	return e.map((t, r) => {
		let i = Math.min(n, r, e.length - 1 - r), a = e.slice(r - i, r + i + 1), s = a.map((e) => e.colour).filter((e) => e !== null);
		return {
			lum: o(a.map((e) => e.lum)),
			colour: t.colour && s.length ? {
				rb: o(s.map((e) => e.rb)),
				g: o(s.map((e) => e.g))
			} : null
		};
	});
}
//#endregion
//#region src/wb.ts
var c = 2e3, l = 5e4, u = -150, d = .6;
function f(e) {
	return e <= .04045 ? e / 12.92 : ((e + .055) / 1.055) ** 2.4;
}
function p(e) {
	let t = Math.min(5e4, Math.max(1e3, e)) / 100, n, r, i;
	t <= 66 ? (n = 255, r = 99.4708025861 * Math.log(t) - 161.1195681661) : (n = 329.698727446 * (t - 60) ** -.1332047592, r = 288.1221695283 * (t - 60) ** -.0755148492), i = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
	let a = (e) => f(Math.min(1, Math.max(8e-4, e / 255)));
	return [
		a(n),
		a(r),
		a(i)
	];
}
function m(e) {
	let [t, , n] = p(e);
	return Math.log(n / t);
}
function h(e) {
	let [t, n, r] = p(e);
	return Math.log(Math.sqrt(t * r) / n);
}
var g = (e) => 1 - e / 150 * d;
function _(e, t) {
	return {
		rb: m(t.temperature) - m(e.temperature),
		g: Math.log(g(t.tint) / g(e.tint)) + (h(t.temperature) - h(e.temperature))
	};
}
var v = (e, t, n) => Math.min(n, Math.max(t, e));
function y(e, t) {
	let n = m(e) + t, r = Math.log(c), i = Math.log(l);
	if (n <= m(2e3)) return c;
	if (n >= m(5e4)) return l;
	for (let e = 0; e < 60; e++) {
		let e = (r + i) / 2;
		m(Math.exp(e)) < n ? r = e : i = e;
	}
	return Math.exp((r + i) / 2);
}
var b = .005;
function x(e, t, n) {
	let r = Math.abs(t) < b ? e.temperature : v(Math.round(y(e.temperature, t) / 10) * 10, c, l), i = Math.log(g(e.tint)) + n - (h(r) - h(e.temperature));
	return {
		temperature: r,
		tint: v(Math.round((1 - Math.exp(i)) * (150 / d)), u, 150)
	};
}
var S = .02, C = .01, w = .25, T = 1.5, E = (e, t, n) => Math.min(n, Math.max(t, e)), D = (e) => Math.round(e * 100) / 100;
function O(e, t, n, r) {
	return Math.abs(t) >= r ? E(e / t, w, T) : n;
}
async function k(e, t, n, r) {
	let i = r.cap ?? 8, a = {
		exposure: e.exposure,
		temperature: e.temperature,
		tint: e.tint
	}, o = r.first ?? null, s = 1, c = 1, l = null, u = null;
	for (let e = 0; e < i; e++) {
		if (o ??= await n(a), !o) throw Error("Couldn't render the photo to measure it.");
		l && (s = O(o.lum - l.measured.lum, a.exposure - l.look.exposure, s, .01), o.colour && l.measured.colour && (c = O(o.colour.rb - l.measured.colour.rb, _(l.look, a).rb, c, .02)));
		let e = t.lum - o.lum, i = r.colour && t.colour && o.colour ? {
			have: o.colour,
			want: t.colour
		} : null, d = i ? i.want.rb - i.have.rb : 0, f = i ? i.want.g - i.have.g : 0, p = !r.exposure || Math.abs(e) < S, m = !i || Math.abs(d) < C && Math.abs(f) < C;
		if (p && m) return {
			look: a,
			measured: o,
			converged: !0
		};
		let h = (r.exposure ? Math.abs(e) : 0) + Math.abs(d) + Math.abs(f);
		(!u || h < u.error) && (u = {
			look: a,
			measured: o,
			error: h
		});
		let g = { ...a };
		if (p || (g.exposure = E(D(a.exposure + e / s), -5, 5)), m || Object.assign(g, x(a, d / c, f)), g.exposure === a.exposure && g.temperature === a.temperature && g.tint === a.tint) return {
			look: a,
			measured: o,
			converged: !1
		};
		l = {
			look: a,
			measured: o
		}, a = g, o = null;
	}
	return {
		look: u.look,
		measured: u.measured,
		converged: !1
	};
}
//#endregion
//#region src/engine.ts
function A(e, t, n) {
	return `${e === "reference" ? "Match" : "Smooth"} ${t && n ? "exposure and colour" : t ? "exposure" : "colour"}`;
}
var j = (e) => (e instanceof Error ? e.message : String(e)) || "Unknown error", M = () => new Promise((e) => setTimeout(e, 0)), N = (e) => ({
	exposure: e.exposure,
	temperature: e.temperature,
	tint: e.tint
});
function P(e, t) {
	return {
		changed: 0,
		total: e,
		failures: [],
		cancelled: !1,
		unsettled: 0,
		...t ? { error: t } : {}
	};
}
async function F(e, t) {
	if (!e.exposure && !e.colour) return P(0, "Choose exposure, colour or both.");
	let n = [...new Set(e.ids)], r = [], i = (e, n) => r.push({
		filename: t.nameOf(e),
		reason: j(n)
	}), o = (e, n) => t.measure(e, n.params, n.paramBag), c, l = !1, u, d = 0, f = 0, p = () => e.onProgress?.(++f, d);
	if (e.mode === "reference") {
		let r = e.referenceId;
		if (n.length < 2 || !r || !n.includes(r)) return P(0, "Select at least two photos.");
		let a = n.filter((e) => e !== r);
		u = a.length, d = u;
		let s = await o(r, await t.getLook(r)).catch(() => null);
		if (!s) return P(u, `Couldn't render the reference photo, ${t.nameOf(r)}.`);
		l = e.colour && s.colour === null, c = [];
		for (let e of a) try {
			c.push({
				id: e,
				look: await t.getLook(e),
				target: s
			});
		} catch (t) {
			i(e, t);
		}
	} else {
		if (n.length < 3) return P(0, "Select at least three photos for a sequence.");
		let l = a(n, t.timeOf);
		u = l.length, d = 2 * u;
		let m = [];
		for (let n of l) {
			if (e.signal?.aborted) return {
				...P(u),
				failures: r,
				cancelled: !0
			};
			try {
				let e = await t.getLook(n), r = await o(n, e);
				if (!r) throw Error("Couldn't render the photo to measure it.");
				m.push({
					id: n,
					look: e,
					first: r
				});
			} catch (e) {
				i(n, e);
			}
			p(), await M();
		}
		let h = s(m.map((e) => e.first), e.window);
		f += u - m.length, c = m.map((e, t) => ({
			...e,
			target: h[t]
		}));
	}
	let m = [], h = 0;
	for (let t of c) {
		if (e.signal?.aborted) return {
			...P(u),
			failures: r,
			cancelled: !0
		};
		try {
			let n = N(t.look.params), r = await k(n, t.target, (e) => o(t.id, {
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
			i(t.id, e);
		}
		p(), await M();
	}
	return e.signal?.aborted ? {
		...P(u),
		failures: r,
		cancelled: !0
	} : {
		changed: m.length ? await t.commit(m, A(e.mode, e.exposure, e.colour)) : 0,
		total: u,
		failures: r,
		cancelled: !1,
		unsettled: h,
		...l ? { colourSkipped: l } : {}
	};
}
//#endregion
//#region src/measure.ts
var I = 2 ** -12, L = .98, R = .01, z = 8, B = .02;
function V(e) {
	let t = e.width * e.height;
	if (t === 0) return null;
	let { data: n } = e, r = 0, i = 0, a = 0, o = 0, s = 0;
	for (let e = 0; e < t; e++) {
		let t = n[e * 4], c = n[e * 4 + 1], l = n[e * 4 + 2], u = .2126 * t + .7152 * c + .0722 * l;
		r += Math.log2(Math.max(u, I)), u > R && Math.max(t, c, l) < L && Math.min(t, c, l) > 0 && (i += t, a += c, o += l, s++);
	}
	let c = s >= Math.max(z, t * B);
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
var H = "batch-consistency", U = [
	3,
	5,
	7,
	9,
	15,
	25
], W = {
	reference: 2,
	sequence: 3
}, G = (e, t) => `${e} ${t}${e === 1 ? "" : "s"}`;
function K(e, t, n) {
	if (e.error) return e.error;
	if (e.cancelled) return "Stopped. Nothing was changed.";
	let r = [e.failures.length >= e.total ? "No photos were matched." : e.changed === 0 ? t === "reference" ? `Every photo already matches ${n}.` : "The sequence is already even." : t === "reference" ? `Matched ${G(e.changed, "photo")} to ${n}.` : `Smoothed ${G(e.changed, "photo")}.`];
	return e.colourSkipped && r.push(`The colour of ${n} couldn't be read, so white balance was left alone.`), e.unsettled && r.push(`${G(e.unsettled, "photo")} reached the end of a slider before matching.`), e.failures.length && r.push(`${e.failures.length} couldn't be matched.`), r.join(" ");
}
function q(e) {
	let t = e.stores.useCatalogStore, n = (t, n) => e.settings.get(t, n), r = e.stores.create()(() => ({
		mode: n("mode", "reference") === "sequence" ? "sequence" : "reference",
		exposure: n("exposure", !0),
		colour: n("colour", !0),
		window: n("window", 7),
		busy: !1,
		progress: null,
		status: "",
		failures: []
	})), a = null, o = (e) => t.getState().photos.find((t) => t.id === e), s = (e) => o(e)?.filename ?? e, c = {
		getLook: (t) => e.catalog.getLook(t),
		measure: async (t, n, r) => {
			let i = await e.develop.renderPhotoFloatFrame(t, n, {
				point: "output",
				paramBag: r
			});
			return i ? V(i) : null;
		},
		commit: (t, n) => e.catalog.applyParamPatches(t, n),
		nameOf: s,
		timeOf: (e) => {
			let t = o(e);
			return t ? i(t.exif) ?? t.dateCreated : null;
		}
	};
	function l() {
		let { selectedIds: e, activePhotoId: n } = t.getState();
		return n && e.has(n) ? n : e.values().next().value ?? null;
	}
	let u = (t, n) => {
		r.setState({ [t]: n }), e.settings.set(t, n);
	};
	return {
		store: r,
		referenceId: l,
		async run() {
			if (r.getState().busy) return;
			let { mode: e, exposure: n, colour: i, window: o } = r.getState(), u = l();
			a = new AbortController(), r.setState({
				busy: !0,
				progress: null,
				status: "",
				failures: []
			});
			try {
				let l = await F({
					mode: e,
					ids: [...t.getState().selectedIds],
					referenceId: u ?? void 0,
					exposure: n,
					colour: i,
					window: o,
					signal: a.signal,
					onProgress: (e, t) => r.setState({ progress: {
						done: e,
						total: t
					} })
				}, c);
				r.setState({
					status: K(l, e, u ? s(u) : ""),
					failures: l.failures
				});
			} catch (e) {
				r.setState({ status: `The run failed: ${e instanceof Error ? e.message : String(e)}` });
			} finally {
				a = null, r.setState({
					busy: !1,
					progress: null
				});
			}
		},
		stop: () => a?.abort(),
		setMode: (e) => u("mode", e),
		setExposure: (e) => u("exposure", e),
		setColour: (e) => u("colour", e),
		setWindow: (e) => u("window", e)
	};
}
//#endregion
//#region src/Panel.tsx
var J = (e, t) => `${e} ${t}${e === 1 ? "" : "s"}`, Y = {
	2: "two",
	3: "three"
};
function X({ session: n }) {
	let r = t.ui, { mode: i, exposure: a, colour: o, window: s, busy: c, progress: l, status: u, failures: d } = n.store((e) => e), f = t.stores.useCatalogStore((e) => e.selectedIds);
	t.stores.useCatalogStore((e) => e.activePhotoId);
	let p = t.stores.useCatalogStore((e) => e.photos), m = n.referenceId(), h = m ? p.find((e) => e.id === m)?.filename ?? m : null, g = Math.max(0, f.size - (i === "reference" ? 1 : 2)), _ = f.size >= W[i], v = _ ? `${i === "reference" ? "Match" : "Smooth"} ${J(g, "photo")}` : `Select ${Y[W[i]]} or more photos`;
	return /* @__PURE__ */ e.createElement(r.Stack, {
		gap: 8,
		style: { padding: 12 }
	}, /* @__PURE__ */ e.createElement(r.SegmentedControl, {
		value: i,
		onChange: (e) => n.setMode(e === "sequence" ? "sequence" : "reference"),
		options: [{
			value: "reference",
			label: "Reference",
			title: "Match every selected photo to the active one"
		}, {
			value: "sequence",
			label: "Sequence",
			title: "Even out a time-lapse or burst against itself in capture order: flicker goes, a slow change of light stays"
		}]
	}), /* @__PURE__ */ e.createElement(r.Row, { gap: 12 }, /* @__PURE__ */ e.createElement("span", { title: "Match brightness with the Exposure slider" }, /* @__PURE__ */ e.createElement(r.Toggle, {
		checked: a,
		onChange: n.setExposure,
		label: "Exposure",
		ariaLabel: "Exposure"
	})), /* @__PURE__ */ e.createElement("span", { title: "Match the colour cast with Temp and Tint" }, /* @__PURE__ */ e.createElement(r.Toggle, {
		checked: o,
		onChange: n.setColour,
		label: "White balance",
		ariaLabel: "White balance"
	}))), i === "reference" ? /* @__PURE__ */ e.createElement("div", {
		style: {
			color: r.tokens.textMuted,
			fontSize: 11
		},
		title: "The active photo when it's selected, else the first selected"
	}, "Reference: ", /* @__PURE__ */ e.createElement("span", { style: { color: r.tokens.textPrimary } }, h ?? "none")) : /* @__PURE__ */ e.createElement(r.Field, { label: "Smoothing" }, /* @__PURE__ */ e.createElement("span", { title: "How many frames each frame is averaged over. More evens out slower changes too" }, /* @__PURE__ */ e.createElement(r.Select, {
		value: String(s),
		onChange: (e) => n.setWindow(Number(e)),
		options: U.map((e) => ({
			value: String(e),
			label: `${e} frames`
		})),
		disabled: c
	}))), c ? /* @__PURE__ */ e.createElement(r.Row, { gap: 8 }, /* @__PURE__ */ e.createElement("div", { style: { flex: 1 } }, /* @__PURE__ */ e.createElement(r.ProgressBar, { value: l ? l.done / Math.max(1, l.total) : 0 })), /* @__PURE__ */ e.createElement(r.Button, {
		size: "sm",
		onClick: n.stop,
		title: "Stop and change nothing"
	}, "Stop")) : /* @__PURE__ */ e.createElement(r.Button, {
		full: !0,
		variant: "primary",
		disabled: !_ || !a && !o,
		onClick: () => void n.run(),
		title: i === "reference" ? "Each photo gets one undoable step" : "Each photo gets one undoable step. The first and last frames anchor the sequence and stay as they are"
	}, v), u && /* @__PURE__ */ e.createElement("div", { style: {
		color: r.tokens.textMuted,
		fontSize: 11
	} }, u), d.length > 0 && /* @__PURE__ */ e.createElement("ul", { style: {
		margin: 0,
		paddingLeft: 16,
		color: r.tokens.textMuted,
		fontSize: 11
	} }, d.map((t, n) => /* @__PURE__ */ e.createElement("li", { key: n }, t.filename, ": ", t.reason))));
}
//#endregion
//#region src/index.tsx
var Z = `${H}.panel`;
function Q(t) {
	n(t);
	let r = q(t);
	t.registerPanel({
		id: Z,
		title: "Consistency",
		component: () => /* @__PURE__ */ e.createElement(X, { session: r }),
		defaultDock: {
			module: "library",
			direction: "right",
			order: 5,
			width: 300,
			height: 260
		}
	});
}
//#endregion
export { Z as PANEL_ID, Q as activate };

//# sourceMappingURL=index.js.map