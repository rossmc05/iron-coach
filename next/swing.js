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
  const handsY = f => mid(f, 15, 16, 1);
  // A swing is hands high, then low, then high again, all within about a second. Practice swings look the same, so take the last one.
  function findHit(frames) {
    const scored = frames.map(f => {
      const before = frames.filter(g => g.t < f.t && g.t > f.t - 0.5), after = frames.filter(g => g.t > f.t && g.t < f.t + 0.6);
      if (!before.length || !after.length) return 0;
      const size = Math.abs(mid(f, 27, 28, 1) - mid(f, 11, 12, 1)) || 1, y = handsY(f);
      return Math.min(y - Math.min(...before.map(handsY)), y - Math.min(...after.map(handsY))) / size;
    });
    const best = Math.max(...scored);
    if (!(best > 0.3)) return null;
    let i = scored.findLastIndex(s => s > 0.75 * best);
    while (i > 0 && scored[i - 1] > scored[i]) i--;
    return frames[i].t;
  }
  const angle = (a, b, c) => {
    const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]];
    return Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1)))) * 180 / Math.PI;
  };

  // Times are seconds into the video. Distances are a percentage of the stance width, so camera distance doesn't matter.
  async function review(blob, from = 0) {
    await ready();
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
      const pc = x => +(100 * x / stance).toFixed(1), head = (fs, c) => (m(fs, 7, c) + m(fs, 8, c) + m(fs, 0, c)) / 3;
      return {
        setup: +median(still.map(f => f.t)).toFixed(2), top: +top.toFixed(2), hit: +hit.toFixed(2), finish: +(finish.at(-1).t).toFixed(2),
        stance: Math.round(stance), feetAt: Math.round(front),
        chestFinish: pc(mm(finish, 11, 12, 0) - front), hipFinish: pc(mm(finish, 23, 24, 0) - front),
        armTop: +median(tops.map(f => angle(f.p[12], f.p[14], f.p[16]))).toFixed(0),
        headTop: pc(head(tops, 0) - head(still, 0)), headDrop: pc(head(hits, 1) - head(still, 1)), headHit: pc(head(hits, 0) - head(still, 0)),
        hipHit: pc(mm(hits, 23, 24, 0) - mm(still, 23, 24, 0)),
      };
    } finally { shut(v); }
  }
  // Draws one moment of a clip, centred on the player. At the finish it shows where the front foot and the body are.
  async function paint(canvas, blob, r, part) {
    const v = await open(blob), g = canvas.getContext("2d");
    try {
      await goto(v, r[part]);
      const k = canvas.height / v.videoHeight, x0 = Math.max(0, Math.min(v.videoWidth - canvas.width / k, r.feetAt + r.stance / 2 - canvas.width / k / 2));
      g.drawImage(v, x0, 0, canvas.width / k, v.videoHeight, 0, 0, canvas.width, canvas.height);
      if (part !== "finish") return;
      const at = pc => (r.feetAt + pc / 100 * r.stance - x0) * k, body = at((r.chestFinish + r.hipFinish) / 2);
      const line = (x, colour, text, y) => { g.strokeStyle = g.fillStyle = colour; g.lineWidth = 5; g.beginPath(); g.moveTo(x, 90); g.lineTo(x, canvas.height - 100); g.stroke(); g.font = "600 24px Segoe UI, sans-serif"; const w = g.measureText(text).width; g.fillStyle = "#12161bdd"; g.fillRect(x - w / 2 - 8, y - 26, w + 16, 36); g.fillStyle = colour; g.fillText(text, x - w / 2, y); };
      line(at(0), "#56b4e9", "Front foot", canvas.height - 60); line(body, "#e69f00", "Your body", 80);
    } finally { shut(v); }
  }
  async function wide(canvas, blob, t) {
    const v = await open(blob), g = canvas.getContext("2d");
    try {
      await goto(v, Math.max(0, Math.min(t, v.duration - 0.03)));
      const w = v.videoWidth * 0.75, h = canvas.width / w * v.videoHeight;
      g.drawImage(v, (v.videoWidth - w) / 2, 0, w, v.videoHeight, 0, (canvas.height - h) / 2, canvas.width, h);
    } finally { shut(v); }
  }
  return { ready, review, wide, paint, median };
})();
