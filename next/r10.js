"use strict";
// Iron Coach: records Garmin R10 shots in Edge or Chrome over Web Bluetooth.
// R10 protocol ported from tenover 0.7.0 (github.com/divotmaker/10over), Copyright 2026 Eric Thill, MIT License:
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
// documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
// rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
// persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and
// this permission notice shall be included in all copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
// WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
// Not affiliated with or endorsed by Garmin.
// ---------- R10 messages ----------
const u16 = v => [v & 255, v >> 8 & 255], u32 = v => [...u16(v & 65535), ...u16(v >>> 16)];
const hex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");

function crc16(b) {
  let c = 0;
  for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? c >> 1 ^ 0xA001 : c >> 1; }
  return c;
}
function cobsEncode(d) {
  const out = [];
  for (let i = 0; i < d.length;) {
    const s = i;
    while (i < d.length && d[i] !== 0 && i - s < 254) i++;
    out.push(i - s + 1, ...d.slice(s, i));
    if (i < d.length && d[i] === 0) i++;
  }
  return out;
}
function cobsDecode(d) {
  const out = [];
  for (let i = 0; i < d.length;) {
    const code = d[i++];
    if (i + code - 1 > d.length) throw new Error("broken frame");
    for (let k = 1; k < code; k++) out.push(d[i++]);
    if (code < 255 && i < d.length) out.push(0);
  }
  if (out.at(-1) === 0) out.pop();
  return out;
}
function buildFrame(type, payload) {
  const f = [...u16(payload.length + 6), ...u16(type), ...payload];
  return [...f, ...u16(crc16(f))];
}
function parseFrame(f) {
  if (f.length < 6) throw new Error("short frame");
  if (crc16(f.slice(0, -2)) !== (f.at(-2) | f.at(-1) << 8)) throw new Error("bad checksum");
  const short = f[3] & 128;
  return { type: short ? f[2] + 5000 : f[2] | f[3] << 8, txn: short ? f[3] & 127 : null, payload: f.slice(4, -2) };
}

// Protobuf: a message becomes { fieldNumber: [values] }. Nested messages stay bytes until asked for.
function pb(bytes) {
  const b = Uint8Array.from(bytes), v = new DataView(b.buffer), out = {};
  let i = 0;
  const varint = () => {
    let r = 0, m = 1;
    for (;;) { if (i >= b.length) throw new Error("cut-off message"); const x = b[i++]; r += (x & 127) * m; if (x < 128) return r; m *= 128; }
  };
  while (i < b.length) {
    const tag = varint(), n = Math.floor(tag / 8), wire = tag & 7;
    let val;
    if (wire === 0) val = varint();
    else if (wire === 5) { if (i + 4 > b.length) throw new Error("cut-off message"); val = v.getFloat32(i, true); i += 4; }
    else if (wire === 1) { i += 8; if (i > b.length) throw new Error("cut-off message"); }
    else if (wire === 2) { const len = varint(); if (i + len > b.length) throw new Error("cut-off message"); val = b.slice(i, i + len); i += len; }
    else throw new Error("unknown field type " + wire);
    (out[n] ??= []).push(val);
  }
  return out;
}
const sub = (m, n) => m?.[n] ? pb(m[n][0]) : null;
const num = (m, n) => m?.[n]?.[0];

const SUBSCRIBE = [0xf2, 1, 6, 0x0a, 4, 0x0a, 2, 8, 8], WAKE = [0xb2, 2, 2, 0x1a, 0], LEVEL = [0xb2, 2, 2, 0x2a, 0];
function environment(feet) {
  const f = [[1, 20], [2, 0.5], [3, 0], [4, 1.2], [5, feet / 3]].flatMap(([n, x]) =>
    [n << 3 | 5, ...new Uint8Array(new Float32Array([x]).buffer)]);
  return [0xb2, 2, f.length + 2, 0x5a, f.length, ...f];
}

