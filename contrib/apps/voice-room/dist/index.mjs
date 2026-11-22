import { useAppApi as e, useAppEvents as t, useHostSessions as n } from "@kirocrew/app-sdk";
import { Badge as r, Card as i, CardTitle as a, EmptyState as o, PageHeader as s } from "@kirocrew/app-sdk/ui";
import { useCallback as c, useEffect as l, useRef as u, useState as d } from "react";
import { Fragment as f, jsx as p, jsxs as m } from "react/jsx-runtime";
//#region src/recorder.ts
function h() {
	for (let [e, t] of [
		["audio/webm;codecs=opus", ".webm"],
		["audio/webm", ".webm"],
		["audio/ogg;codecs=opus", ".ogg"],
		["audio/mp4", ".mp4"]
	]) if (typeof MediaRecorder < "u" && MediaRecorder.isTypeSupported(e)) return {
		mime: e,
		ext: t
	};
	return {
		mime: "",
		ext: ".webm"
	};
}
var g = class {
	stream = null;
	rec = null;
	chunks = [];
	started = 0;
	analyser = null;
	ctx = null;
	async open() {
		if (!this.stream) {
			this.stream = await navigator.mediaDevices.getUserMedia({ audio: {
				echoCancellation: !0,
				noiseSuppression: !0
			} });
			try {
				this.ctx = new AudioContext();
				let e = this.ctx.createMediaStreamSource(this.stream);
				this.analyser = this.ctx.createAnalyser(), this.analyser.fftSize = 512, e.connect(this.analyser);
			} catch {
				this.analyser = null;
			}
		}
	}
	level() {
		if (!this.analyser) return 0;
		let e = new Uint8Array(this.analyser.fftSize);
		this.analyser.getByteTimeDomainData(e);
		let t = 0;
		for (let n of e) t = Math.max(t, Math.abs(n - 128));
		return Math.min(1, t / 100);
	}
	get recording() {
		return this.rec?.state === "recording";
	}
	start() {
		if (!this.stream || this.recording) return;
		let { mime: e } = h();
		this.chunks = [], this.rec = e ? new MediaRecorder(this.stream, { mimeType: e }) : new MediaRecorder(this.stream), this.rec.ondataavailable = (e) => {
			e.data.size && this.chunks.push(e.data);
		}, this.started = performance.now(), this.rec.start();
	}
	stop() {
		let e = this.rec;
		if (!e || e.state !== "recording") return Promise.resolve(null);
		let { ext: t } = h();
		return new Promise((n) => {
			e.onstop = () => {
				let r = performance.now() - this.started, i = new Blob(this.chunks, { type: e.mimeType || "audio/webm" });
				n(i.size ? {
					blob: i,
					filename: "recording" + t,
					ms: r
				} : null);
			}, e.stop();
		});
	}
	close() {
		this.stream?.getTracks().forEach((e) => e.stop()), this.ctx?.close().catch(() => {}), this.stream = null, this.ctx = null, this.analyser = null;
	}
};
//#endregion
//#region src/reply.ts
function _(e) {
	return typeof e == "string" ? e : Array.isArray(e) ? e.map((e) => e && typeof e == "object" && typeof e.text == "string" ? e.text : "").filter(Boolean).join("\n") : "";
}
function v(e, t = 0) {
	for (let n = e.length - 1; n >= Math.max(0, t); n--) {
		let t = e[n];
		if ((t.role ?? "assistant") === "assistant") {
			let e = _(t.content).trim();
			if (e) return e;
		}
	}
	return "";
}
function y(e, t = 1200) {
	let n = e;
	if (n = n.replace(/```[\s\S]*?```/g, " (code block omitted) "), n = n.replace(/`([^`]+)`/g, "$1"), n = n.replace(/!\[[^\]]*\]\([^)]*\)/g, ""), n = n.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"), n = n.replace(/^\s{0,3}#{1,6}\s+/gm, ""), n = n.replace(/^\s*[-*+]\s+/gm, ""), n = n.replace(/^\s*\|.*\|\s*$/gm, ""), n = n.replace(/[*_~>]+/g, ""), n = n.replace(/https?:\/\/\S+/g, "a link"), n = n.replace(/\s+/g, " ").trim(), n.length > t) {
		let e = n.slice(0, t), r = Math.max(e.lastIndexOf(". "), e.lastIndexOf("? "), e.lastIndexOf("! "));
		n = (r > t / 2 ? e.slice(0, r + 1) : e) + " The rest is on screen.";
	}
	return n;
}
function b() {
	return "vr-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}
function x(e) {
	let t = atob(e), n = new Uint8Array(new ArrayBuffer(t.length));
	for (let e = 0; e < t.length; e++) n[e] = t.charCodeAt(e);
	return n;
}
//#endregion
//#region src/App.tsx
var S = {
	idle: "Ready",
	recording: "Listening",
	transcribing: "Transcribing",
	sending: "Sending",
	waiting: "Waiting for the reply",
	speaking: "Speaking",
	error: "Something went wrong"
}, C = 6e5, w = 350;
function T() {
	let h = e(), _ = n(), T = u(null), [E, D] = d(() => localStorage.getItem("voice-room:target") ?? ""), [O, k] = d("idle"), [A, j] = d(""), [M, N] = d(0), [P, F] = d(() => localStorage.getItem("voice-room:speak") !== "off"), [I, L] = d(null), [R, z] = d([]), B = u(null), V = u(null), H = u(null), U = _.sessions ?? [];
	l(() => {
		localStorage.setItem("voice-room:target", E);
	}, [E]), l(() => {
		localStorage.setItem("voice-room:speak", P ? "on" : "off");
	}, [P]), l(() => {
		!E && U.length && D(U[0].key);
	}, [U, E]), l(() => (h.get("/api/stt/status").then((e) => L(!!(e?.available ?? e?.ok))).catch(() => L(!1)), () => {
		T.current?.close();
	}), [h]), l(() => {
		if (O !== "recording") {
			N(0);
			return;
		}
		let e = 0, t = () => {
			N(T.current?.level() ?? 0), e = requestAnimationFrame(t);
		};
		return e = requestAnimationFrame(t), () => cancelAnimationFrame(e);
	}, [O]);
	let W = c((e) => {
		j(e), k("error");
	}, []), G = c(async (e) => (await h.get(`/api/chat/slots/${encodeURIComponent(e)}?limit=40`))?.messages ?? [], [h]), K = c(() => {
		let e = V.current;
		V.current = null, e && h.post("/api/voice/cancel", {
			slot: e.slot,
			request_id: e.id
		}).catch(() => {}), B.current &&= (B.current.pause(), null), k((e) => e === "speaking" ? "idle" : e);
	}, [h]), q = c(async (e, t) => {
		let n = y(t);
		if (!P || !n) {
			k("idle");
			return;
		}
		let r = b();
		V.current = {
			slot: e,
			id: r
		}, k("speaking");
		try {
			await h.post("/api/voice/synthesize", {
				text: n,
				slot: e,
				request_id: r
			});
		} catch (e) {
			V.current?.id === r && (V.current = null, W("Text-to-speech failed: " + String(e?.message ?? e)));
		}
	}, [
		h,
		W,
		P
	]);
	t("voice_complete", (e) => {
		let t = e, n = V.current;
		if (!t || !n || t.request_id !== n.id) return;
		if (V.current = null, !t.audio) {
			k("idle");
			return;
		}
		let r = URL.createObjectURL(new Blob([x(t.audio)], { type: t.audioMime || "audio/wav" })), i = new Audio(r);
		B.current = i, i.onended = () => {
			URL.revokeObjectURL(r), B.current === i && (B.current = null, k("idle"));
		}, i.play().catch(() => {
			k("idle");
		});
	});
	let J = c(async () => {
		let e = H.current;
		if (e) {
			H.current = null, window.clearTimeout(e.timer);
			try {
				let t = v(await G(e.slot)), n = t && t !== e.before ? t : "";
				z((e) => {
					let t = [...e];
					return t.length && (t[t.length - 1] = {
						...t[t.length - 1],
						reply: n || "(no new reply)"
					}), t;
				}), n ? await q(e.slot, n) : k("idle");
			} catch (e) {
				W("Could not read the reply: " + String(e?.message ?? e));
			}
		}
	}, [
		W,
		G,
		q
	]);
	t("chat_done", (e) => {
		let t = e, n = H.current;
		n && t && !t.continuing && (t.slot ?? t.key) === n.slot && J();
	}), l(() => {
		let e = H.current;
		if (!e) return;
		let t = U.find((t) => t.key === e.slot);
		t && (t.running ? e.sawRunning = !0 : e.sawRunning && J());
	}, [U, J]);
	let Y = c(async (e, t) => {
		k("sending");
		let n = "";
		try {
			n = v(await G(e));
		} catch {}
		let r = await _.send(e, t);
		r.status !== "dispatched" && r.status !== "queued" && r.status !== "unknown" ? W(`The session did not take the message (${r.status}${r.reason ? ": " + r.reason : ""}).`) : (z((e) => [...e.slice(-19), {
			heard: t,
			reply: "",
			at: Date.now()
		}]), k("waiting"), H.current = {
			slot: e,
			before: n,
			sawRunning: !1,
			timer: window.setTimeout(() => {
				J();
			}, C)
		});
	}, [
		W,
		J,
		_,
		G
	]), X = c(async () => {
		if (!E) W("Pick a session first.");
		else if (O === "speaking" && K(), O === "idle" || O === "error" || O === "speaking") {
			j("");
			try {
				T.current ||= new g(), await T.current.open(), T.current.start(), k("recording");
			} catch (e) {
				W("Microphone unavailable: " + String(e?.message ?? e));
			}
		}
	}, [
		W,
		O,
		K,
		E
	]), Z = c(async () => {
		if (!T.current?.recording) return;
		let e = await T.current.stop();
		if (!e || e.ms < w) k("idle");
		else {
			k("transcribing");
			try {
				let t = new FormData();
				t.append("audio", e.blob, e.filename);
				let n = ((await h.request("/api/stt/transcribe", {
					method: "POST",
					body: t
				}))?.text ?? "").trim();
				if (!n) {
					W("Heard nothing. Hold the button a little longer and speak up.");
					return;
				}
				await Y(E, n);
			} catch (e) {
				W("Speech-to-text failed: " + String(e?.message ?? e));
			}
		}
	}, [
		h,
		W,
		Y,
		E
	]);
	l(() => {
		let e = (e) => e instanceof HTMLElement && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)), t = (t) => {
			t.code !== "Space" || t.repeat || e(t.target) || (t.preventDefault(), X());
		}, n = (t) => {
			t.code !== "Space" || e(t.target) || (t.preventDefault(), Z());
		};
		return window.addEventListener("keydown", t), window.addEventListener("keyup", n), () => {
			window.removeEventListener("keydown", t), window.removeEventListener("keyup", n);
		};
	}, [X, Z]);
	let Q = U.find((e) => e.key === E), $ = O === "transcribing" || O === "sending" || O === "waiting";
	return /* @__PURE__ */ m(f, { children: [/* @__PURE__ */ p(s, {
		title: "Voice Room",
		subtitle: "Hold Talk or the space bar, speak, release."
	}), /* @__PURE__ */ m("div", {
		className: "px-6 pb-8 overflow-y-auto flex-1 min-h-0 grid gap-4 lg:grid-cols-[280px_1fr]",
		children: [/* @__PURE__ */ m(i, { children: [/* @__PURE__ */ p(a, { children: "Session" }), _.can.sessions ? U.length === 0 ? /* @__PURE__ */ p(o, {
			icon: null,
			title: "No sessions",
			subtitle: "Start a chat session, then come back."
		}) : /* @__PURE__ */ p("ul", {
			className: "flex flex-col gap-1 max-h-[60vh] overflow-y-auto",
			children: U.map((e) => /* @__PURE__ */ p("li", { children: /* @__PURE__ */ m("button", {
				type: "button",
				onClick: () => D(e.key),
				className: `w-full text-left rounded px-2 py-1.5 text-sm ${e.key === E ? "bg-accent/15 font-medium" : "hover:bg-surface-2"}`,
				children: [/* @__PURE__ */ p("span", {
					className: "block truncate",
					children: e.title || e.key
				}), /* @__PURE__ */ p("span", {
					className: "block text-xs text-muted truncate",
					children: e.running ? "working" : e.waitingForInput ? "waiting for you" : e.agentLabel
				})]
			}) }, e.key))
		}) : /* @__PURE__ */ p("p", {
			className: "text-sm text-muted",
			children: "This page may not read the session list."
		})] }), /* @__PURE__ */ m("div", {
			className: "flex flex-col gap-4",
			children: [/* @__PURE__ */ m(i, { children: [/* @__PURE__ */ m("div", {
				className: "flex items-center justify-between gap-3 mb-3",
				children: [/* @__PURE__ */ p(a, { children: Q ? Q.title || Q.key : "No session picked" }), /* @__PURE__ */ m("div", {
					className: "flex items-center gap-2",
					children: [I === !1 && /* @__PURE__ */ p(r, {
						variant: "warn",
						children: "speech-to-text not ready"
					}), /* @__PURE__ */ p(r, {
						variant: O === "error" ? "err" : O === "idle" ? "muted" : "aim",
						children: S[O]
					})]
				})]
			}), /* @__PURE__ */ m("div", {
				className: "flex flex-col items-center gap-3 py-4",
				children: [
					/* @__PURE__ */ p("button", {
						type: "button",
						"aria-label": "Hold to talk",
						disabled: !E || $ || !_.can.send,
						onPointerDown: (e) => {
							e.currentTarget.setPointerCapture(e.pointerId), X();
						},
						onPointerUp: () => {
							Z();
						},
						onPointerCancel: () => {
							Z();
						},
						className: `h-28 w-28 rounded-full text-lg font-semibold select-none transition
                  ${O === "recording" ? "bg-red-500 text-white scale-105" : "bg-accent text-white"}
                  disabled:opacity-40`,
						style: O === "recording" ? { boxShadow: `0 0 0 ${4 + M * 24}px rgba(239,68,68,0.25)` } : void 0,
						children: O === "recording" ? "Release" : "Talk"
					}),
					/* @__PURE__ */ m("div", {
						className: "flex items-center gap-4 text-sm",
						children: [/* @__PURE__ */ m("label", {
							className: "flex items-center gap-1.5",
							children: [/* @__PURE__ */ p("input", {
								type: "checkbox",
								checked: P,
								onChange: (e) => F(e.target.checked)
							}), "Read replies aloud"]
						}), O === "speaking" && /* @__PURE__ */ p("button", {
							type: "button",
							className: "underline",
							onClick: K,
							children: "Stop"
						})]
					}),
					A && /* @__PURE__ */ p("p", {
						className: "text-sm text-red-500 text-center max-w-md",
						children: A
					})
				]
			})] }), /* @__PURE__ */ m(i, { children: [/* @__PURE__ */ p(a, { children: "This visit" }), R.length === 0 ? /* @__PURE__ */ p("p", {
				className: "text-sm text-muted",
				children: "What you say and what comes back shows up here."
			}) : /* @__PURE__ */ p("ol", {
				className: "flex flex-col gap-3",
				children: [...R].reverse().map((e) => /* @__PURE__ */ m("li", {
					className: "text-sm",
					children: [/* @__PURE__ */ m("p", { children: [/* @__PURE__ */ p("span", {
						className: "text-muted",
						children: "You: "
					}), e.heard] }), /* @__PURE__ */ m("p", {
						className: "whitespace-pre-wrap",
						children: [/* @__PURE__ */ p("span", {
							className: "text-muted",
							children: "Reply: "
						}), e.reply || "…"]
					})]
				}, e.at))
			})] })]
		})]
	})] });
}
//#endregion
export { T as default };
