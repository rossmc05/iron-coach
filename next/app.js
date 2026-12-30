"use strict";
const VERSION = "0.11 test";
const $ = id => document.getElementById(id);
const make = (tag, text, look) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (look) e.className = look; return e; };
// This version keeps its own copy of everything, and starts from what 0.5 already had.
const store = (k, v) => { try { localStorage.setItem("iron6-" + k, JSON.stringify(v)); return true; } catch { return false; } };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem("iron6-" + k) ?? localStorage.getItem("iron-" + k)) ?? d; } catch { return d; } };
let shots = load("shots", []), reviews = load("reviews", {}), chosen = load("drill", null), speak = load("speak", true), club = load("club", "7 iron"), feet = load("feet", 7);
let page = "practice", device = null, remembered = false, wanted = false, live = null, lines = [], mine = [];

const stamp = (d = new Date()) => d.toLocaleString("sv").replace(" ", "T");
const fileStamp = () => stamp().replaceAll(":", "").replace("T", "-");
const visit = fileStamp();
function log(s) { lines.push(stamp() + " " + s); if (lines.length > 20000) lines.splice(0, 5000); saveSoon(10000); }
function status(text, look = "") { if ($("status").textContent !== text) $("status").textContent = text; $("status").className = look; }
const stayAwake = () => { if (wanted && document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => {}); };
document.addEventListener("visibilitychange", stayAwake);

// ---------- Swings ----------
// The drill you picked, or the first one you haven't learned yet.
const drillNow = () => Drills.byId(chosen) ?? Drills.current(shots, goodReviews());
const day = () => stamp().slice(0, 10);
function hit(shot) {
  const s = { at: stamp(), club, feet, ...shot }, d = drillNow();
  // Speeds no iron swing gives are misreads. They stay in the files but don't count.
  if (s.ballSpeed && s.clubSpeed && s.ballSpeed / s.clubSpeed > 1.55) s.excluded = true;
  // A drill with a ball counts each ball the R10 saw. Anything else is kept, but not judged.
  if (d.ball && s.ballSpeed && s.clubSpeed && !s.doubtful) { s.phase = "throw"; s.drill = d.id; s.session = day(); }
  else if (s.ballSpeed && !d.ball) status(`${d.name} has no ball. Pick drill 3, 4 or 5 to hit one.`, "bad");
  log("shot " + JSON.stringify(s)); shots.push(s); mine.push(s); keep(); saveSoon(0); draw();
  if (s.phase || (d.ball && !s.doubtful && s.ballSpeed)) keepClip(s);
}
// Drills without a ball: the webcam notices the swing by itself.
let watching = false;
setInterval(async () => {
  const d = drillNow();
  if (watching || working || d.ball || page !== "practice" || !front.stream || front.focusing) return;
  watching = true;
  try {
    const at = await Swing.watch($("view"), d.hand === "left");
    if (at !== null && drillNow() === d) {
      const s = { at: stamp(), club, feet, id: Math.floor(Date.now() % 1e8), practice: true, doubtful: false, phase: "throw", drill: d.id, session: day() };
      log("swing seen for " + d.id); shots.push(s); mine.push(s); keep(); draw(); keepClip(s, at * 1000 - 900);
    }
  } catch (e) { log("watching: " + e.message); }
  watching = false;
}, 90);
function keep() { if (!store("shots", shots.slice(-3000)) | !store("reviews", reviews)) status("The browser's storage is full. Choose a folder to keep saving.", "bad"); }
function change(s, what) { Object.assign(s, what); if (!mine.includes(s)) mine.push(s); keep(); saveSoon(0); draw(); }

// ---------- Reading the swing in each video ----------
let jobs = [], working = false;
function reviewSoon(s, first = true) {
  if (!s.video || reviews[s.video] || jobs.includes(s)) return;
  if (first) jobs.unshift(s); else jobs.push(s);
  work();
}
async function work() {
  if (working) return;
  working = true;
  while (jobs.length) {
    // Leave the PC free while the R10 is reading a shot.
    if (live && (live.session.state === 3 || live.session.state === 4) && performance.now() - swingAt < 10000) { await new Promise(r => setTimeout(r, 500)); continue; }
    const s = jobs.shift();
    try {
      const blob = await clipOf(s);
      if (!blob) continue;
      const t = performance.now(); while (watching) await new Promise(r => setTimeout(r, 20));
      reviews[s.video] = await Swing.review(blob, s.videoFrom ?? 0, Drills.byId(s.drill)?.hand === "left");
      log(`swing ${s.video} read in ${((performance.now() - t) / 1000).toFixed(1)} s ${JSON.stringify(reviews[s.video])}`);
    } catch (e) { reviews[s.video] = { problem: e.message }; log(`swing ${s.video}: ${e.message}`); }
    swingsChanged = true; keep(); saveSoon(1000); draw(); tell(s);
  }
  working = false; draw();
}
const goodReviews = () => Object.fromEntries(Object.entries(reviews).filter(([, r]) => !r.problem));