// The R10 sends exactly 0 for an angle or speed that it couldn't read.
const read = x => Number.isFinite(x) && x !== 0 ? x : null;
function decodeShot(m) {
  const ball = sub(m, 3), club = sub(m, 4), t = sub(m, 5);
  const back = num(t, 2) - num(t, 1), down = num(t, 3) - num(t, 2);
  const timed = back > 100 && back < 3000 && down > 50 && down < 1500;
  const speed = read(num(ball, 3));
  return {
    id: num(m, 1) ?? 0, practice: num(m, 2) !== 1 || !speed,
    // A ball with no club behind it is usually a stray reading, so it is kept but not counted.
    doubtful: !!speed && !read(num(club, 1)),
    ballSpeed: speed, launch: read(num(ball, 1)), direction: read(num(ball, 2)),
    spin: read(num(ball, 5)), spinAxis: ball && num(ball, 4) !== undefined ? -num(ball, 4) || 0 : null,
    spinMeasured: num(ball, 6) === 3,
    clubSpeed: read(num(club, 1)), face: read(num(club, 2)), path: read(num(club, 3)), attack: read(num(club, 4)),
    backMs: timed ? back : null, downMs: timed ? down : null,
  };
}
function decodeEnvelope(bytes) {
  const env = pb(bytes), alerts = sub(env, 30), mon = sub(env, 38), out = [];
  if (alerts?.[2]) out.push({ kind: "subscribed", ok: num(sub(sub(alerts, 2), 1), 1) === 0 });
  const report = sub(sub(alerts, 3), 1001);
  if (report?.[2]) out.push({ kind: "shot", shot: decodeShot(sub(report, 2)) });
  if (report?.[1]) out.push({ kind: "state", state: num(sub(report, 1), 1) ?? 0 });
  if (report?.[3]) out.push({ kind: "fault", cause: num(sub(report, 3), 1) ?? 0 });
  if (mon?.[4]) out.push({ kind: "wake", status: num(sub(mon, 4), 1) ?? 0 });
  if (mon?.[6]) { const o = sub(sub(mon, 6), 1); out.push({ kind: "level", roll: num(o, 1) ?? 0, pitch: num(o, 2) ?? 0 }); }
  if (mon?.[12]) out.push({ kind: "environment", ok: num(sub(mon, 12), 1) === 1 });
  return out;
}

