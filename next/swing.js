"use strict";
// Reads a swing from a face-on video, on this PC. Body tracking is MediaPipe Pose (Apache 2.0, in the pose folder).
// Left-handed player filmed from the front: the target is on the left of the picture, and the front foot and arm are the right ones.
const Swing = (() => {
  let pose = null, landmarks = null;
  async function ready() {
    if (pose) return pose;
    if (!window.Pose) await new Promise((ok, no) => {
      const s = document.createElement("script"); s.src = "pose/pose.js"; s.onload = ok;
      s.onerror = () => no(new Error("the body tracking files didn't load")); document.head.append(s);
    });
    const p = new Pose({ locateFile: f => "pose/" + f });
    p.setOptions({ modelComplexity: 1, smoothLandmarks: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    p.onResults(r => { landmarks = r.poseLandmarks ?? null; });
    await p.initialize();
    return pose = p;
  }
  const wait = (v, event, ms) => new Promise((ok, no) => {
    const t = setTimeout(() => { v.removeEventListener(event, done); no(new Error("the video didn't answer")); }, ms);
    const done = () => { clearTimeout(t); ok(); };
    v.addEventListener(event, done, { once: true });
  });
  async function open(blob) {
    const v = document.createElement("video"); v.muted = true; v.preload = "auto"; v.src = URL.createObjectURL(blob);
    try {
      await Promise.race([wait(v, "loadeddata", 10000), new Promise((_, no) => { v.onerror = () => no(new Error("this video can't be read")); })]);
      if (!Number.isFinite(v.duration)) { v.currentTime = 1e9; await wait(v, "durationchange", 5000).catch(() => {}); }
    } catch (e) { shut(v); throw e; }
    return v;
  }
  const shut = v => { URL.revokeObjectURL(v.src); v.removeAttribute("src"); v.load(); };
  async function goto(v, t) {
    if (Math.abs(v.currentTime - t) < 0.004) return;
    const there = wait(v, "seeked", 8000); v.currentTime = t; await there;
  }
  async function look(v, t) {
    await goto(v, t); landmarks = null; await pose.send({ image: v });
    return landmarks && { t, p: landmarks.map(l => [l.x * v.videoWidth, l.y * v.videoHeight, l.visibility]) };
  }

  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 : null; };
  const mid = (f, a, b, c) => (f.p[a][c] + f.p[b][c]) / 2;
  // One-handed drills follow the throwing hand only, because the other one rests on the chest.
  let oneHand = false;
  const handsY = f => oneHand ? f.p[15][1] : mid(f, 15, 16, 1);
  // A swing is hands high, then low, then high again, all within about a second. Practice swings look the same, so take the last one.
  function findHit(frames, least = 0.3) {
    const scored = frames.map(f => {
      const before = frames.filter(g => g.t < f.t && g.t > f.t - 0.5), after = frames.filter(g => g.t > f.t && g.t < f.t + 0.6);
      if (!before.length || !after.length) return 0;
      const size = Math.abs(mid(f, 27, 28, 1) - mid(f, 11, 12, 1)) || 1, y = handsY(f);
      return Math.min(y - Math.min(...before.map(handsY)), y - Math.min(...after.map(handsY))) / size;
    });
    const best = Math.max(...scored);
    if (!(best > least)) return null;
    let i = scored.findLastIndex(s => s > 0.75 * best);
    while (i > 0 && scored[i - 1] > scored[i]) i--;
    return frames[i].t;
  }
  const angle = (a, b, c) => {
    const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]];
    return Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1)))) * 180 / Math.PI;
  };

  // Times are seconds into the video. Distances are a percentage of the stance width, so camera distance doesn't matter.
  async function review(blob, from = 0, one = false) {
    await ready(); oneHand = one;
    const v = await open(blob);
    try {
      pose.reset();
      const end = Math.min(v.duration - 0.03, from + 9); let wide, near = null;
      // The ball is usually hit about 3.4 seconds into the replay. Look there first, then through the whole clip.
      for (const [a, b] of [[from + 1.6, from + 4.7], [from, end]]) {
        wide = [];
        for (let t = Math.max(0, a); t < Math.min(b, end); t += 0.1) { const f = await look(v, t); if (f) wide.push(f); }
        near = findHit(wide);
        if (near !== null && near - 1.6 > a - 0.05) break;
      }
      if (near === null) throw new Error("no full swing was found in the video");
      const close = [];
      for (let t = Math.max(0, near - 0.6); t < Math.min(end, near + 0.25); t += 1 / 30) { const f = await look(v, t); if (f) close.push(f); }
      const around = close.filter(f => Math.abs(f.t - near) < 0.2);
      if (around.length < 4) throw new Error("the swing was hard to see");
      const hit = around.reduce((a, b) => handsY(b) > handsY(a) ? b : a).t;
      const top = close.filter(f => f.t < hit - 0.1).reduce((a, b) => handsY(b) < handsY(a) ? b : a).t;
      const still = wide.filter(f => f.t > hit - 1.6 && f.t < hit - 1.1), finish = [];
      for (let t = hit + 0.6; t < Math.min(end, hit + 0.85); t += 0.06) { const f = await look(v, t); if (f) finish.push(f); }
      if (still.length < 2 || finish.length < 2) throw new Error("the setup or the finish was cut off");
      const m = (fs, j, c) => median(fs.map(f => f.p[j][c])), mm = (fs, a, b, c) => (m(fs, a, c) + m(fs, b, c)) / 2;
      const tops = close.filter(f => Math.abs(f.t - top) < 0.085), hits = close.filter(f => Math.abs(f.t - hit) < 0.04);
      // The stance is measured at impact, because some drills start with the feet together.
      const stance = Math.abs(m(hits, 27, 0) - m(hits, 28, 0)), front = Math.min(m(hits, 27, 0), m(hits, 28, 0));
      if (stance < 40) throw new Error("the feet weren't in view");
      // The throw: how high the left hand gets after the ball before the left elbow folds. 0° is straight down and 90° is shoulder high.
      // Each reading is the middle of three frames, so one bad frame can't decide it.
      const after = close.filter(f => f.t >= hit - 0.02);
      for (let t = (after.at(-1)?.t ?? hit) + 1 / 30; t < Math.min(end, hit + 0.5); t += 1 / 30) { const f = await look(v, t); if (f) after.push(f); }
      const smooth = g => after.map((_, i) => median(after.slice(Math.max(0, i - 1), i + 2).map(g)));
      const bend = smooth(f => angle(f.p[11], f.p[13], f.p[15])), lift = smooth(f => Math.atan2(f.p[11][0] - f.p[15][0], f.p[15][1] - f.p[11][1]) * 180 / Math.PI);
      let far = -1, fold = -1;
      for (let i = 0; i < after.length; i++) { if (lift[i] < 30) continue; if (bend[i] < 145) { fold = i; break; } if (far < 0 || lift[i] > lift[far]) far = i; }
      if (far < 0 && fold < 0) throw new Error("the throw past the ball couldn't be seen");
      const armAt = i => i < 0 ? null : { t: +after[i].t.toFixed(2), arm: [11, 13, 15].map(j => after[i].p[j].slice(0, 2).map(Math.round)) };
      const settle = []; for (let t = hit + 0.8; t < Math.min(end, hit + 1.45); t += 0.1) { const f = await look(v, t); if (f) settle.push(f); }
      const middle = settle.map(f => (f.p[11][0] + f.p[12][0] + f.p[23][0] + f.p[24][0]) / 4), mean = middle.reduce((a, b) => a + b, 0) / middle.length;
      const pc = x => +(100 * x / stance).toFixed(1), head = (fs, c) => (m(fs, 7, c) + m(fs, 8, c) + m(fs, 0, c)) / 3;
      return {
        setup: +median(still.map(f => f.t)).toFixed(2), top: +top.toFixed(2), hit: +hit.toFixed(2), finish: +(finish.at(-1).t).toFixed(2),
        stance: Math.round(stance), feetAt: Math.round(front),
        chestFinish: pc(mm(finish, 11, 12, 0) - front), hipFinish: pc(mm(finish, 23, 24, 0) - front),
        armTop: +median(tops.map(f => angle(f.p[12], f.p[14], f.p[16]))).toFixed(0),
        headTop: pc(head(tops, 0) - head(still, 0)), headDrop: pc(head(hits, 1) - head(still, 1)), headHit: pc(head(hits, 0) - head(still, 0)),
        long: far < 0 ? Math.round(lift[fold]) - 10 : Math.round(lift[far]), throwAt: armAt(far < 0 ? fold : far), foldAt: armAt(fold),
        sway: middle.length > 3 ? pc(Math.sqrt(middle.reduce((a, b) => a + (b - mean) ** 2, 0) / middle.length)) : null,
        hipHit: pc(mm(hits, 23, 24, 0) - mm(still, 23, 24, 0)),
      };
    } finally { shut(v); }
  }
  // Draws one moment of a clip, centred on the player, with what was checked drawn on top: the throwing arm, or the body over the front foot.
  async function paint(canvas, blob, r, what, ok) {
    const v = await open(blob), g = canvas.getContext("2d");
    try {
      const moment = !ok && r.foldAt || r.throwAt; await goto(v, what === "arm" ? moment.t : r.finish);
      const k = canvas.height / v.videoHeight, x0 = Math.max(0, Math.min(v.videoWidth - canvas.width / k, r.feetAt + r.stance / 2 - canvas.width / k / 2 - r.stance * 0.3));
      g.drawImage(v, x0, 0, canvas.width / k, v.videoHeight, 0, 0, canvas.width, canvas.height);
      const colour = ok ? "#56b4e9" : "#e69f00";
      if (what === "arm") {
        const pts = moment.arm.map(([x, y]) => [(x - x0) * k, y * k]);
        for (const [w, c] of [[16, "#12161b"], [9, colour]]) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.beginPath(); pts.forEach((q, i) => g[i ? "lineTo" : "moveTo"](...q)); g.stroke(); }
        return;
      }
      const at = pc => (r.feetAt + pc / 100 * r.stance - x0) * k, body = at((r.chestFinish + r.hipFinish) / 2);
      const line = (x, c, text, y) => { g.strokeStyle = c; g.lineWidth = 5; g.beginPath(); g.moveTo(x, 90); g.lineTo(x, canvas.height - 60); g.stroke(); g.font = "600 22px Segoe UI, sans-serif"; const w = g.measureText(text).width; g.fillStyle = "#12161bdd"; g.fillRect(x - w / 2 - 8, y - 26, w + 16, 36); g.fillStyle = c; g.fillText(text, x - w / 2, y); };
      line(at(0), "#ffffff", "Right foot", canvas.height - 30); line(body, colour, "Your body", 70);
    } finally { shut(v); }
  }
  // Watches the live picture for a swing, for drills without a ball. Returns the time the hands were lowest, once the swing is over.
  let seenLive = [], lastLive = -9;
  async function watch(video, one) {
    if (!pose || !video.videoWidth) return null;
    const t = performance.now() / 1000;
    if (seenLive.length && t - seenLive.at(-1).t > 0.7) { seenLive = []; pose.reset(); } // the reviewer used the tracker in between
    oneHand = one; landmarks = null; await pose.send({ image: video });
    if (landmarks) seenLive.push({ t, p: landmarks.map(l => [l.x * video.videoWidth, l.y * video.videoHeight, l.visibility]) });
    seenLive = seenLive.filter(f => f.t > t - 4);
    if (seenLive.length < 12) return null;
    const hit = findHit(seenLive, 0.4);
    if (hit === null || hit < lastLive + 2 || t - hit < 1.6) return null;
    lastLive = hit; return hit;
  }
  return { ready, review, watch, paint, median };
})();
