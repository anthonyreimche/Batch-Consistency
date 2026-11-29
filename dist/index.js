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
var o = 2e3, s = 5e4, c = -150, l = .6;
function u(e) {
	return e <= .04045 ? e / 12.92 : ((e + .055) / 1.055) ** 2.4;
}
function d(e) {
	let t = Math.min(5e4, Math.max(1e3, e)) / 100, n, r, i;
	t <= 66 ? (n = 255, r = 99.4708025861 * Math.log(t) - 161.1195681661) : (n = 329.698727446 * (t - 60) ** -.1332047592, r = 288.1221695283 * (t - 60) ** -.0755148492), i = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
	let a = (e) => u(Math.min(1, Math.max(8e-4, e / 255)));
	return [
		a(n),
		a(r),
		a(i)
	];
}
function f(e) {
	let [t, , n] = d(e);
	return Math.log(n / t);
}
function p(e) {
	let [t, n, r] = d(e);
	return Math.log(Math.sqrt(t * r) / n);
}
var m = (e) => 1 - e / 150 * l;
function h(e, t) {
	return {
		rb: f(t.temperature) - f(e.temperature),
		g: Math.log(m(t.tint) / m(e.tint)) + (p(t.temperature) - p(e.temperature))
	};
}
var g = (e, t, n) => Math.min(n, Math.max(t, e));
function _(e, t) {
	let n = f(e) + t, r = Math.log(o), i = Math.log(s);
	if (n <= f(2e3)) return o;
	if (n >= f(5e4)) return s;
	for (let e = 0; e < 60; e++) {
		let e = (r + i) / 2;
		f(Math.exp(e)) < n ? r = e : i = e;
	}
	return Math.exp((r + i) / 2);
}
var v = .005;
function y(e, t, n) {
	let r = Math.abs(t) < v ? e.temperature : g(Math.round(_(e.temperature, t) / 10) * 10, o, s), i = Math.log(m(e.tint)) + n - (p(r) - p(e.temperature));
	return {
		temperature: r,
		tint: g(Math.round((1 - Math.exp(i)) * (150 / l)), c, 150)
	};
}
var b = .02, x = .01, S = .25, C = 1.5, w = (e, t, n) => Math.min(n, Math.max(t, e)), T = (e) => Math.round(e * 100) / 100;
function E(e, t, n, r) {
	return Math.abs(t) >= r ? w(e / t, S, C) : n;
}
async function D(e, t, n, r) {
	let i = r.cap ?? 8, a = {
		exposure: e.exposure,
		temperature: e.temperature,
		tint: e.tint
	}, o = r.first ?? null, s = 1, c = 1, l = null, u = null;
	for (let e = 0; e < i; e++) {
		if (o ??= await n(a), !o) throw Error("Couldn't render the photo to measure it.");
		l && (s = E(o.lum - l.measured.lum, a.exposure - l.look.exposure, s, .01), o.colour && l.measured.colour && (c = E(o.colour.rb - l.measured.colour.rb, h(l.look, a).rb, c, .02)));
		let e = t.lum - o.lum, i = r.colour && t.colour && o.colour ? {
			have: o.colour,
			want: t.colour
		} : null, d = i ? i.want.rb - i.have.rb : 0, f = i ? i.want.g - i.have.g : 0, p = !r.exposure || Math.abs(e) < b, m = !i || Math.abs(d) < x && Math.abs(f) < x;
		if (p && m) return {
			look: a,
			measured: o,
			converged: !0
		};
		let g = (r.exposure ? Math.abs(e) : 0) + Math.abs(d) + Math.abs(f);
		(!u || g < u.error) && (u = {
			look: a,
			measured: o,
			error: g
		});
		let _ = { ...a };
		if (p || (_.exposure = w(T(a.exposure + e / s), -5, 5)), m || Object.assign(_, y(a, d / c, f)), _.exposure === a.exposure && _.temperature === a.temperature && _.tint === a.tint) return {
			look: a,
			measured: o,
			converged: !1
		};
		l = {
			look: a,
			measured: o
		}, a = _, o = null;
	}
	return {
		look: u.look,
		measured: u.measured,
		converged: !1
	};
}
//#endregion
//#region src/engine.ts
function O(e, t, n) {
	return `${e === "reference" ? "Match" : "Smooth"} ${t && n ? "exposure and colour" : t ? "exposure" : "colour"}`;
}
var k = (e) => (e instanceof Error ? e.message : String(e)) || "Unknown error", A = () => new Promise((e) => setTimeout(e, 0)), j = (e) => ({
	exposure: e.exposure,
	temperature: e.temperature,
	tint: e.tint
});
function M(e, t) {
	return {
		changed: 0,
		total: e,
		failures: [],
		cancelled: !1,
		unsettled: 0,
		...t ? { error: t } : {}
	};
}
async function N(e, t) {
	if (!e.exposure && !e.colour) return M(0, "Choose exposure, colour or both.");
	let n = [...new Set(e.ids)], i = [], o = (e, n) => i.push({
		filename: t.nameOf(e),
		reason: k(n)
	}), s = (e, n) => t.measure(e, n.params, n.paramBag), c, l = !1, u, d = 0, f = 0, p = () => e.onProgress?.(++f, d);
	if (e.mode === "reference") {
		let r = e.referenceId;
		if (n.length < 2 || !r || !n.includes(r)) return M(0, "Select at least two photos.");
		let i = n.filter((e) => e !== r);
		u = i.length, d = u;
		let a = await s(r, await t.getLook(r)).catch(() => null);
		if (!a) return M(u, `Couldn't render the reference photo, ${t.nameOf(r)}.`);
		l = e.colour && a.colour === null, c = [];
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
		if (n.length < 3) return M(0, "Select at least three photos for a sequence.");
		let l = r(n, t.timeOf);
		u = l.length, d = 2 * u;
		let m = [];
		for (let n of l) {
			if (e.signal?.aborted) return {
				...M(u),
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
			p(), await A();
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
			...M(u),
			failures: i,
			cancelled: !0
		};
		try {
			let n = j(t.look.params), r = await D(n, t.target, (e) => s(t.id, {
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
		p(), await A();
	}
	return e.signal?.aborted ? {
		...M(u),
		failures: i,
		cancelled: !0
	} : {
		changed: m.length ? await t.commit(m, O(e.mode, e.exposure, e.colour)) : 0,
		total: u,
		failures: i,
		cancelled: !1,
		unsettled: h,
		...l ? { colourSkipped: l } : {}
	};
}
//#endregion
//#region src/measure.ts
var P = 2 ** -12, F = .98, I = .01, L = 8, R = .02;
function z(e) {
	let t = e.width * e.height;
	if (t === 0) return null;
	let { data: n } = e, r = 0, i = 0, a = 0, o = 0, s = 0;
	for (let e = 0; e < t; e++) {
		let t = n[e * 4], c = n[e * 4 + 1], l = n[e * 4 + 2], u = .2126 * t + .7152 * c + .0722 * l;
		r += Math.log2(Math.max(u, P)), u > I && Math.max(t, c, l) < F && Math.min(t, c, l) > 0 && (i += t, a += c, o += l, s++);
	}
	let c = s >= Math.max(L, t * R);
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
var B = "batch-consistency", V = [
	3,
	5,
	7,
	9,
	15,
	25
], H = {
	reference: 2,
	sequence: 3
}, U = (e, t) => `${e} ${t}${e === 1 ? "" : "s"}`;
function W(e, t, n) {
	if (e.error) return e.error;
	if (e.cancelled) return "Stopped. Nothing was changed.";
	let r = [e.failures.length >= e.total ? "No photos were matched." : e.changed === 0 ? t === "reference" ? `Every photo already matches ${n}.` : "The sequence is already even." : t === "reference" ? `Matched ${U(e.changed, "photo")} to ${n}.` : `Smoothed ${U(e.changed, "photo")}.`];
	return e.colourSkipped && r.push(`The colour of ${n} couldn't be read, so white balance was left alone.`), e.unsettled && r.push(`${U(e.unsettled, "photo")} reached the end of a slider before matching.`), e.failures.length && r.push(`${e.failures.length} couldn't be matched.`), r.join(" ");
}
function G(e) {
	let t = e.stores.useCatalogStore, n = (t, n) => e.settings.get(t, n), r = e.stores.create()(() => ({
		mode: n("mode", "reference") === "sequence" ? "sequence" : "reference",
		exposure: n("exposure", !0),
		colour: n("colour", !0),
		window: n("window", 7),
		busy: !1,
		progress: null,
		status: "",
		failures: []
	})), i = null, a = (e) => t.getState().photos.find((t) => t.id === e), o = (e) => a(e)?.filename ?? e, s = {
		getLook: (t) => e.catalog.getLook(t),
		measure: async (t, n, r) => {
			let i = await e.develop.renderPhotoFloatFrame(t, n, {
				point: "output",
				paramBag: r
			});
			return i ? z(i) : null;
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
		return n && e.has(n) ? n : e.values().next().value ?? null;
	}
	let l = (t, n) => {
		r.setState({ [t]: n }), e.settings.set(t, n);
	};
	return {
		store: r,
		referenceId: c,
		async run() {
			if (r.getState().busy) return;
			let { mode: e, exposure: n, colour: a, window: l } = r.getState(), u = c();
			i = new AbortController(), r.setState({
				busy: !0,
				progress: null,
				status: "",
				failures: []
			});
			try {
				let c = await N({
					mode: e,
					ids: [...t.getState().selectedIds],
					referenceId: u ?? void 0,
					exposure: n,
					colour: a,
					window: l,
					signal: i.signal,
					onProgress: (e, t) => r.setState({ progress: {
						done: e,
						total: t
					} })
				}, s);
				r.setState({
					status: W(c, e, u ? o(u) : ""),
					failures: c.failures
				});
			} catch (e) {
				r.setState({ status: `The run failed: ${e instanceof Error ? e.message : String(e)}` });
			} finally {
				i = null, r.setState({
					busy: !1,
					progress: null
				});
			}
		},
		stop: () => i?.abort(),
		setMode: (e) => l("mode", e),
		setExposure: (e) => l("exposure", e),
		setColour: (e) => l("colour", e),
		setWindow: (e) => l("window", e)
	};
}
//#endregion
//#region src/Panel.tsx
var K = (e, t) => `${e} ${t}${e === 1 ? "" : "s"}`, q = {
	2: "two",
	3: "three"
};
function J({ session: n }) {
	let r = t.ui, { mode: i, exposure: a, colour: o, window: s, busy: c, progress: l, status: u, failures: d } = n.store((e) => e), f = t.stores.useCatalogStore((e) => e.selectedIds);
	t.stores.useCatalogStore((e) => e.activePhotoId);
	let p = t.stores.useCatalogStore((e) => e.photos), m = n.referenceId(), h = m ? p.find((e) => e.id === m)?.filename ?? m : null, g = Math.max(0, f.size - (i === "reference" ? 1 : 2)), _ = f.size >= H[i], v = _ ? `${i === "reference" ? "Match" : "Smooth"} ${K(g, "photo")}` : `Select ${q[H[i]]} or more photos`;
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
		options: V.map((e) => ({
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
var Y = `${B}.panel`;
function X(t) {
	n(t);
	let r = G(t);
	t.registerPanel({
		id: Y,
		title: "Consistency",
		component: () => /* @__PURE__ */ e.createElement(J, { session: r }),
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
export { Y as PANEL_ID, X as activate };

//# sourceMappingURL=index.js.map