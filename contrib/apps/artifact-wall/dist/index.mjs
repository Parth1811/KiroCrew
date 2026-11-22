import { useAppApi as e, useNavigate as t } from "@kirocrew/app-sdk";
import { Btn as n, EmptyState as r, PageHeader as i, SearchInput as a, Select as o } from "@kirocrew/app-sdk/ui";
import { FileJson as s, FileText as c, Image as l, LayoutDashboard as u, LayoutGrid as d, Pin as f } from "lucide-react";
import { useCallback as p, useEffect as m, useMemo as h, useRef as g, useState as _ } from "react";
import { jsx as v, jsxs as y } from "react/jsx-runtime";
//#region src/group.ts
var b = /* @__PURE__ */ new Set([
	"html",
	"widget",
	"svg"
]), x = /* @__PURE__ */ new Set([
	"markdown",
	"text",
	"json"
]);
function S(e) {
	let t = (e || "widget").toLowerCase();
	return t === "image" ? "image" : b.has(t) ? "frame" : x.has(t) ? "text" : "icon";
}
function C(e) {
	return e.updated_at || e.created_at || "";
}
function w(e) {
	if (!e) return "";
	let t = Date.parse(e);
	if (Number.isNaN(t)) return "";
	let n = new Date(t), r = String(n.getMonth() + 1).padStart(2, "0"), i = String(n.getDate()).padStart(2, "0");
	return `${n.getFullYear()}-${r}-${i}`;
}
function T(e, t) {
	let n = (t.kind || "").toLowerCase(), r = (t.query || "").trim().toLowerCase();
	return e.filter((e) => n && (e.kind || "widget").toLowerCase() !== n ? !1 : !r || [
		e.name,
		e.description,
		e.session_title,
		...e.tags || []
	].filter(Boolean).join(" ").toLowerCase().includes(r));
}
function E(e) {
	return [...new Set(e.map((e) => (e.kind || "widget").toLowerCase()))].sort();
}
function D(e, t) {
	let n = e.find((e) => e.id === t);
	return n ? Array.isArray(n.path) && n.path.length ? n.path.map((e) => e.name).join(" / ") : typeof n.path == "string" && n.path ? n.path : n.name || "Unnamed folder" : "Unknown folder";
}
function O(e, t, n) {
	if (t === "day") {
		let t = w(C(e));
		return t ? [t, t] : ["", "Undated"];
	}
	if (t === "folder") {
		let t = e.folder_id || "";
		return t ? [t, D(n, t)] : ["", "Unfiled"];
	}
	let r = e.session_key || "";
	return r ? [r, e.session_title || r] : ["", "No session"];
}
function k(e, t, n = []) {
	let r = /* @__PURE__ */ new Map();
	for (let i of e) {
		let [e, a] = O(i, t, n), o = r.get(e);
		o || (o = {
			key: e,
			label: a,
			items: [],
			newest: ""
		}, r.set(e, o)), o.items.push(i);
		let s = C(i);
		s > o.newest && (o.newest = s);
	}
	let i = [...r.values()];
	for (let e of i) e.items.sort((e, t) => C(t).localeCompare(C(e)));
	return i.sort((e, n) => !e.key == !n.key ? t === "day" ? n.key.localeCompare(e.key) : n.newest.localeCompare(e.newest) : e.key ? -1 : 1), i;
}
function A(e, t = Date.now()) {
	let n = Date.parse(e);
	if (!e || Number.isNaN(n)) return "";
	let r = Math.max(0, Math.round((t - n) / 1e3));
	return r < 60 ? "now" : r < 3600 ? `${Math.floor(r / 60)}m` : r < 86400 ? `${Math.floor(r / 3600)}h` : `${Math.floor(r / 86400)}d`;
}
//#endregion
//#region src/Tile.tsx
var j = 4e5, M = .25;
function N() {
	let e = g(null), [t, n] = _(!1);
	return m(() => {
		let t = e.current;
		if (!t || typeof IntersectionObserver > "u") {
			n(!0);
			return;
		}
		let r = new IntersectionObserver(([e]) => n(e.isIntersecting), { rootMargin: "200px" });
		return r.observe(t), () => r.disconnect();
	}, []), [e, t];
}
function P(e, t) {
	let n = t.length > j ? t.slice(0, j) : t;
	return e === "svg" ? `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;background:#fff">${n}</body></html>` : n;
}
function F({ slug: t, alt: n }) {
	let r = e(), [i, a] = _("");
	return m(() => {
		let e = !0, n = "";
		return r.raw(`/api/artifacts/${encodeURIComponent(t)}/asset`).then((e) => e.blob()).then((t) => {
			e && (n = URL.createObjectURL(t), a(n));
		}).catch(() => {}), () => {
			e = !1, n && URL.revokeObjectURL(n);
		};
	}, [r, t]), i ? /* @__PURE__ */ v("img", {
		src: i,
		alt: n,
		className: "w-full h-full object-cover",
		loading: "lazy"
	}) : /* @__PURE__ */ v("div", { className: "w-full h-full animate-pulse bg-[var(--bg-hover)]" });
}
function I({ slug: t, kind: n, title: r }) {
	let i = e(), [a, o] = _(null);
	if (m(() => {
		let e = !0;
		return i.get(`/api/artifacts/${encodeURIComponent(t)}`).then((t) => {
			e && o(P(n, t?.content ?? ""));
		}).catch(() => {
			e && o("");
		}), () => {
			e = !1;
		};
	}, [
		i,
		t,
		n
	]), a === null) return /* @__PURE__ */ v("div", { className: "w-full h-full animate-pulse bg-[var(--bg-hover)]" });
	if (!a) return /* @__PURE__ */ v(L, { kind: n });
	let s = `${100 / M}%`;
	return /* @__PURE__ */ v("div", {
		className: "w-full h-full overflow-hidden bg-white",
		children: /* @__PURE__ */ v("iframe", {
			title: r,
			sandbox: "",
			srcDoc: a,
			tabIndex: -1,
			"aria-hidden": "true",
			style: {
				width: s,
				height: s,
				transform: `scale(${M})`,
				transformOrigin: "0 0",
				border: 0,
				pointerEvents: "none"
			}
		})
	});
}
function L({ kind: e }) {
	return /* @__PURE__ */ v("div", {
		className: "w-full h-full flex items-center justify-center bg-[var(--bg-hover)]",
		children: v(e === "json" ? s : e === "image" ? l : e === "dashboard" || e === "canvas" || e === "webapp" ? u : c, { className: "w-8 h-8 opacity-40" })
	});
}
function R({ a: e, onOpen: t }) {
	let [n, r] = N(), i = (e.kind || "widget").toLowerCase(), a = S(i), [o, s] = _(!1);
	m(() => {
		r && s(!0);
	}, [r]);
	let c = /* @__PURE__ */ v("div", { className: "w-full h-full bg-[var(--bg-hover)]" });
	return a === "image" && o ? c = /* @__PURE__ */ v(F, {
		slug: e.slug,
		alt: e.name
	}) : a === "frame" && r ? c = /* @__PURE__ */ v(I, {
		slug: e.slug,
		kind: i,
		title: e.name
	}) : a === "text" ? c = e.snippet ? /* @__PURE__ */ v("div", {
		className: "w-full h-full p-3 text-[11px] leading-snug text-muted overflow-hidden whitespace-pre-wrap",
		children: e.snippet
	}) : /* @__PURE__ */ v(L, { kind: i }) : a === "icon" && (c = /* @__PURE__ */ v(L, { kind: i })), /* @__PURE__ */ y("button", {
		ref: n,
		type: "button",
		onClick: () => t(e.slug),
		className: "group text-left rounded-lg border border-[var(--border)] overflow-hidden bg-[var(--bg-card)] hover:border-[var(--aim)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--aim)]",
		title: e.name,
		"data-testid": "artifact-tile",
		children: [/* @__PURE__ */ v("div", {
			className: "aspect-[4/3] w-full",
			children: c
		}), /* @__PURE__ */ y("div", {
			className: "px-2.5 py-2 flex items-center gap-1.5 min-w-0",
			children: [
				e.pinned && /* @__PURE__ */ v(f, {
					className: "w-3 h-3 shrink-0 opacity-60",
					"aria-label": "Pinned"
				}),
				/* @__PURE__ */ v("span", {
					className: "text-[13px] truncate flex-1",
					children: e.name || e.slug
				}),
				/* @__PURE__ */ v("span", {
					className: "text-[11px] text-muted shrink-0",
					children: i
				}),
				/* @__PURE__ */ v("span", {
					className: "text-[11px] text-muted shrink-0",
					children: A(C(e))
				})
			]
		})]
	});
}
//#endregion
//#region src/App.tsx
var z = [
	"session",
	"folder",
	"day"
], B = [
	"By session",
	"By folder",
	"By day"
], V = 12;
function H() {
	let s = e(), c = t(), [l, u] = _(null), [f, g] = _([]), [b, x] = _(""), [S, C] = _(() => localStorage.getItem("artifact-wall:mode") || "session"), [w, D] = _(""), [O, A] = _(""), [j, M] = _({});
	m(() => {
		localStorage.setItem("artifact-wall:mode", S);
	}, [S]);
	let N = p(() => {
		x(""), s.get("/api/artifacts?snippet=1").then((e) => u(e?.artifacts ?? [])).catch((e) => {
			u([]), x(String(e?.message ?? e));
		}), s.get("/api/artifact-folders").then((e) => g(e?.folders ?? [])).catch(() => g([]));
	}, [s]);
	m(N, [N]);
	let P = l ?? [], F = h(() => E(P), [P]), I = h(() => k(T(P, {
		kind: w,
		query: O
	}), S, f), [
		P,
		w,
		O,
		S,
		f
	]), L = p((e) => c(`/artifacts/${encodeURIComponent(e)}`), [c]), H = I.reduce((e, t) => e + t.items.length, 0);
	return /* @__PURE__ */ y("div", {
		className: "pb-10",
		children: [
			/* @__PURE__ */ v(i, {
				title: "Artifact Wall",
				subtitle: l === null ? "Loading" : `${H} of ${P.length} artifacts in ${I.length} groups`,
				actions: /* @__PURE__ */ v(n, {
					onClick: N,
					children: "Refresh"
				})
			}),
			/* @__PURE__ */ y("div", {
				className: "px-4 md:px-6 flex flex-wrap items-center gap-2 mb-4",
				children: [
					/* @__PURE__ */ v(o, {
						options: z,
						optionLabels: B,
						value: S,
						onChange: (e) => C(e),
						"aria-label": "Group by"
					}),
					/* @__PURE__ */ v(o, {
						options: F,
						value: w,
						onChange: D,
						clearLabel: "All types",
						"aria-label": "Type"
					}),
					/* @__PURE__ */ v(a, {
						className: "flex-1 min-w-[180px] max-w-[360px]",
						placeholder: "Search name, tag or session",
						value: O,
						onChange: (e) => A(e.target.value),
						"aria-label": "Search"
					})
				]
			}),
			b && /* @__PURE__ */ y("div", {
				className: "px-4 md:px-6 mb-4 text-[13px] text-danger-text",
				children: ["Could not load artifacts: ", b]
			}),
			l !== null && H === 0 && /* @__PURE__ */ v(r, {
				icon: /* @__PURE__ */ v(d, {}),
				title: P.length ? "Nothing matches" : "No artifacts yet",
				subtitle: P.length ? "Clear the type filter or the search." : "Artifacts your sessions save will appear here."
			}),
			/* @__PURE__ */ v("div", {
				className: "px-4 md:px-6 flex flex-col gap-6",
				children: I.map((e) => {
					let t = `${S}:${e.key}`, n = j[t] || e.items.length <= V, r = n ? e.items : e.items.slice(0, V);
					return /* @__PURE__ */ y("section", {
						"aria-label": e.label,
						children: [
							/* @__PURE__ */ y("div", {
								className: "flex items-baseline gap-2 mb-2",
								children: [/* @__PURE__ */ v("h2", {
									className: "text-[14px] font-semibold truncate",
									children: e.label
								}), /* @__PURE__ */ v("span", {
									className: "text-[12px] text-muted",
									children: e.items.length
								})]
							}),
							/* @__PURE__ */ v("div", {
								className: "grid gap-3",
								style: { gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" },
								children: r.map((e) => /* @__PURE__ */ v(R, {
									a: e,
									onOpen: L
								}, e.slug))
							}),
							!n && /* @__PURE__ */ y("button", {
								type: "button",
								className: "mt-2 text-[12px] text-aim hover:underline",
								onClick: () => M((e) => ({
									...e,
									[t]: !0
								})),
								children: ["Show all ", e.items.length]
							})
						]
					}, t);
				})
			})
		]
	});
}
//#endregion
export { H as default };