// ---------- Drills page ----------
// Reads the one thing to fix out loud, so you can stay on the mat.
let told = "";
function tell(s) {
  if (!speak || !window.speechSynthesis || s !== lastRep() || told === s.video) return;
  told = s.video;
  const j = reviews[s.video]?.problem ? null : Drills.judge(s, reviews[s.video]), text = j ? j.say : "I couldn't see that swing.";
  if (!text) return;
  const done = Drills.progress(shots, goodReviews(), s.drill), u = new SpeechSynthesisUtterance(text + (j?.ok && done.now ? ` That's ${done.good} of 5. You're ready for the next drill.` : ""));
  u.voice = speechSynthesis.getVoices().find(v => v.localService && v.lang.startsWith("en")) ?? null; // a voice on this PC, so nothing goes online
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
const lastRep = () => shots.findLast(s => s.drill === drillNow().id && s.phase === "throw" && !s.excluded && s.at.slice(0, 10) === day());
let painted = "", shownDrill = "";
function practice() {
  const d = drillNow(), good = goodReviews(), p = Drills.progress(shots, good, d.id), s = lastRep(), i = Drills.LIST.indexOf(d);
  $("steps").replaceChildren(...Drills.LIST.map((x, n) => {
    const b = make("button", null), q = Drills.progress(shots, good, x.id); b.append(make("b", q.learned ? "✓" : String(n + 1)), " " + x.name);
    if (x === d) b.setAttribute("aria-current", "step"); b.onclick = () => { b.blur(); pick(x.id); }; return b;
  }));
  if (shownDrill !== d.id) {
    shownDrill = d.id; film = performance.now();
    $("name").textContent = d.name; $("cue").textContent = d.cue; $("kit").textContent = d.kit; $("why").textContent = d.why;
    $("how").replaceChildren(...d.steps.map(t => make("li", t)));
  }
  const r = s && reviews[s.video], j = s && Drills.judge(s, r?.problem ? null : r), reading = s && !r && (s.video || front.stream);
  const v = $("verdict");
  v.className = !j || reading || j.ok === null ? "" : j.ok ? "good" : "low";
  v.textContent = !s ? (!front.stream ? "Turn on the webcam to start" : d.ball ? (wanted ? "Hit one when you're ready" : "Connect the R10 to start") : "Swing when you're ready")
    : reading ? "Reading your swing…" : j.ok === null ? "Couldn't read that one" : j.ok ? "✓ Good throw" : "▼ " + j.miss.text;
  $("fix").textContent = !s || reading ? "" : j.ok === null ? (r?.problem ? "Stand so your whole body is in the picture, then try again." : "It won't count. Try another.") : j.fix;
  $("checks").replaceChildren(...(s && !reading ? j.checks : []).map(c => {
    const li = make("li", null, c.ok === null ? "" : c.ok ? "good" : "low"); li.append(make("b", (c.ok === null ? "– " : c.ok ? "✓ " : "▼ ") + c.text), make("span", `${c.by}${c.detail ? ": " + c.detail : ""}`)); return li;
  }));
  $("markers").replaceChildren(...Array.from({ length: Drills.OF }, (_, n) => { const ok = p.last[n]; return make("i", ok === undefined ? "–" : ok ? "✓" : "▼", ok === undefined ? "" : ok ? "good" : "low"); }));
  $("tally").textContent = p.now ? "You've got this one" : `${p.good} of ${Drills.OF}. Get ${Drills.NEED} to move on.`;
  $("onward").hidden = !(p.learned && Drills.LIST[i + 1]); $("onward").className = p.now ? "go" : ""; $("onward").textContent = "Next: " + (Drills.LIST[i + 1]?.name ?? "");
  $("leave").hidden = !s; $("leave").textContent = "Leave out the last swing";
  // Until there is a swing to show, show the live picture so you can place yourself in it.
  const picture = s && r && !r.problem && r.throwAt; $("still").hidden = !picture; $("mirror").hidden = !!picture || !front.stream; $("nothing").hidden = !!picture || !!front.stream;
  if (front.stream && $("mirror").srcObject !== front.stream) $("mirror").srcObject = front.stream;
  $("yours").textContent = picture ? "Your last swing" : front.stream ? "Your webcam. Fit your whole body in." : "Your swing"; $("watchit").hidden = !picture;
  if (picture) paintSwing(s, r, j, d);
}
async function paintSwing(s, r, j, d) {
  const what = (j.miss ?? j.checks.find(c => c.need)).id, shown = what === "solid" ? d.need[0] : what, ok = j.checks.find(c => c.id === shown)?.ok, key = [s.video, shown, allowed].join();
  if (key === painted) return;
  painted = key;
  try { const blob = await clipOf(s); if (!blob) { $("yours").textContent = "That video isn't in the folder."; return; } if (painted === key) await Swing.paint($("still"), blob, r, shown === "arm" ? "arm" : "body", ok); }
  catch (e) { log("picture: " + e.message); }
}
function pick(id) { chosen = id; store("drill", id); speechSynthesis?.cancel(); draw(); }
$("onward").onclick = () => { $("onward").blur(); const n = Drills.LIST[Drills.LIST.indexOf(drillNow()) + 1]; if (n) pick(n.id); };
$("leave").onclick = () => { $("leave").blur(); const s = shots.findLast(x => x === lastRep()); if (s) change(s, { excluded: true }); };
$("watchit").onclick = () => { const s = lastRep(); $("watchit").blur(); document.querySelector('[data-page=shots]').click(); if (s) openClip(s); $("replaytext").scrollIntoView({ block: "start" }); };
const showSpeak = () => { $("speak").textContent = speak ? "Voice on" : "Voice off"; $("speak").setAttribute("aria-pressed", speak); };
$("speak").onclick = () => { speak = !speak; store("speak", speak); if (!speak) window.speechSynthesis?.cancel(); $("speak").blur(); showSpeak(); };
showSpeak();
// The demo plays all the time, or holds still at the throw if the PC asks for less motion.
let film = performance.now(), slow = matchMedia("(prefers-reduced-motion: reduce)").matches;
$("demo").onclick = () => { slow = !slow; film = performance.now(); };
(function roll() { if (page === "practice" && shownDrill) Demo.draw($("demo"), shownDrill, slow ? Demo.throwAt(shownDrill) : (performance.now() - film) / 1000); requestAnimationFrame(roll); })();

// ---------- Shots page ----------
const one = v => v.toFixed(1), mph = v => one(v * Drills.MPH);
const side = v => v == null ? null : one(Math.abs(v)) + "° " + (v < 0 ? "left" : "right");
const FIELDS = [
  ["Ball speed", s => s.ballSpeed && mph(s.ballSpeed) + " mph"], ["Club speed", s => s.clubSpeed && mph(s.clubSpeed) + " mph"],
  ["Launch angle", s => s.launch && one(s.launch) + "°"], ["Start direction", s => side(s.direction)],
  ["Club face, estimate", s => side(s.face)], ["Club path, estimate", s => side(s.path)],
  ["Attack angle, estimate", s => s.attack && one(Math.abs(s.attack)) + "° " + (s.attack < 0 ? "down" : "up")],
  ["Tempo", s => s.backMs && one(s.backMs / s.downMs) + " to 1"],
];
function shotsPage() {
  const shown = shots.filter(x => x.clubSpeed || x.drill), s = shown.at(-1), strays = shots.length - shown.length;
  $("last").replaceChildren(...FIELDS.map(([name, f]) => { const v = s && f(s), d = make("div"); d.append(make("span", name), make("b", v || (s ? "Not read" : "--"), v ? "" : "none")); return d; }));
  $("title").textContent = `${shown.length} shot${shown.length === 1 ? "" : "s"}` + (strays ? `, ${strays} reading${strays > 1 ? "s" : ""} with no club hidden` : "");
  $("rows").replaceChildren(...shown.slice(-200).reverse().map(x => {
    const tr = make("tr", null, (x.practice ? "practice " : "") + (x.excluded ? "out " : "") + (x.video || x.video2 ? "clip" : ""));
    const cells = [(x.video || x.video2 ? "▶ " : "") + x.at.slice(5, 16).replace("T", " "), (Drills.byId(x.drill)?.name ?? x.club) + (x.practice && !Drills.byId(x.drill) ? " (no ball read)" : ""), x.ballSpeed && mph(x.ballSpeed), x.clubSpeed && mph(x.clubSpeed),
      x.launch && one(x.launch) + "°", side(x.direction), side(x.face), side(x.path), x.attack && one(x.attack) + "°", x.spin && Math.round(x.spin) + (x.spinMeasured ? "" : " est."), x.backMs && one(x.backMs / x.downMs)];
    if (x.video || x.video2) { tr.title = "Click to replay this swing"; tr.onclick = () => openClip(x); }
    tr.append(...cells.map(c => make("td", c || "–")));
    const b = make("button", x.excluded ? "Count it" : "Leave out"), td = make("td"); b.onclick = e => { e.stopPropagation(); change(x, { excluded: !x.excluded }); }; td.append(b); tr.append(td);
    return tr;
  }));
}

function draw() { ({ practice, shots: shotsPage })[page](); setup(); }
for (const b of document.querySelectorAll("nav button")) b.onclick = () => {
  page = b.dataset.page; for (const x of document.querySelectorAll("nav button")) { x.toggleAttribute("aria-current", x === b); $(x.dataset.page).hidden = x !== b; }
  b.blur(); draw();
};
// The setup bar points at the next thing to turn on, and goes away on the Practice page once all three are on.
function setup() {
  const done = [allowed, !!front.stream, wanted], todo = done.indexOf(false);
  $("setup").hidden = todo < 0 && page === "practice";
  [$("folder"), $("camera"), $("connect")].forEach((b, i) => { b.classList.toggle("go", i === todo); if (document.activeElement === b) b.blur(); });
}

const REFUSED = "the R10 won't start a new session";
const FAULTS = { 1: "The R10 is too hot. Let it cool down.", 2: "The R10's radar is overloaded. Move it away from fans, lights or metal.", 3: "The R10 isn't level. Adjust its stand." };
function onEvent(e) {
  if (e.kind !== "shot") log(JSON.stringify(e));
  if (e.kind === "subscribed" && !e.ok) {
    const here = live; here.refused = true;
    setTimeout(() => { if (live === here && !here.awake) here.end(REFUSED); }, 6000);
  }
  if (e.kind === "refused") live?.end("the R10 refused the connection");
  else if (e.kind === "wake") {
    if (e.status === 2) return live?.end("the R10 did not wake up");
    live.awake = true; live.session.request(environment(feet));
    if (!live.asked) { live.asked = true; live.session.request(LEVEL); }
  } else if (e.kind === "state") {
    if (e.state === 2) { live.ready = true; onReady(); status("Ready. Hit a shot.", "ready"); }
    else if (e.state === 3 || e.state === 4) {
      if (e.state === 3) swingAt = performance.now();
      status("Reading the shot…");
      // A normal reading takes a few seconds. When the R10 hangs here, it drops the link about 19 seconds in.
      const here = live, session = here.session;
      clearTimeout(here.stuck);
      here.stuck = setTimeout(() => {
        if (live !== here || session.state !== e.state) return;
        log("R10 stuck in state " + e.state); status("The R10 is stuck. It should reconnect by itself, so wait for Ready.", "bad");
      }, 10000);
    }
    else if (e.state === 5) status("The R10 reports a problem. Check that it's level.", "bad");
    else status("The R10 is getting ready…");
  } else if (e.kind === "fault") { live.ready = true; status(FAULTS[e.cause] ?? "The R10 reports a problem. Turn it off and on.", "bad"); }
  else if (e.kind === "shot") hit(e.shot);
}

// ---------- Webcams ----------
// The front camera is the one the swing is read from. The second one films from behind the hands.
// Recorders start every 4 s and overlap, so one of them always holds the seconds before a swing.
const EVERY = 4000, LEAD = 2500, KEEP = 40, unsaved = new Set();
const front = { n: "", key: "camera", stream: null, recorders: [], exposure: load("exposure", null), focus: load("focus", null), sharp: load("sharp", 0), way: load("way", "set"), slips: 0, nudges: 0, focusing: false, off: "Turn on webcam", on: "Turn off webcam", hint: "Fit your whole body and the club in view, from setup to finish." };
const behind = { n: "2", key: "camera2", stream: null, recorders: [], exposure: load("exposure2", null), focus: load("focus2", null), sharp: load("sharp2", 0), way: load("way2", "set"), slips: 0, nudges: 0, focusing: false, off: "Add a second camera", on: "Turn off second camera", hint: "Put this one behind your hands, about hand height, looking toward the target." };
let beat = 0, swingAt = -1e9, clipNo = 0, showing = null;
const clips = new Map(); // file name -> clip, for this visit's latest swings
const TYPE = ["video/mp4;codecs=avc1.640028", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(t => window.MediaRecorder?.isTypeSupported(t));

function record(c) {
  const rec = new MediaRecorder(c.stream, { mimeType: TYPE, videoBitsPerSecond: 6e6 });
  const r = { rec, at: performance.now(), parts: [], busy: false };
  rec.ondataavailable = e => { if (e.data.size) r.parts.push(e.data); };
  rec.onstart = () => { r.at = performance.now(); };
  rec.onerror = e => log("recorder: " + (e.error?.message ?? "error"));
  rec.start(); c.recorders.push(r);
}
function turnOver() {
  const now = performance.now();
  // Hold everything while the R10 is reading a swing, unless it is stuck.
  if (live && (live.session.state === 3 || live.session.state === 4) && now - swingAt < 10000) return;
  for (const c of [front, behind]) {
    const newest = c.recorders.at(-1);
    if (!c.stream || c.recorders.some(r => r.busy) || (newest && now - newest.at < EVERY - 100)) continue;
    record(c);
    while (c.recorders.length > 2) drop(c.recorders.shift());
  }
}
function drop(r) { r.parts = []; r.rec.ondataavailable = null; if (r.rec.state !== "inactive") r.rec.stop(); }

async function take(c, from) {
  if (!c.stream || !c.recorders.length) return null;
  const r = c.recorders.findLast(x => !x.busy && x.at <= from) ?? c.recorders.find(x => !x.busy);
  if (!r) { log("no recording free for this shot"); return null; }
  r.busy = true;
  await new Promise(ok => setTimeout(ok, 300));
  if (r.rec.state !== "inactive") { const done = new Promise(ok => { r.rec.onstop = ok; }); r.rec.stop(); await done; }
  c.recorders = c.recorders.filter(x => x !== r);
  const blob = new Blob(r.parts, { type: TYPE.split(";")[0] });
  if (!blob.size) { log("the webcam recording was empty"); return null; }
  return { blob, at: r.at };
}
async function keepClip(s, began = null) {
  if (!front.stream && !behind.stream) return;
  const heard = performance.now(), name = `swing-${visit}-${String(++clipNo).padStart(3, "0")}`, end = TYPE.includes("mp4") ? ".mp4" : ".webm";
  // The R10 reports a few seconds after the swing. Start the replay a little before it began reading.
  let from = (began ?? (heard - swingAt < 10000 ? swingAt : heard - 3000)) - LEAD;
  const [a, b] = await Promise.all([take(front, from), take(behind, from)]);
  if (!a && !b) return;
  // Both start times point at the same moment, so the two views can be shown together.
  from = Math.max(from, a?.at ?? 0, b?.at ?? 0);
  const put = (x, file) => { clips.set(file, x.blob); unsaved.add(file); log(`clip ${file}, ${(x.blob.size / 1e6).toFixed(1)} MB, swing from ${((from - x.at) / 1000).toFixed(2)} s`); return { file, from: +((from - x.at) / 1000).toFixed(2) }; };
  if (a) { const c = put(a, name + end); s.video = c.file; s.videoFrom = c.from; }
  if (b) { const c = put(b, name + "-behind" + end); s.video2 = c.file; s.videoFrom2 = c.from; }
  // Never let go of a clip that hasn't reached the folder, unless memory would run out.
  for (const file of clips.keys()) if (clips.size > KEEP && (!unsaved.has(file) || clips.size > 100)) { clips.delete(file); unsaved.delete(file); }
  if (!mine.includes(s)) mine.push(s);
  keep(); draw(); openClip(s); reviewSoon(s); saveSoon(0);
}

const fileOf = async file => !file ? null : clips.get(file) ?? (allowed ? await folder.getFileHandle(file).then(h => h.getFile()).catch(() => null) : null);
const clipOf = s => fileOf(s.video);
let opening = null;
async function openClip(s) {
  opening = s;
  const [a, b] = await Promise.all([clipOf(s), fileOf(s.video2)]);
  if (opening !== s) return;
  if (a) return play(s, a, s.videoFrom, b, s.videoFrom2);
  if (b) return play(s, b, s.videoFrom2);
  $("replaytext").textContent = allowed ? "That video isn't in the folder." : "Allow saving to the folder to open earlier videos.";
}
async function play(s, blob, from, blob2 = null, from2 = 0) {
  const v = $("replay"), w = $("replay2");
  if (showing) { URL.revokeObjectURL(showing.url); if (showing.url2) URL.revokeObjectURL(showing.url2); }
  const mine = showing = { url: URL.createObjectURL(blob), from: from ?? 0, to: 0, url2: blob2 && URL.createObjectURL(blob2), shift: from2 - (from ?? 0) };
  $("controls").hidden = false; $("second").hidden = !blob2;
  if (blob2) w.src = mine.url2; else w.removeAttribute("src");
  $("replaytext").textContent = `${s.club}, ${s.at.slice(11, 16)}` + (s.clubSpeed ? `, club ${mph(s.clubSpeed)} mph` : "");
  v.src = mine.url;
  await new Promise(ok => { v.onloadedmetadata = ok; v.onerror = ok; });
  if (mine !== showing) return;
  if (v.error) { $("replaytext").textContent = "This video can't be played."; return log("replay: " + v.error.message); }
  // A WebM recording doesn't know its own length until it is read to the end.
  if (!Number.isFinite(v.duration)) { v.currentTime = 1e9; await new Promise(ok => { v.ondurationchange = () => { if (Number.isFinite(v.duration)) ok(); }; setTimeout(ok, 2000); }); }
  if (mine !== showing) return;
  mine.to = Number.isFinite(v.duration) ? v.duration : mine.from + 6;
  mine.from = Math.min(mine.from, Math.max(0, mine.to - 1));
  v.playbackRate = +$("speed").value; v.currentTime = mine.from;
  v.play().catch(() => {});
}
function follow() {
  const v = $("replay");
  if (showing?.to) {
    if (!v.paused && (v.ended || v.currentTime >= showing.to - 0.03)) { v.currentTime = showing.from; v.play().catch(() => {}); }
    if (document.activeElement !== $("seek") || !v.paused) $("seek").value = (v.currentTime - showing.from) / (showing.to - showing.from);
    $("play").textContent = v.paused ? "Play" : "Pause";
    // The second view follows the first.
    const w = $("replay2");
    if (showing.url2 && w.readyState > 0 && !w.seeking) {
      const t = Math.max(0, v.currentTime + showing.shift);
      if (w.playbackRate !== v.playbackRate) w.playbackRate = v.playbackRate;
      if (Math.abs(w.currentTime - t) > (v.paused ? 0.01 : 0.08)) w.currentTime = t;
      if (v.paused !== w.paused) { if (v.paused) w.pause(); else if (!w.ended) w.play().catch(() => {}); }
    }
  }
  requestAnimationFrame(follow);
}
const nudge = by => { const v = $("replay"); v.pause(); if (showing) v.currentTime = Math.min(showing.to, Math.max(showing.from, v.currentTime + by)); };
$("play").onclick = () => { const v = $("replay"); if (v.paused) v.play().catch(() => {}); else v.pause(); };
$("back").onclick = () => nudge(-1 / 30); $("next").onclick = () => nudge(1 / 30);
$("seek").oninput = e => { const v = $("replay"); v.pause(); if (showing) v.currentTime = showing.from + e.target.value * (showing.to - showing.from); };
$("speed").onchange = e => { $("replay").playbackRate = +e.target.value; store("speed", e.target.value); };
$("speed").value = load("speed", "0.25");
requestAnimationFrame(follow);

function cameraOff(c, text) {
  clearInterval(c.pulse); c.recorders.forEach(drop); c.recorders = [];
  c.stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); c.stream = null;
  if (!front.stream && !behind.stream) clearInterval(beat);
  $(c.key).textContent = c.off; $("view" + c.n).srcObject = null; $("view" + c.n).hidden = c === behind; $("expo" + c.n).hidden = $("foc" + c.n).hidden = true;
  if (text) { $("livetext" + c.n).textContent = text; if (!text.endsWith("off.")) status(text, "bad"); }
  draw();
}
async function cameraOn(c, id = load(c.key, "")) {
  cameraOff(c); c.slips = c.nudges = 0; c.falls = [];
  if (!TYPE || !navigator.mediaDevices) return cameraOff(c, "This browser can't record a webcam. Open the page in Edge.");
  const want = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } }, get = x => navigator.mediaDevices.getUserMedia({ video: x ? { ...want, deviceId: { exact: x } } : want });
  const other = c === front ? behind : front, taken = other.stream?.getVideoTracks()[0].getSettings().deviceId;
  try {
    const plugged = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
    if (c === behind) {
      // Never film the same camera twice.
      const free = (await plugged()).filter(d => d.deviceId && d.deviceId !== taken && d.deviceId !== load("camera", ""));
      if (!free.length) return cameraOff(c, "No second camera found. Plug it in, then try again.");
      if (!free.some(d => d.deviceId === id)) id = free[0].deviceId;
    } else if (id && id === taken) cameraOff(other, "Second camera off.");
    let got;
    try { got = await get(id); } catch (e) { if (c === behind || !id || e.name === "NotAllowedError") throw e; got = await get(""); }
    c.stream = got;
    const track = got.getVideoTracks()[0], set = track.getSettings();
    track.onended = () => cameraOff(c, `The ${c === front ? "webcam" : "second camera"} stopped. Check its cable, then turn it on again.`);
    store(c.key, set.deviceId ?? "");
    $("view" + c.n).hidden = false; $("view" + c.n).srcObject = got; $(c.key).textContent = c.on; $("livetext" + c.n).textContent = c.hint;
    log(`${c.key} ${track.label}, ${set.width}x${set.height} at ${Math.round(set.frameRate ?? 0)}, ${TYPE}`);
    const list = await plugged(), pick = $("cameras" + c.n);
    pick.replaceChildren(...list.map(d => new Option(d.label || "Webcam", d.deviceId, false, d.deviceId === set.deviceId))); pick.hidden = list.length < 2;
    const can = track.getCapabilities?.() ?? {};
    log(`${c.key} picture controls ${JSON.stringify({ focusMode: can.focusMode, focusDistance: can.focusDistance, exposureTime: can.exposureTime, now: { focusMode: set.focusMode, focusDistance: set.focusDistance, exposureMode: set.exposureMode, exposureTime: set.exposureTime }, chosen: { focus: c.focus, exposure: c.exposure } })}`);
    $("expo" + c.n).hidden = !can.exposureTime;
    $("foc" + c.n).hidden = !canFocus(can);
    if (canFocus(can)) {
      const { min, max, step } = can.focusDistance;
      Object.assign($("lens" + c.n), { min, max, step: step || "any" });
      showFocus(c);
    }
    if (c.exposure !== null || canFocus(can)) picture(c);
    hold(c);
    if (canFocus(can) && c.focus !== null && c.way !== "set") nap(600).then(() => c.stream === got && !c.focusing && c.focus !== null && lensTo(c, c.focus)).catch(e => log("focus: " + e.message));
    clearInterval(beat); beat = setInterval(turnOver, 250); record(c); draw();
    if (c === front) Swing.ready().catch(e => log("body tracking: " + e.message));
  } catch (e) {
    log(c.key + ": " + e.name + " " + e.message);
    cameraOff(c, e.name === "NotAllowedError" ? "Edge blocked the webcam. Click the camera icon in the address bar, allow it, then try again."
      : e.name === "NotFoundError" ? "No webcam found. Plug it in, then try again."
      : e.name === "NotReadableError" ? "That camera couldn't start. Close other apps that use it, or plug it into a different USB port." : "Couldn't start the webcam: " + e.message);
  }
}
const canFocus = can => !!can.focusDistance && can.focusDistance.max > can.focusDistance.min && !!can.focusMode?.includes("manual");
function showFocus(c) {
  $("auto" + c.n).checked = c.focus === null; $("lens" + c.n).disabled = c.focus === null;
  const at = c.focus ?? c.stream?.getVideoTracks()[0].getSettings().focusDistance;
  if (at !== undefined) $("lens" + c.n).value = at;
}
// How sharp the middle of the picture is, where the player and the back wall are. Things close to the camera sit at the edges.
const lookAt = Object.assign(document.createElement("canvas"), { width: 380, height: 210 }).getContext("2d", { willReadFrequently: true });
function sharpness(video) {
  const w = video.videoWidth, h = video.videoHeight, W = 380, H = 210;
  if (!w) return 0;
  lookAt.drawImage(video, w * .2, h * .055, w * .594, h * .583, 0, 0, W, H);
  const d = lookAt.getImageData(0, 0, W, H).data, g = i => d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11;
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, v = 4 * g(i) - g(i - 1) - g(i + 1) - g(i - W) - g(i + W); sum += v; sq += v * v; n++; }
  return sq / n - (sum / n) ** 2;
}
const nap = ms => new Promise(r => setTimeout(r, ms));
// Focus goes on its own, because sending exposure along with it can start the camera's autofocus again.
// way: "set" sends manual focus and the position together, "apart" sends manual first, "bare" sends only the position, "resend" repeats it.
async function lensTo(c, at, way = c.way) {
  const track = c.stream?.getVideoTracks()[0]; if (!track) throw new Error("the webcam is off");
  const { min, max, step = 1 } = track.getCapabilities().focusDistance, focusDistance = Math.min(max, Math.max(min, min + Math.round((at - min) / step) * step));
  const send = x => track.applyConstraints({ advanced: [x] });
  if (way === "apart") { await send({ focusMode: "manual" }); await nap(200); }
  await send(way === "apart" || way === "bare" ? { focusDistance } : { focusMode: "manual", focusDistance });
}
// Some webcams let go of a focus position after about half a second. Repeating it keeps the lens there, one small step apart so the camera doesn't skip a repeat.
function hold(c) {
  clearInterval(c.pulse); let busy = false, odd = false;
  if (c.way !== "resend") return;
  c.pulse = setInterval(async () => {
    if (busy || c.focus === null || !c.stream || (c.focusing && !c.trying)) return;
    busy = true; odd = !odd;
    try { const { min, max, step = 1 } = c.stream.getVideoTracks()[0].getCapabilities().focusDistance; await lensTo(c, c.focus + (odd ? (c.focus + step > max ? -step : step) : 0)); } catch (e) { log("focus repeat: " + e.message); clearInterval(c.pulse); }
    busy = false;
  }, 200);
}
// Steps the lens through its range, keeps the sharpest spot, then checks that the camera stays there.
async function sharpen(c) {
  if (c.focusing || !c.stream) return;
  const button = $("sharpen" + c.n), say = t => { $("livetext" + c.n).textContent = t; }, view = $("view" + c.n), stream = c.stream;
  clearInterval(c.pulse); c.focusing = true; button.disabled = true; say("Finding the sharpest focus. Keep the picture still for about 20 seconds.");
  try {
    const { min, max, step = 1 } = stream.getVideoTracks()[0].getCapabilities().focusDistance, seen = [], before = sharpness(view);
    const sample = async ms => { const got = []; for (const end = performance.now() + ms; performance.now() < end; await nap(70)) got.push(sharpness(view)); return got; };
    const visit = async at => { if (c.stream !== stream) throw new Error("the webcam was turned off"); await lensTo(c, at, "set"); await nap(250); const got = await sample(300); seen.push({ at: Math.round(at * 100) / 100, best: Math.round(Math.max(...got)), last: Math.round(got.at(-1)) }); };
    const top = () => seen.reduce((a, b) => b.best > a.best ? b : a), gap = Math.max(step, (max - min) / 16);
    for (let k = 0; k <= 16 && min + k * gap <= max + step / 2; k++) await visit(min + k * gap);
    const middle = top().at, fine = gap / 4;
    if (fine >= step) for (let k = -3; k <= 3; k++) { const at = middle + k * fine; if (k && at >= min && at <= max) await visit(at); }
    const best = top(), worst = Math.min(...seen.map(x => x.best));
    log(`${c.key} focus search from ${Math.round(before)}: ${JSON.stringify(seen.map(x => [x.at, x.best, x.last]))}`);
    if (best.best < worst * 1.5) { say("Moving the focus made no real difference. Wipe the lens, unplug the camera for 10 seconds, then try again."); picture(c); return; }
    say("Found it. Checking that the camera holds it.");
    c.focus = best.at; c.sharp = best.best; c.slips = c.nudges = 0; c.falls = []; c.trying = true;
    let held = false;
    for (const way of ["set", "apart", "bare", "resend"]) {
      await lensTo(c, min + (max - min) / 6, "set"); await nap(300);
      c.way = way; await lensTo(c, best.at); hold(c); await nap(400);
      const frames = () => view.getVideoPlaybackQuality().totalVideoFrames, from = frames(), at = performance.now(), got = await sample(2200), tail = got.slice(-10);
      held = Math.min(...tail) >= best.best * .6;
      log(`${c.key} hold ${way} at ${best.at}: ${held ? "held" : "slipped"}, ${JSON.stringify(got.filter((_, i) => i % 4 === 0).map(Math.round))}, ${Math.round((frames() - from) * 1000 / (performance.now() - at))} frames a second`);
      if (held) break;
    }
    if (!held) { c.way = "set"; c.sharp = 0; c.focus = null; hold(c); picture(c); }
    store("focus" + c.n, c.focus); store("sharp" + c.n, c.sharp); store("way" + c.n, c.way); showFocus(c);
    say(held ? "Focus found, and it's holding." : "The camera won't hold its focus. Unplug it from the computer for 10 seconds, plug it back in, then press Sharpen again.");
  } catch (e) { log("focus search: " + e.message); if (c.stream) say("Couldn't set the focus: " + e.message); }
  finally { c.focusing = c.trying = false; button.disabled = false; hold(c); }
}
// Some cameras drift back to their own focus. While focus is held, put it back when the picture goes soft, but never during a swing.
setInterval(async () => {
  for (const c of [front, behind]) {
    if (!c.stream || c.focus === null || !c.sharp || c.focusing || c.nudges >= 4) continue;
    if (live && (live.session.state === 3 || live.session.state === 4)) continue;
    const now = sharpness($("view" + c.n));
    if (now >= c.sharp * .5) { c.slips = 0; if (c.nudges) { log(`${c.key} focus back, sharpness ${Math.round(now)}`); c.nudges = 0; } continue; }
    if (!now || ++c.slips < 2) continue;
    c.slips = 0; c.nudges++;
    // A camera that keeps pulling away would make the picture pulse, so stop after 6 slips in a minute.
    c.falls = [...(c.falls ?? []).filter(t => performance.now() - t < 60000), performance.now()];
    if (c.falls.length > 6) { c.nudges = 4; c.falls = []; log(c.key + " focus keeps slipping, stopped putting it back"); $("livetext" + c.n).textContent = "This webcam won't hold its focus. Clear anything close to it out of view, tick Auto, and turn it off and on."; continue; }
    c.focusing = true;
    log(`${c.key} focus slipped, sharpness ${Math.round(now)} of ${Math.round(c.sharp)}, putting it back, try ${c.nudges}`);
    try {
      const { min, max } = c.stream.getVideoTracks()[0].getCapabilities().focusDistance, away = (max - min) / 16;
      await lensTo(c, c.focus + away > max ? c.focus - away : c.focus + away); await nap(150); await lensTo(c, c.focus);
    } catch (e) { log("focus: " + e.message); }
    c.focusing = false;
    if (c.nudges === 4) { log(c.key + " focus will not hold"); $("livetext" + c.n).textContent = "The picture is softer than when you set the focus. Press Sharpen to set it again."; }
  }
}, 1000);
// Exposure and focus together, for when the camera starts or the exposure changes.
function picture(c) {
  const track = c.stream?.getVideoTracks()[0], can = track?.getCapabilities?.() ?? {}, want = {}, within = (r, x) => Math.min(r.max, Math.max(r.min, x));
  if (c.exposure !== null) $("exposure" + c.n).value = c.exposure;
  if (can.exposureTime && c.exposure !== null) Object.assign(want, { exposureMode: "manual", exposureTime: within(can.exposureTime, 10000 * 2 ** c.exposure) });
  if (canFocus(can)) {
    if (c.focus !== null) Object.assign(want, { focusMode: "manual", focusDistance: within(can.focusDistance, c.focus) });
    else if (can.focusMode.includes("continuous")) want.focusMode = "continuous";
  }
  if (Object.keys(want).length) track.applyConstraints({ advanced: [want] }).catch(e => log("picture: " + e.message));
}
for (const c of [front, behind]) {
  $("exposure" + c.n).oninput = e => { c.exposure = +e.target.value; store("exposure" + c.n, c.exposure); picture(c); };
  $("lens" + c.n).oninput = e => { c.focus = +e.target.value; c.sharp = 0; store("focus" + c.n, c.focus); store("sharp" + c.n, 0); lensTo(c, c.focus).catch(e => log("focus: " + e.message)); };
  $("sharpen" + c.n).onclick = () => sharpen(c);
  $("lens" + c.n).onchange = () => log(`${c.key} focus held at ${c.focus}`);
  // Turning auto off holds the focus where the camera has it now.
  $("auto" + c.n).onchange = e => {
    c.focus = e.target.checked ? null : c.stream?.getVideoTracks()[0].getSettings().focusDistance ?? +$("lens" + c.n).value;
    c.sharp = 0; store("sharp" + c.n, 0); store("focus" + c.n, c.focus); showFocus(c); picture(c); log(`${c.key} focus ${c.focus === null ? "auto" : "held at " + c.focus}`);
  };
  $("cameras" + c.n).onchange = e => cameraOn(c, e.target.value);
}
$("camera").onclick = async () => {
  if (front.stream) return cameraOff(front, "Webcam off.");
  await cameraOn(front);
  // Bring the second camera back if it was in use last time.
  if (front.stream && load("second", false) && !behind.stream) await cameraOn(behind);
};
$("camera2").onclick = async () => {
  if (behind.stream) { store("second", false); return cameraOff(behind, "Second camera off."); }
  await cameraOn(behind); store("second", !!behind.stream);
};

