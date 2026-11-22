import { useAppApi as e, useAppEvents as t, useHostSessions as n } from "@kirocrew/app-sdk";
import { Badge as r, Btn as i, Card as a, CardTitle as o, EmptyState as ee, PageHeader as te, SegmentedControl as ne } from "@kirocrew/app-sdk/ui";
import { useCallback as s, useEffect as c, useMemo as re, useRef as l, useState as u } from "react";
import { Fragment as ie, jsx as d, jsxs as f } from "react/jsx-runtime";
//#region src/recorder.ts
function p() {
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
var ae = class {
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
		let { mime: e } = p();
		this.chunks = [], this.rec = e ? new MediaRecorder(this.stream, { mimeType: e }) : new MediaRecorder(this.stream), this.rec.ondataavailable = (e) => {
			e.data.size && this.chunks.push(e.data);
		}, this.started = performance.now(), this.rec.start();
	}
	stop() {
		let e = this.rec;
		if (!e || e.state !== "recording") return Promise.resolve(null);
		let { ext: t } = p();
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
function m(e) {
	return typeof e == "string" ? e : Array.isArray(e) ? e.map((e) => e && typeof e == "object" && typeof e.text == "string" ? e.text : "").filter(Boolean).join("\n") : "";
}
function oe(e, t = 0) {
	for (let n = e.length - 1; n >= Math.max(0, t); n--) {
		let t = e[n];
		if ((t.role ?? "assistant") === "assistant") {
			let e = m(t.content).trim();
			if (e) return e;
		}
	}
	return "";
}
function se(e, t = 1200) {
	let n = e;
	if (n = n.replace(/```[\s\S]*?```/g, " (code block omitted) "), n = n.replace(/`([^`]+)`/g, "$1"), n = n.replace(/!\[[^\]]*\]\([^)]*\)/g, ""), n = n.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"), n = n.replace(/^\s{0,3}#{1,6}\s+/gm, ""), n = n.replace(/^\s*[-*+]\s+/gm, ""), n = n.replace(/^\s*\|.*\|\s*$/gm, ""), n = n.replace(/[*_~>]+/g, ""), n = n.replace(/https?:\/\/\S+/g, "a link"), n = n.replace(/\s+/g, " ").trim(), n.length > t) {
		let e = n.slice(0, t), r = Math.max(e.lastIndexOf(". "), e.lastIndexOf("? "), e.lastIndexOf("! "));
		n = (r > t / 2 ? e.slice(0, r + 1) : e) + " The rest is on screen.";
	}
	return n;
}
function ce() {
	return "vr-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}
function le(e) {
	let t = atob(e), n = new Uint8Array(new ArrayBuffer(t.length));
	for (let e = 0; e < t.length; e++) n[e] = t.charCodeAt(e);
	return n;
}
//#endregion
//#region src/live.ts
function h(e) {
	let t = {
		type: "other",
		text: "",
		code: "",
		message: "",
		complete: !1,
		stage: ""
	};
	if (typeof e != "string") return t;
	let n;
	try {
		let r = JSON.parse(e);
		if (!r || typeof r != "object") return t;
		n = r;
	} catch {
		return t;
	}
	let r = [
		"ready",
		"partial",
		"final",
		"endpoint",
		"status",
		"error"
	].find((e) => e === n.type) ?? "other", i = (e) => typeof e == "string" ? e : "";
	return {
		type: r,
		text: i(n.text),
		code: i(n.code),
		message: i(n.message),
		complete: n.complete === !0,
		stage: i(n.stage)
	};
}
var g = /* @__PURE__ */ new Set([
	"stt_streaming_disabled",
	"stt_extra_missing",
	"stt_no_wheel_for_platform",
	"stt_import_failed",
	"stt_unsupported_cpu",
	"stt_consent_required"
]);
function ue(e, t = "") {
	return g.has(e) ? !0 : /not enabled|not installed/i.test(t);
}
function _(e) {
	return Math.min(1e4, 1e3 * 2 ** Math.max(0, e));
}
var v = "voice-room-pcm", y = `
class VoiceRoomPcm extends AudioWorkletProcessor {
  constructor () {
    super()
    this.step = sampleRate / 16000
    this.acc = 0
    this.n = 0
    this.pos = 0
    this.out = new Int16Array(1600)
    this.len = 0
  }
  process (inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i]
      this.n++
      this.pos += 1
      if (this.pos >= this.step) {
        this.pos -= this.step
        const v = Math.max(-1, Math.min(1, this.acc / this.n))
        this.out[this.len++] = v < 0 ? v * 0x8000 : v * 0x7fff
        this.acc = 0
        this.n = 0
        if (this.len === this.out.length) {
          const buf = this.out.slice(0).buffer
          this.port.postMessage(buf, [buf])
          this.len = 0
        }
      }
    }
    return true
  }
}
registerProcessor('${v}', VoiceRoomPcm)
`, b = 16e4, de = class e {
	ev;
	url;
	stream = null;
	ctx = null;
	node = null;
	analyser = null;
	ws = null;
	ready = !1;
	pending = [];
	pendingBytes = 0;
	running = !1;
	failures = 0;
	retryTimer = 0;
	muted = !1;
	constructor(t, n = e.defaultUrl()) {
		this.ev = t, this.url = n;
	}
	static defaultUrl() {
		return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/api/ws/stt`;
	}
	get active() {
		return this.running;
	}
	setMuted(e) {
		this.muted = e;
	}
	level() {
		if (!this.analyser) return 0;
		let e = new Uint8Array(this.analyser.fftSize);
		this.analyser.getByteTimeDomainData(e);
		let t = 0;
		for (let n of e) t = Math.max(t, Math.abs(n - 128));
		return Math.min(1, t / 100);
	}
	async start() {
		if (!this.running) {
			this.running = !0, this.failures = 0, this.ev.onState("connecting");
			try {
				this.stream = await navigator.mediaDevices.getUserMedia({ audio: {
					echoCancellation: !0,
					noiseSuppression: !0,
					autoGainControl: !0,
					channelCount: 1
				} }), this.ctx = new AudioContext(), await this.loadWorklet(this.ctx), this.ctx.state === "suspended" && await this.ctx.resume();
				let e = this.ctx.createMediaStreamSource(this.stream);
				this.analyser = this.ctx.createAnalyser(), this.analyser.fftSize = 512, e.connect(this.analyser), this.node = new AudioWorkletNode(this.ctx, this.workletName), this.node.port.onmessage = (e) => this.onPcm(e.data), e.connect(this.node), this.node.connect(this.ctx.destination);
			} catch (e) {
				this.stop(), this.ev.onState("error", "Microphone unavailable: " + String(e?.message ?? e));
				return;
			}
			this.connect();
		}
	}
	stop() {
		this.running = !1, window.clearTimeout(this.retryTimer);
		try {
			this.ws?.send(JSON.stringify({ type: "stop" }));
		} catch {}
		try {
			this.ws?.close();
		} catch {}
		this.ws = null, this.ready = !1, this.pending = [], this.pendingBytes = 0, this.node && (this.node.port.onmessage = null);
		try {
			this.node?.disconnect();
		} catch {}
		this.node = null, this.stream?.getTracks().forEach((e) => e.stop()), this.stream = null, this.ctx?.close().catch(() => {}), this.ctx = null, this.analyser = null, this.ev.onState("off");
	}
	workletName = "pcm-worklet";
	async loadWorklet(e) {
		try {
			await e.audioWorklet.addModule("/pcm-worklet.js"), this.workletName = "pcm-worklet";
			return;
		} catch {}
		let t = URL.createObjectURL(new Blob([y], { type: "application/javascript" }));
		try {
			await e.audioWorklet.addModule(t), this.workletName = v;
		} finally {
			URL.revokeObjectURL(t);
		}
	}
	onPcm(e) {
		if (!(e instanceof ArrayBuffer)) return;
		let t = this.muted ? new ArrayBuffer(e.byteLength) : e, n = this.ws;
		if (n && this.ready && n.readyState === WebSocket.OPEN) try {
			n.send(t);
		} catch {}
		else for (this.pending.push(t), this.pendingBytes += t.byteLength; this.pendingBytes > b && this.pending.length;) this.pendingBytes -= this.pending.shift().byteLength;
	}
	connect() {
		if (!this.running) return;
		let e = new WebSocket(this.url);
		e.binaryType = "arraybuffer", this.ws = e, this.ready = !1;
		let t = "";
		e.onmessage = (n) => {
			if (this.ws !== e) return;
			let r = h(n.data);
			switch (r.type) {
				case "ready":
					this.ready = !0, this.failures = 0;
					for (let t of this.pending) try {
						e.send(t);
					} catch {}
					this.pending = [], this.pendingBytes = 0, this.ev.onState("listening");
					break;
				case "status":
					(r.stage === "downloading" || r.stage === "preparing") && this.ev.onState("preparing", r.stage);
					break;
				case "partial":
					this.ev.onPartial(r.text);
					break;
				case "final":
					this.ev.onFinal(r.text);
					break;
				case "endpoint":
					r.complete && this.ev.onEndpoint();
					break;
				case "error": ue(r.code, r.message) && (t = r.message || r.code);
			}
		}, e.onclose = () => {
			if (this.ws !== e || (this.ws = null, this.ready = !1, !this.running)) return;
			if (t) {
				this.stop(), this.ev.onState("error", "Speech-to-text refused the stream: " + t);
				return;
			}
			let n = _(this.failures++);
			this.ev.onState("reconnecting"), this.retryTimer = window.setTimeout(() => this.connect(), n);
		};
	}
}, x = {
	gapMs: 1100,
	stalePartialMs: 4e3
}, S = /^(?:\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|thanks for watching\.?|thank you\.?|you|\.+|uh+|um+|hmm+|mm+)$/i;
function C(e) {
	let t = e.trim();
	return t.length < 2 || S.test(t);
}
var fe = class {
	opts;
	finals = [];
	partial = "";
	lastActivity = 0;
	partialSince = 0;
	constructor(e = x) {
		this.opts = e;
	}
	get pending() {
		return this.finals.length > 0 || this.partial.length > 0;
	}
	get caption() {
		return [...this.finals, this.partial].filter(Boolean).join(" ");
	}
	partialText(e, t) {
		let n = e.trim();
		n !== this.partial && (this.partialSince = t), this.partial = n, this.lastActivity = t;
	}
	finalText(e, t) {
		let n = e.trim();
		n && !C(n) && this.finals.push(n), this.partial = "", this.lastActivity = t;
	}
	tick(e) {
		if (!this.finals.length) return null;
		let t = e - this.lastActivity >= this.opts.gapMs, n = this.partial !== "" && e - this.partialSince >= this.opts.stalePartialMs;
		return t && (this.partial === "" || n) ? this.take() : null;
	}
	flush() {
		return this.partial && !C(this.partial) && this.finals.push(this.partial), this.partial = "", this.finals.length ? this.take() : null;
	}
	reset() {
		this.finals = [], this.partial = "";
	}
	take() {
		let e = this.finals.join(" ").replace(/\s+/g, " ").trim();
		return this.finals = [], this.partial = "", e && !C(e) ? e : null;
	}
}, pe = /* @__PURE__ */ new Set([
	"the",
	"a",
	"an",
	"to",
	"of",
	"on",
	"in",
	"for",
	"and",
	"my",
	"session",
	"chat",
	"please",
	"with",
	"one"
]);
function w(e) {
	return e.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
}
function T(e) {
	return w(e).replace(/'/g, "").split(" ").filter((e) => e.length > 1 && !pe.has(e));
}
function me(e, t) {
	let n = w(e).replace(/^(?:the )/, "").replace(/ (?:session|chat)$/, "");
	if (!n) return 0;
	let r = w(t.title);
	if (n === r || n === w(t.key)) return 1;
	if (r && (r.includes(n) || n.length >= 4 && n.includes(r))) return .9;
	let i = T(n);
	if (!i.length) return 0;
	let a = /* @__PURE__ */ new Set([...T(t.title), ...T(t.key)]), o = 0;
	for (let e of i) (a.has(e) || [...a].some((t) => t.length >= 4 && e.length >= 4 && (t.startsWith(e) || e.startsWith(t)))) && o++;
	return o / i.length;
}
function he(e, t, n = .6) {
	let r = null, i = 0;
	for (let n of t) {
		let t = me(e, n);
		(t > i || t === i && r && t > 0 && n.lastActive > r.lastActive) && (r = n, i = t);
	}
	return i >= n ? r : null;
}
var ge = /^(?:ok |okay )?(?:stop|cancel|quiet|be quiet|hush|enough|never ?mind|shut up)(?: it| that| talking| now| please)*$/, E = /^(?:ok |okay |please )?(?:switch|change|go|move|jump|talk|speak)(?: over| back)? to (.+)$/, D = /^(?:so |ok |okay )?(?:(?:what's|whats|what is) next|(?:read |give me |list |what are )?(?:the |my )?next steps|what needs me|(?:is )?anything waiting(?: for me)?|what's waiting|whats waiting)$/, O = /^(?:ok |okay )?(?:(?:any|get|give me|read|read me)(?: the)? updates?|updates?|what(?:'s| has)? changed|whats changed|what's new|whats new)(?: (?:on|from|for|in|with) (.+))?$/;
function _e(e) {
	let t = [], n = e.trim(), r = /^(?:hey |ok |okay )?([^,]{2,48}),\s*(.+)$/i.exec(n);
	r && t.push([r[1], r[2]]);
	let i = w(n), a = /^(?:hey |ok |okay )?(?:tell|ask|message|send to|for) (.+?) (?:to |that |whether |if |about )?(.+)$/.exec(i);
	if (a) {
		let e = a[1].split(" ").concat(a[2].split(" "));
		for (let n = 1; n < Math.min(e.length, 7); n++) {
			let r = e.slice(n).join(" ").replace(/^(?:to|that|whether|if|about) /, "");
			r && t.push([e.slice(0, n).join(" "), r]);
		}
	}
	return t;
}
function ve(e, t, n) {
	let r = w(e);
	if (!r) return {
		kind: "none",
		why: "empty"
	};
	if (ge.test(r)) return { kind: "stop" };
	let i = E.exec(r);
	if (i) return {
		kind: "tool",
		tool: "voice_room_switch_session",
		session: i[1]
	};
	if (D.test(r)) return {
		kind: "tool",
		tool: "voice_room_next_steps"
	};
	let a = O.exec(r);
	if (a) return {
		kind: "tool",
		tool: "voice_room_updates",
		session: a[1]
	};
	if (!t.length) return {
		kind: "none",
		why: "no sessions"
	};
	let o = null;
	for (let [n, r] of _e(e)) {
		let e = he(n, t);
		if (!e) continue;
		let i = me(n, e), a = n.length;
		(!o || i > o.score || i === o.score && a > o.len) && (o = {
			s: e,
			body: r,
			score: i,
			len: a
		});
	}
	if (o && o.body.trim()) return {
		kind: "send",
		key: o.s.key,
		text: o.body.trim(),
		reason: "named"
	};
	let ee = (e) => !!e && t.some((t) => t.key === e);
	return n.lastTarget && ee(n.lastTarget.key) && n.now - n.lastTarget.at <= 18e5 ? {
		kind: "send",
		key: n.lastTarget.key,
		text: e.trim(),
		reason: "sticky"
	} : ee(n.picked) ? {
		kind: "send",
		key: n.picked,
		text: e.trim(),
		reason: "picked"
	} : {
		kind: "send",
		key: [...t].sort((e, t) => t.lastActive - e.lastActive)[0].key,
		text: e.trim(),
		reason: "newest"
	};
}
//#endregion
//#region src/bargein.ts
function k(e) {
	return e.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).map((e) => e.replace(/'/g, "")).filter((e) => e.length > 1);
}
function A(e, t) {
	let n = k(e);
	if (!n.length) return 0;
	let r = new Set(k(t));
	return n.filter((e) => r.has(e)).length / n.length;
}
function ye(e, t, n = .7) {
	if (!t) return !1;
	let r = k(e);
	return r.length < 2 ? r.length === 1 && A(e, t) === 1 && !j.has(r[0]) : A(e, t) >= n;
}
var j = /* @__PURE__ */ new Set([
	"stop",
	"wait",
	"cancel",
	"quiet",
	"hold",
	"pause",
	"enough"
]);
function be(e, t, n) {
	if (!t) return !1;
	let r = k(e);
	return r.length ? r.length === 1 ? j.has(r[0]) : !ye(e, n) : !1;
}
//#endregion
//#region src/tools.ts
function M(e, t = 160) {
	let n = se(e, 2e3), r = /^(.{12,}?[.!?])(?:\s|$)/.exec(n), i = r ? r[1] : n;
	return i.length > t ? i.slice(0, t).replace(/\s+\S*$/, "") + "..." : i;
}
function N(e) {
	return e.title || e.key;
}
function xe(e, t = 5) {
	let n = [...e].sort((e, t) => t.lastActive - e.lastActive), r = [];
	for (let e of n) e.pendingTool ? r.push(`${N(e)} wants approval to run ${e.pendingTool}.`) : e.waitingForInput && r.push(`${N(e)} is waiting for you${e.lastMessage ? ": " + M(e.lastMessage) : "."}`);
	let i = n.filter((e) => e.running && !e.waitingForInput && !e.pendingTool);
	if (i.length) {
		let e = i.slice(0, 3).map(N), t = i.length > 3 ? ` and ${i.length - 3} more` : "";
		r.push(`${e.join(", ")}${t} ${i.length === 1 ? "is" : "are"} still working.`);
	}
	if (!r.length) return { say: "Nothing is waiting for you, and no session is working right now." };
	let a = r.slice(0, t), o = r.length - a.length;
	return { say: a.join(" ") + (o > 0 ? ` ${o} more on screen.` : "") };
}
function Se(e, t) {
	let n = he(e, t, .5);
	return n ? {
		say: `Now talking to ${N(n)}.`,
		target: n.key
	} : { say: `I could not find a session called ${e.trim()}.` };
}
function Ce(e, t, n, r) {
	if (n) {
		let e = t[n.key] ?? 0, i = n.messageCount ?? r?.length ?? 0;
		if (i <= e) return { say: `Nothing new in ${N(n)} since you last heard from it.` };
		let a = r ? oe(r) : "";
		return a ? { say: `${N(n)} says: ${se(a, 600)}` } : { say: `${N(n)} has ${i - e} new messages, but no reply to read yet.` };
	}
	let i = [...e].filter((e) => (e.messageCount ?? 0) > (t[e.key] ?? 0)).sort((e, t) => t.lastActive - e.lastActive);
	if (!i.length) return { say: "No session has anything new since you last checked." };
	let a = i.slice(0, 4).map(N), o = i.length > 4 ? ` and ${i.length - 4} more` : "";
	return { say: `New activity in ${a.join(", ")}${o}. Say updates on, then a name, to hear one.` };
}
//#endregion
//#region src/App.tsx
var we = {
	idle: "Ready",
	recording: "Listening",
	transcribing: "Transcribing",
	sending: "Sending",
	waiting: "Waiting for the reply",
	speaking: "Speaking",
	error: "Something went wrong"
}, Te = {
	off: "Not listening",
	connecting: "Connecting",
	preparing: "Loading the speech model",
	listening: "Listening",
	reconnecting: "Reconnecting",
	error: "Stopped"
}, Ee = 6e5, De = 350, Oe = 2500;
function ke(e, t) {
	try {
		return JSON.parse(localStorage.getItem(e) ?? "");
	} catch {
		return t;
	}
}
function P() {
	let p = e(), m = n(), h = l(null), [g, ue] = u(() => localStorage.getItem("voice-room:mode") === "live" ? "live" : "ptt"), [_, v] = u(() => localStorage.getItem("voice-room:target") ?? ""), [y, b] = u("idle"), [x, S] = u(""), [C, pe] = u(0), [w, T] = u(() => localStorage.getItem("voice-room:speak") !== "off"), [me, ge] = u(null), [E, D] = u([]), [O, _e] = u("off"), [k, A] = u(""), [j, M] = u(""), N = l(null), P = l(null), F = l(null), I = l(null), L = l(new fe()), R = l({
		text: "",
		endedAt: 0
	}), z = l(void 0), B = l(ke("voice-room:heard", {})), V = l("idle");
	V.current = y;
	let H = m.sessions ?? [], Ae = re(() => H.map((e) => ({
		key: e.key,
		title: e.title,
		lastActive: e.lastActive,
		running: e.running,
		waitingForInput: e.waitingForInput,
		lastMessage: e.lastMessage,
		messageCount: e.messageCount,
		pendingTool: e.pendingApproval?.tool
	})), [H]), U = l(Ae);
	U.current = Ae, c(() => {
		localStorage.setItem("voice-room:target", _);
	}, [_]), c(() => {
		localStorage.setItem("voice-room:speak", w ? "on" : "off");
	}, [w]), c(() => {
		localStorage.setItem("voice-room:mode", g);
	}, [g]);
	let W = s((e) => {
		let t = U.current.find((t) => t.key === e);
		t && (B.current = {
			...B.current,
			[e]: t.messageCount ?? 0
		}, localStorage.setItem("voice-room:heard", JSON.stringify(B.current)));
	}, []);
	c(() => {
		!_ && H.length && v(H[0].key);
	}, [H, _]), c(() => (p.get("/api/stt/status").then((e) => ge(!!(e?.available ?? e?.ok))).catch(() => ge(!1)), () => {
		h.current?.close(), I.current?.stop();
	}), [p]), c(() => {
		if (y !== "recording" && O !== "listening") {
			pe(0);
			return;
		}
		let e = 0, t = () => {
			pe((O === "listening" ? I.current?.level() : h.current?.level()) ?? 0), e = requestAnimationFrame(t);
		};
		return e = requestAnimationFrame(t), () => cancelAnimationFrame(e);
	}, [y, O]);
	let G = s((e) => {
		S(e), b("error");
	}, []), K = s(async (e) => (await p.get(`/api/chat/slots/${encodeURIComponent(e)}?limit=40`))?.messages ?? [], [p]), q = s(() => {
		let e = P.current;
		P.current = null, e && p.post("/api/voice/cancel", {
			slot: e.slot,
			request_id: e.id
		}).catch(() => {}), N.current &&= (N.current.pause(), null), R.current = {
			...R.current,
			endedAt: Date.now()
		}, b((e) => e === "speaking" ? "idle" : e);
	}, [p]), J = s(async (e, t) => {
		let n = se(t);
		if (!w || !n) {
			b("idle");
			return;
		}
		(P.current || N.current) && q();
		let r = ce();
		P.current = {
			slot: e,
			id: r
		}, R.current = {
			text: n,
			endedAt: 0
		}, b("speaking");
		try {
			await p.post("/api/voice/synthesize", {
				text: n,
				slot: e,
				request_id: r
			});
		} catch (e) {
			P.current?.id === r && (P.current = null, G("Text-to-speech failed: " + String(e?.message ?? e)));
		}
	}, [
		p,
		G,
		w,
		q
	]);
	t("voice_complete", (e) => {
		let t = e, n = P.current;
		if (!t || !n || t.request_id !== n.id) return;
		if (P.current = null, !t.audio) {
			b("idle");
			return;
		}
		let r = URL.createObjectURL(new Blob([le(t.audio)], { type: t.audioMime || "audio/wav" })), i = new Audio(r);
		N.current = i;
		let a = () => {
			URL.revokeObjectURL(r), N.current === i && (N.current = null, R.current = {
				...R.current,
				endedAt: Date.now()
			}, b("idle"));
		};
		i.onended = a, i.play().catch(a);
	});
	let Y = s(async () => {
		let e = F.current;
		if (e) {
			F.current = null, window.clearTimeout(e.timer);
			try {
				let t = oe(await K(e.slot)), n = t && t !== e.before ? t : "";
				D((t) => {
					let r = [...t], i = r.map((e) => e.to).lastIndexOf(e.slot), a = i >= 0 ? i : r.length - 1;
					return a >= 0 && (r[a] = {
						...r[a],
						reply: n || "(no new reply)"
					}), r;
				}), n ? (W(e.slot), await J(e.slot, n)) : b("idle");
			} catch (e) {
				G("Could not read the reply: " + String(e?.message ?? e));
			}
		}
	}, [
		G,
		W,
		K,
		J
	]);
	t("chat_done", (e) => {
		let t = e, n = F.current;
		n && t && !t.continuing && (t.slot ?? t.key) === n.slot && Y();
	}), c(() => {
		let e = F.current;
		if (!e) return;
		let t = H.find((t) => t.key === e.slot);
		t && (t.running ? e.sawRunning = !0 : e.sawRunning && Y());
	}, [H, Y]);
	let X = s(async (e, t) => {
		b("sending");
		let n = "";
		try {
			n = oe(await K(e));
		} catch {}
		let r = await m.send(e, t);
		r.status !== "dispatched" && r.status !== "queued" && r.status !== "unknown" ? G(`The session did not take the message (${r.status}${r.reason ? ": " + r.reason : ""}).`) : (D((n) => [...n.slice(-19), {
			heard: t,
			reply: "",
			at: Date.now(),
			to: e
		}]), b("waiting"), F.current && window.clearTimeout(F.current.timer), F.current = {
			slot: e,
			before: n,
			sawRunning: !1,
			timer: window.setTimeout(() => {
				Y();
			}, Ee)
		});
	}, [
		G,
		Y,
		m,
		K
	]), je = s((e) => U.current.find((t) => t.key === e)?.title || e, []), Me = s(async (e) => {
		let t = R.current;
		if ((V.current === "speaking" || Date.now() - t.endedAt < Oe) && ye(e, t.text)) {
			M(`Ignored (sounded like the reply): ${e}`);
			return;
		}
		let n = ve(e, U.current, {
			now: Date.now(),
			lastTarget: z.current,
			picked: _
		}), r = (t) => D((n) => [...n.slice(-19), {
			heard: e,
			reply: t,
			at: Date.now()
		}]);
		switch (n.kind) {
			case "stop":
				q(), M("Stopped");
				return;
			case "none":
				M(`Not sent: ${n.why}`);
				return;
			case "tool": {
				let e;
				if (n.tool === "voice_room_next_steps") e = xe(U.current);
				else if (n.tool === "voice_room_switch_session") e = Se(n.session ?? "", U.current), e.target && (v(e.target), z.current = {
					key: e.target,
					at: Date.now()
				});
				else {
					let t = n.session ? he(n.session, U.current, .5) : null;
					if (n.session && !t) e = { say: `I could not find a session called ${n.session}.` };
					else {
						let n;
						if (t) try {
							n = await K(t.key);
						} catch {
							n = void 0;
						}
						e = Ce(U.current, B.current, t, n), t && W(t.key);
					}
				}
				M(`Command: ${n.tool}`), r(e.say), await J("", e.say);
				return;
			}
			case "send": z.current = {
				key: n.key,
				at: Date.now()
			}, M(`To ${je(n.key)} (${n.reason})`), V.current === "speaking" && q(), await X(n.key, n.text);
		}
	}, [
		W,
		K,
		J,
		X,
		q,
		_,
		je
	]), Ne = l({
		handleUtterance: Me,
		stopSpeaking: q
	});
	Ne.current = {
		handleUtterance: Me,
		stopSpeaking: q
	};
	let Z = s((e) => {
		A(""), e && Ne.current.handleUtterance(e);
	}, []), Pe = s(async () => {
		S(""), V.current === "error" && b("idle"), L.current.reset();
		let e = new de({
			onState: (e, t) => {
				_e(e), e === "error" && t && S(t);
			},
			onPartial: (e) => {
				L.current.partialText(e, Date.now()), A(L.current.caption), be(e, V.current === "speaking", R.current.text) && Ne.current.stopSpeaking();
			},
			onFinal: (e) => {
				L.current.finalText(e, Date.now()), A(L.current.caption);
			},
			onEndpoint: () => Z(L.current.flush())
		});
		I.current = e, await e.start();
	}, [Z]), Fe = s(() => {
		I.current?.stop(), I.current = null, Z(L.current.flush());
	}, [Z]);
	c(() => {
		if (O === "off" || O === "error") return;
		let e = window.setInterval(() => {
			let e = L.current.tick(Date.now());
			e && Z(e);
		}, 200);
		return () => window.clearInterval(e);
	}, [O, Z]), c(() => {
		g !== "live" && Fe();
	}, [g, Fe]);
	let Ie = s(async () => {
		if (g === "ptt") {
			if (!_) G("Pick a session first.");
			else if (y === "speaking" && q(), y === "idle" || y === "error" || y === "speaking") {
				S("");
				try {
					h.current ||= new ae(), await h.current.open(), h.current.start(), b("recording");
				} catch (e) {
					G("Microphone unavailable: " + String(e?.message ?? e));
				}
			}
		}
	}, [
		G,
		g,
		y,
		q,
		_
	]), Q = s(async () => {
		if (!h.current?.recording) return;
		let e = await h.current.stop();
		if (!e || e.ms < De) b("idle");
		else {
			b("transcribing");
			try {
				let t = new FormData();
				t.append("audio", e.blob, e.filename);
				let n = ((await p.request("/api/stt/transcribe", {
					method: "POST",
					body: t
				}))?.text ?? "").trim();
				if (!n) {
					G("Heard nothing. Hold the button a little longer and speak up.");
					return;
				}
				await X(_, n);
			} catch (e) {
				G("Speech-to-text failed: " + String(e?.message ?? e));
			}
		}
	}, [
		p,
		G,
		X,
		_
	]);
	c(() => {
		if (g !== "ptt") return;
		let e = (e) => e instanceof HTMLElement && (e.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)), t = (t) => {
			t.code !== "Space" || t.repeat || e(t.target) || (t.preventDefault(), Ie());
		}, n = (t) => {
			t.code !== "Space" || e(t.target) || (t.preventDefault(), Q());
		};
		return window.addEventListener("keydown", t), window.addEventListener("keyup", n), () => {
			window.removeEventListener("keydown", t), window.removeEventListener("keyup", n);
		};
	}, [
		g,
		Ie,
		Q
	]);
	let Le = H.find((e) => e.key === _), Re = y === "transcribing" || y === "sending" || y === "waiting", $ = O !== "off" && O !== "error";
	return /* @__PURE__ */ f(ie, { children: [/* @__PURE__ */ d(te, {
		title: "Voice Room",
		subtitle: g === "ptt" ? "Hold Talk or the space bar, speak, release." : "Start listening and just talk. Name a session to address it, or say what’s next, switch to, or any updates."
	}), /* @__PURE__ */ f("div", {
		className: "px-6 pb-8 overflow-y-auto flex-1 min-h-0 grid gap-4 lg:grid-cols-[280px_1fr]",
		children: [/* @__PURE__ */ f(a, { children: [/* @__PURE__ */ d(o, { children: "Session" }), m.can.sessions ? H.length === 0 ? /* @__PURE__ */ d(ee, {
			icon: null,
			title: "No sessions",
			subtitle: "Start a chat session, then come back."
		}) : /* @__PURE__ */ d("ul", {
			className: "flex flex-col gap-1 max-h-[60vh] overflow-y-auto",
			children: H.map((e) => /* @__PURE__ */ d("li", { children: /* @__PURE__ */ f("button", {
				type: "button",
				onClick: () => {
					v(e.key), z.current = {
						key: e.key,
						at: Date.now()
					};
				},
				className: `w-full text-left rounded px-2 py-1.5 text-sm ${e.key === _ ? "bg-accent/15 font-medium" : "hover:bg-surface-2"}`,
				children: [/* @__PURE__ */ d("span", {
					className: "block truncate",
					children: e.title || e.key
				}), /* @__PURE__ */ d("span", {
					className: "block text-xs text-muted truncate",
					children: e.running ? "working" : e.waitingForInput ? "waiting for you" : e.agentLabel
				})]
			}) }, e.key))
		}) : /* @__PURE__ */ d("p", {
			className: "text-sm text-muted",
			children: "This page may not read the session list."
		})] }), /* @__PURE__ */ f("div", {
			className: "flex flex-col gap-4",
			children: [/* @__PURE__ */ f(a, { children: [
				/* @__PURE__ */ f("div", {
					className: "flex items-center justify-between gap-3 mb-3 flex-wrap",
					children: [/* @__PURE__ */ d(o, { children: Le ? Le.title || Le.key : "No session picked" }), /* @__PURE__ */ f("div", {
						className: "flex items-center gap-2",
						children: [
							me === !1 && /* @__PURE__ */ d(r, {
								variant: "warn",
								children: "speech-to-text not ready"
							}),
							g === "live" && /* @__PURE__ */ d(r, {
								variant: O === "error" ? "err" : $ ? "aim" : "muted",
								children: Te[O]
							}),
							/* @__PURE__ */ d(r, {
								variant: y === "error" ? "err" : y === "idle" ? "muted" : "aim",
								children: we[y]
							})
						]
					})]
				}),
				/* @__PURE__ */ d("div", {
					className: "mb-3",
					children: /* @__PURE__ */ d(ne, {
						ariaLabel: "Voice mode",
						value: g,
						onChange: ue,
						segments: [{
							key: "ptt",
							label: "Push-to-talk"
						}, {
							key: "live",
							label: "Hands-free"
						}]
					})
				}),
				g === "ptt" ? /* @__PURE__ */ d("div", {
					className: "flex flex-col items-center gap-3 py-4",
					children: /* @__PURE__ */ d("button", {
						type: "button",
						"aria-label": "Hold to talk",
						disabled: !_ || Re || !m.can.send,
						onPointerDown: (e) => {
							e.currentTarget.setPointerCapture(e.pointerId), Ie();
						},
						onPointerUp: () => {
							Q();
						},
						onPointerCancel: () => {
							Q();
						},
						className: `h-28 w-28 rounded-full text-lg font-semibold select-none transition
                    ${y === "recording" ? "bg-red-500 text-white scale-105" : "bg-accent text-white"}
                    disabled:opacity-40`,
						style: y === "recording" ? { boxShadow: `0 0 0 ${4 + C * 24}px rgba(239,68,68,0.25)` } : void 0,
						children: y === "recording" ? "Release" : "Talk"
					})
				}) : /* @__PURE__ */ f("div", {
					className: "flex flex-col items-center gap-3 py-4",
					children: [
						/* @__PURE__ */ d("button", {
							type: "button",
							"aria-label": $ ? "Stop listening" : "Start listening",
							disabled: !m.can.send,
							onClick: () => {
								$ ? Fe() : Pe();
							},
							className: `h-28 w-28 rounded-full text-base font-semibold select-none transition
                    ${$ ? "bg-red-500 text-white" : "bg-accent text-white"} disabled:opacity-40`,
							style: $ ? { boxShadow: `0 0 0 ${4 + C * 24}px rgba(239,68,68,0.25)` } : void 0,
							children: $ ? "Stop" : "Listen"
						}),
						/* @__PURE__ */ d("p", {
							className: "text-sm min-h-[1.5em] text-center max-w-md",
							children: k ? /* @__PURE__ */ d("span", { children: k }) : /* @__PURE__ */ d("span", {
								className: "text-muted",
								children: $ ? "Say something." : ""
							})
						}),
						j && /* @__PURE__ */ d("p", {
							className: "text-xs text-muted text-center max-w-md",
							children: j
						})
					]
				}),
				/* @__PURE__ */ f("div", {
					className: "flex items-center justify-center gap-4 text-sm",
					children: [/* @__PURE__ */ f("label", {
						className: "flex items-center gap-1.5",
						children: [/* @__PURE__ */ d("input", {
							type: "checkbox",
							checked: w,
							onChange: (e) => T(e.target.checked)
						}), "Read replies aloud"]
					}), y === "speaking" && /* @__PURE__ */ d(i, {
						type: "button",
						onClick: q,
						children: "Stop reply"
					})]
				}),
				x && /* @__PURE__ */ d("p", {
					className: "text-sm text-red-500 text-center mt-2",
					children: x
				})
			] }), /* @__PURE__ */ f(a, { children: [/* @__PURE__ */ d(o, { children: "This visit" }), E.length === 0 ? /* @__PURE__ */ d("p", {
				className: "text-sm text-muted",
				children: "What you say and what comes back shows up here."
			}) : /* @__PURE__ */ d("ol", {
				className: "flex flex-col gap-3",
				children: [...E].reverse().map((e) => /* @__PURE__ */ f("li", {
					className: "text-sm",
					children: [/* @__PURE__ */ f("p", { children: [/* @__PURE__ */ f("span", {
						className: "text-muted",
						children: [
							"You",
							e.to ? ` to ${je(e.to)}` : "",
							": "
						]
					}), e.heard] }), /* @__PURE__ */ f("p", {
						className: "whitespace-pre-wrap",
						children: [/* @__PURE__ */ d("span", {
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
export { P as default };