// One connection's conversation. send(channel, bytes) writes; on(event) reports.
class Session {
  constructor(send, on, note) {
    Object.assign(this, { send, on, note, phase: "registering", handle: 0, buf: [], req: 1, recent: [], shots: [], partial: null, state: null });
  }
  start() {
    // Close what an earlier connection left open, or the R10 refuses to send shots.
    this.send("control", [0, 5, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    this.send("control", [0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
  }
  frame(f) {
    const w = [0, ...cobsEncode(f), 0];
    for (let i = 0; i < w.length; i += 19) this.send("data", [this.handle, ...w.slice(i, i + 19)]);
  }
  request(body) {
    const id = this.req; this.req = this.req % 65535 + 1;
    this.frame(buildFrame(5043, [...u16(id), ...u32(0), ...u32(body.length), ...u32(body.length), ...body]));
  }
  ack(m, extra = []) {
    const p = [...u16(m.type), 0, ...extra];
    this.frame(buildFrame(m.txn === null ? 5000 : (m.txn | 128) << 8, p));
  }
  receive(chunk) {
    chunk = Array.from(chunk);
    if (this.phase === "registering") {
      if (chunk[0] === 0 && chunk[1] === 6) return this.note("old session closed");
      if (chunk.length < 15 || chunk[1] !== 1) return;
      if (chunk[12] !== 0) return this.on({ kind: "refused", status: chunk[12] });
      this.handle = chunk[13]; this.phase = "handshake";
      return this.note("registered, handle " + this.handle);
    }
    if (chunk[0] !== this.handle) return;
    this.buf.push(...chunk.slice(1));
    for (;;) {
      const a = this.buf.indexOf(0), z = a < 0 ? -1 : this.buf.indexOf(0, a + 1);
      if (z < 0) { if (this.buf.length > 65536) this.buf = []; return; }
      const part = this.buf.slice(a + 1, z);
      // An empty frame means these two zeros end one frame and begin the next: keep the second.
      this.buf.splice(0, part.length ? z + 1 : z);
      if (part.length) try { this.message(parseFrame(cobsDecode(part))); } catch (e) { this.note("skipped a bad message: " + e.message); }
    }
  }
  message(m) {
    const p = m.payload;
    if (m.type === 5024) {
      const names = ["Iron Coach", "Windows", "PC"].flatMap(s => [s.length, ...new TextEncoder().encode(s)]);
      this.frame(buildFrame(5000, [...u16(5024), 0, ...u16(150), 255, 255, 255, 255, 255, 255, ...u16(100), 255, 255, ...names, 1]));
    } else if (m.type === 5050) {
      this.frame(buildFrame(5000, [...u16(5050), 0]));
      this.frame(buildFrame(5050, [13, 0, 0, 0, 0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
      this.phase = "configured";
    } else if (m.type === 5011 || m.type === 5012) {
      this.frame(buildFrame(5000, [...u16(m.type), 0, 0]));
    } else if (m.type === 5000) {
      if (p[2]) this.note(`R10 rejected message ${p[0] | p[1] << 8}, status ${p[2]}`);
      else if ((p[0] | p[1] << 8) === 5050 && this.phase === "configured") {
        this.phase = "subscribing"; this.note("handshake complete"); this.request(SUBSCRIBE);
      }
    } else if (m.type === 5043 || m.type === 5044) {
      this.ack(m, p.length >= 6 ? [...p.slice(0, 6), 0, 0] : []);
      const now = Date.now(), key = m.txn + ":" + hex(p);
      if (m.txn !== null) {
        this.recent = this.recent.filter(r => now - r.at < 15000);
        if (this.recent.some(r => r.key === key)) return;
        this.recent.push({ key, at: now });
      }
      const body = this.join(p);
      if (body) { this.note("message " + hex(body)); for (const e of decodeEnvelope(body)) this.event(e, now); }
    }
  }
  join(p) {
    if (p.length < 14) throw new Error("short message");
    const at = k => (p[k] | p[k + 1] << 8 | p[k + 2] << 16 | p[k + 3] << 24) >>> 0;
    const id = p[0] | p[1] << 8, offset = at(2), total = at(6), piece = p.slice(14, 14 + at(10));
    if (offset === 0) {
      if (piece.length >= total) return piece;
      this.partial = { id, bytes: piece }; return null;
    }
    if (this.partial?.id !== id || this.partial.bytes.length !== offset) return null;
    this.partial.bytes.push(...piece);
    if (this.partial.bytes.length < total) return null;
    const whole = this.partial.bytes; this.partial = null; return whole;
  }
  event(e, now) {
    if (e.kind === "subscribed" && this.phase === "subscribing") { this.phase = "waking"; this.request(WAKE); }
    if (e.kind === "wake") {
      if (this.phase === "waking") this.phase = "active";
      this.on(e);
      if (e.status === 1) { this.state = 2; this.on({ kind: "state", state: 2 }); }
      return;
    }
    if (e.kind === "state") {
      if (this.state === e.state) return;
      this.state = e.state;
      if (e.state === 0 && this.phase === "active") this.request(WAKE);
    }
    if (e.kind === "shot") {
      this.shots = this.shots.filter(s => now - s.at < 60000);
      if (this.shots.some(s => s.id === e.shot.id)) return;
      this.shots.push({ id: e.shot.id, at: now });
    }
    this.on(e);
  }
}