// ---------- Saving to a folder ----------
// The folder is the main copy. Each time the page opens it writes new files, so nothing saved earlier is overwritten.
let folder = null, allowed = false, timer = 0, due = Infinity, writing = Promise.resolve(), swingsChanged = false;
const db = (mode, act) => new Promise((yes, no) => {
  const q = indexedDB.open("iron-coach", 1);
  q.onupgradeneeded = () => q.result.createObjectStore("s");
  q.onerror = () => no(q.error);
  q.onsuccess = () => { const g = act(q.result.transaction("s", mode).objectStore("s")); g.onsuccess = () => yes(g.result); g.onerror = () => no(g.error); };
});
async function put(name, data) {
  const w = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await w.write(data); await w.close();
}
function saveSoon(ms) {
  if (!allowed) return;
  const at = Date.now() + ms;
  if (at >= due) return;
  clearTimeout(timer); due = at;
  timer = setTimeout(() => { due = Infinity; writing = writing.then(saveNow); }, ms);
}
async function saveNow() {
  let trouble = null;
  const attempt = async f => { try { await f(); return true; } catch (e) { trouble = e; return false; } };
  if (mine.length) await attempt(() => put(`iron-shots-${visit}.csv`, csvText(mine)));
  for (const name of [...unsaved]) if (clips.has(name) && await attempt(() => put(name, clips.get(name)))) unsaved.delete(name);
  if (swingsChanged) { swingsChanged = false; if (!await attempt(() => put("iron-swings.json", JSON.stringify(reviews)))) swingsChanged = true; }
  await attempt(() => put(`iron-coach-log-${visit}.txt`, lines.join("\r\n")));
  if (!trouble) return showSaving();
  lines.push(stamp() + " saving failed: " + trouble.name + " " + trouble.message);
  if (trouble.name === "NotAllowedError" || trouble.name === "NotFoundError") allowed = false; else saveSoon(8000);
  showSaving("Couldn't save to the folder. Your shots are still here" + (allowed ? ", and it will try again." : "."));
}
function showSaving(problem) {
  $("saving").textContent = problem ?? (allowed ? `Saving to the ${folder.name} folder.` : folder ? `Not saving to the ${folder.name} folder yet.` : "Choose your Iron Coach folder so your history is kept.");
  $("saving").className = allowed && !problem ? "" : "bad";
  $("folder").textContent = allowed ? "Change folder" : folder ? "Allow saving" : "Choose folder";
  setup();
}
const COLUMNS = ["at", "club", "practice", "doubtful", "ballSpeed", "clubSpeed", "launch", "direction", "face", "path", "attack", "spin", "spinAxis", "spinMeasured", "backMs", "downMs", "feet", "id", "video", "videoFrom", "session", "phase", "focus", "drill", "mark", "excluded", "video2", "videoFrom2"];
const HEADS = "time,club,no_ball_read,no_club_read,ball_speed_mps,club_speed_mps,launch_deg,direction_deg,face_deg,path_deg,attack_deg,spin_rpm,spin_axis_deg,spin_measured,backswing_ms,downswing_ms,r10_to_ball_ft,r10_shot_id,video_file,swing_starts_at_s,visit,part,swing_change,drill,strike_mark,left_out,video_behind_file,behind_starts_at_s";
const WORDS = new Set(["at", "club", "video", "session", "phase", "focus", "drill", "mark", "video2"]);
const csvText = list => [HEADS, ...list.map(s => COLUMNS.map(c => s[c] ?? "").join(","))].join("\r\n") + "\r\n";
function csvShots(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/), names = HEADS.split(","), keys = head.split(",").map(h => COLUMNS[names.indexOf(h)]);
  if (!keys.includes("at") || !keys.includes("ballSpeed")) return [];
  return rows.map(r => r.split(",")).filter(r => r.length === keys.length && /^\d{4}-\d\d-\d\dT/.test(r[0])).map(r => Object.fromEntries(r.map((v, i) => [keys[i], v]).filter(([k]) => k).map(([k, v]) =>
    [k, v === "true" ? true : v === "false" ? false : v === "" ? (WORDS.has(k) ? undefined : null) : WORDS.has(k) ? v : Number(v)])));
}
const keyOf = s => s.at + "#" + s.id;
// Puts together everything the folder and this browser know. The browser's copy of a shot wins, because it may hold a change not saved yet.
async function openHistory() {
  const files = [], all = new Map(); let swings = {};
  for await (const h of folder.values()) if (h.kind === "file" && /^iron-shots-.*\.csv$/.test(h.name)) files.push(h);
  files.sort((a, b) => (/earlier/.test(b.name) - /earlier/.test(a.name)) || (a.name < b.name ? -1 : 1));
  for (const h of files) try { for (const s of csvShots(await (await h.getFile()).text())) all.set(keyOf(s), s); } catch (e) { log(`couldn't read ${h.name}: ${e.message}`); }
  try { swings = JSON.parse(await (await (await folder.getFileHandle("iron-swings.json")).getFile()).text()); } catch (e) { if (e.name !== "NotFoundError") log("swing file: " + e.message); }
  const found = all.size;
  for (const s of shots) { if (!all.has(keyOf(s)) && !mine.includes(s)) mine.push(s); all.set(keyOf(s), s); }
  shots = [...all.values()].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0); reviews = { ...swings, ...reviews }; swingsChanged = true;
  log(`history: ${found} shots in ${files.length} files, ${shots.length} in all`);
  keep(); draw();
}
async function useFolder() { showSaving(); await openHistory().catch(e => { log("history: " + e.message); status("Couldn't read your saved history from the folder.", "bad"); }); saveSoon(0); }
$("folder").onclick = async () => {
  try {
    if (!window.showDirectoryPicker) return showSaving("This browser can't save to a folder. Open the page in Edge or Chrome.");
    const fresh = !folder || allowed;
    const picked = fresh ? await showDirectoryPicker({ id: "iron-coach", mode: "readwrite", startIn: "documents" }) : folder;
    if (await picked.requestPermission({ mode: "readwrite" }) !== "granted") return showSaving();
    folder = picked; allowed = true;
    if (fresh) await db("readwrite", s => s.put(folder, "folder")).catch(e => log("folder not remembered: " + e.message));
    await useFolder();
  } catch (e) { if (e.name !== "AbortError") { log("folder: " + e.message); allowed = false; showSaving("Couldn't use that folder. Choose your Iron Coach folder inside Documents."); } }
};
(async () => {
  try {
    folder = await db("readonly", s => s.get("folder")) ?? null;
    allowed = !!folder && await folder.queryPermission({ mode: "readwrite" }) === "granted";
  } catch (e) { folder = null; log("no remembered folder: " + e.message); }
  navigator.storage?.persist?.().catch(() => {});
  if (allowed) await useFolder(); else { showSaving(); draw(); }
})();

const SERVICE = "6a4e2800-667b-11e3-949a-0800200c9a66", CONTROL = SERVICE.replace("2800", "2810"), DATA = SERVICE.replace("2800", "2820");
const within = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what)), ms); })]).finally(() => clearTimeout(t)); };

// Runs one connection until it ends, and returns why it ended.
async function connection() {
  status("Connecting to the R10…");
  let end; const ended = new Promise(r => end = r), gone = () => end("the R10 disconnected");
  device.addEventListener("gattserverdisconnected", gone);
  let control, heard, timer; const early = [];
  try {
    if (remembered && device.watchAdvertisements) {
      // After a restart Windows may need to hear the R10 before it can connect to it.
      const stop = new AbortController();
      const near = new Promise(ok => device.addEventListener("advertisementreceived", ok, { once: true, signal: stop.signal }));
      await device.watchAdvertisements({ signal: stop.signal }).then(() => within(near, 6000, "not heard yet")).then(() => log("heard the R10"), e => log("listening: " + e.message));
      stop.abort();
    }
    const gatt = await within(device.gatt.connect(), 20000, "the R10 didn't answer");
    log("Bluetooth link open");
    const service = await within(gatt.getPrimaryService(SERVICE), 10000, "the R10's shot service wasn't found");
    control = await service.getCharacteristic(CONTROL);
    const data = await service.getCharacteristic(DATA);
    let queue = Promise.resolve();
    const send = (to, bytes) => {
      const b = Uint8Array.from(bytes);
      queue = queue.then(() => to === "control" ? control.writeValueWithResponse(b) : data.writeValueWithoutResponse(b))
        .catch(e => end("couldn't send to the R10: " + e.message));
    };
    remembered = false;
    live = { bye: () => { send("control", [0, 5, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]); return queue; }, session: new Session(send, onEvent, log), end, ready: false, awake: false, asked: false };
    const session = live.session;
    heard = e => { try { const v = e.target.value; session.receive(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); } catch (x) { log("error: " + x.message); } };
    control.addEventListener("characteristicvaluechanged", heard);
    await within(control.startNotifications(), 10000, "the R10 didn't start sending");
    session.start();
    timer = setTimeout(() => { if (!live?.ready) end("the R10 didn't get ready in time"); }, 20000);
    return await ended;
  } finally {
    clearTimeout(timer); live = null;
    device.removeEventListener("gattserverdisconnected", gone);
    if (heard) control.removeEventListener("characteristicvaluechanged", heard);
    try { device.gatt.disconnect(); } catch {}
  }
}
// Leave the R10 tidy, so the next visit can connect without restarting it.
addEventListener("pagehide", () => { live?.bye(); });
let running = false, onReady = () => {};
async function stayConnected() {
  let tries = 0;
  while (wanted) {
    onReady = () => { tries = 0; };
    let why;
    try { why = await connection(); } catch (e) { why = e.message; }
    log("connection ended: " + why);
    if (!wanted) break;
    tries++;
    if (why === REFUSED && tries > 1) {
      status("The R10 is holding on to an old connection. Turn it off, wait 5 seconds, and turn it back on.", "bad");
      await new Promise(r => setTimeout(r, 12000)); continue;
    }
    if (/get ready in time/.test(why) && tries > 1) { status("Turn the R10 off, wait 5 seconds, and turn it back on.", "bad"); await new Promise(r => setTimeout(r, 8000)); continue; }
    status(tries < 4 ? `Reconnecting: ${why}.` : `Still trying: ${why}. Check that the R10 is on, or turn it off and on.`, "bad");
    await new Promise(r => setTimeout(r, Math.min(1000 * 2 ** (tries - 1), 8000)));
  }
  $("connect").textContent = "Connect the R10"; $("all").hidden = false; status("Not connected."); draw();
}
// Once the R10 is known, Connect goes straight to it. A new visit remembers it only if the browser allows that.
$("connect").onclick = () => choose(false);
navigator.bluetooth?.getDevices?.().then(d => { if (!device && d.length) { device = d.at(-1); remembered = true; $("all").textContent = "Choose a different device"; status("Your R10 is remembered. Click Connect the R10."); } log("remembered devices: " + d.length); }).catch(() => {});
$("all").onclick = () => choose(true);
async function choose(all) {
  if (wanted) { wanted = false; const l = live; l && within(l.bye(), 1000, "").catch(() => {}).then(() => l.end("disconnected by you")); $("connect").textContent = "Connect the R10"; return; }
  if (running) return;
  if (!navigator.bluetooth) return status("This browser can't use Bluetooth. Open the page in Edge or Chrome.", "bad");
  running = true;
  try {
    if (!await navigator.bluetooth.getAvailability()) { status("Bluetooth is off or missing on this PC. Turn it on in Windows Settings.", "bad"); return; }
    if (all || !device) {
      status(all ? "Choose Approach R10, or the code you noted for it, then click Pair."
        : "Choose the device in the list, then click Pair. The R10 may show without its name.");
      // The R10 often advertises without its name, so any Garmin device or its service counts too.
      const any = [{ namePrefix: "Approach" }, { manufacturerData: [{ companyIdentifier: 0x0087 }] }, { services: [SERVICE] }];
      device = await navigator.bluetooth.requestDevice(all ? { acceptAllDevices: true, optionalServices: [SERVICE] } : { filters: any, optionalServices: [SERVICE] });
      log("chosen with the " + (all ? "full list" : "R10 search"));
    }
    wanted = true; $("all").hidden = true; $("connect").textContent = "Disconnect"; log("chose " + device.name);
    stayAwake(); draw();
    await stayConnected();
  } catch (e) {
    log("connect: " + e.name + " " + e.message); $("all").hidden = false;
    status(e.name === "NotFoundError" ? "No R10 chosen. If it wasn't listed, click Show all devices." : "Couldn't connect: " + e.message, "bad");
  } finally { running = false; }
}

function save(name, text, type) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
$("csv").onclick = () => save(`iron-shots-${fileStamp()}.csv`, csvText(shots), "text/csv");
$("savelog").onclick = () => save(`iron-coach-log-${fileStamp()}.txt`, lines.join("\r\n"), "text/plain");
$("club").append(...["4 iron", "5 iron", "6 iron", "7 iron", "8 iron", "9 iron", "Pitching wedge"].map(c => new Option(c, c)));
$("club").value = club; $("feet").value = feet;
$("club").onchange = e => { club = e.target.value; store("club", club); e.target.blur(); draw(); };
$("feet").onchange = e => {
  const v = parseFloat(e.target.value);
  if (v >= 5 && v <= 10) { feet = v; store("feet", feet); if (live?.awake) live.session.request(environment(feet)); }
  e.target.value = feet;
};
log(`Iron Coach ${VERSION}, ${navigator.userAgent}`);
status(navigator.bluetooth ? "Not connected." : "This browser can't use Bluetooth. Open the page in Edge or Chrome.", navigator.bluetooth ? "" : "bad");
draw();
