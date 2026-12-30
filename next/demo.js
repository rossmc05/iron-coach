"use strict";
// Moving demos of each drill, drawn from the same side as the webcam: facing you, left-handed, target on the left.
const Demo = (() => {
  // Each pose: hips, shoulders and head by their centres, half widths, hands, elbows, knees, ankles, club head. Up is positive, the ground is 0.
  // f = front (right) side, t = trailing (left) side, which does the throwing.
  const P = {
    setup: { hip: [0, 84], hw: 13, sh: [3, 128], sw: 18, tilt: 4, head: [4, 152], fh: [-1, 76], th: [1, 73], fe: [-10, 101], te: [13, 98], fk: [-20, 45], tk: [20, 45], fa: [-23, 5], ta: [23, 5], club: [-5, 2] },
    waist: { hip: [3, 84], hw: 12, sh: [6, 128], sw: 13, tilt: 7, head: [5, 152], fh: [46, 92], th: [49, 94], fe: [20, 106], te: [35, 104], fk: [-15, 45], tk: [21, 45], fa: [-23, 5], ta: [23, 5], club: [72, 170] },
    top: { hip: [4, 85], hw: 9, sh: [8, 129], sw: 8, tilt: 9, head: [6, 152], fh: [38, 157], th: [40, 160], fe: [21, 141], te: [47, 130], fk: [-10, 45], tk: [21, 46], fa: [-23, 5], ta: [23, 5], club: [-32, 178] },
    down: { hip: [-5, 83], hw: 12, sh: [3, 127], sw: 13, tilt: 3, head: [5, 150], fh: [32, 98], th: [34, 100], fe: [11, 108], te: [28, 99], fk: [-22, 45], tk: [15, 44], fa: [-23, 5], ta: [22, 5], club: [82, 148] },
    hit: { hip: [-9, 85], hw: 13, sh: [0, 128], sw: 17, tilt: -5, head: [6, 151], fh: [-10, 77], th: [-8, 73], fe: [-15, 102], te: [9, 96], fk: [-23, 46], tk: [10, 44], fa: [-23, 5], ta: [20, 8], club: [-5, 2] },
    throw: { hip: [-12, 86], hw: 12, sh: [-4, 129], sw: 14, tilt: -9, head: [3, 151], fh: [-52, 90], th: [-50, 86], fe: [-37, 111], te: [-20, 106], fk: [-24, 46], tk: [5, 44], fa: [-23, 5], ta: [18, 11], club: [-128, 52] },
    up: { hip: [-15, 87], hw: 9, sh: [-10, 131], sw: 9, tilt: -7, head: [-4, 154], fh: [-50, 142], th: [-48, 138], fe: [-41, 122], te: [-26, 128], fk: [-24, 46], tk: [0, 45], fa: [-23, 5], ta: [16, 13], club: [-96, 212] },
    finish: { hip: [-19, 88], hw: 12, sh: [-20, 134], sw: 16, tilt: 2, head: [-20, 158], fh: [-36, 161], th: [-33, 158], fe: [-52, 142], te: [-12, 142], fk: [-24, 46], tk: [-8, 46], fa: [-23, 5], ta: [13, 15], club: [40, 128] },
  };
  const mix = (a, b, k) => Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * k) : a + (b - a) * k;
  const between = (a, b, k) => Object.fromEntries(Object.keys(a).map(n => [n, mix(a[n], b[n], k)]));
  const with_ = (p, x) => ({ ...p, ...x });
  const oneHand = (p, len) => { // right hand rests on the chest, and the tool hangs from the left hand
    const dx = p.club[0] - p.th[0], dy = p.club[1] - p.th[1], d = Math.hypot(dx, dy) || 1, k = len ? len / d : 1;
    return with_(p, { fh: [p.sh[0] + 3, p.sh[1] - 12], fe: [p.sh[0] - p.sw - 9, p.sh[1] - 24], club: [p.th[0] + dx * k, p.th[1] + dy * k] });
  };
  const together = (p, x = 0) => with_(p, { hip: [p.hip[0] + 15 + x, p.hip[1] + 2], sh: [p.sh[0] + 14 + x, p.sh[1] + 2], head: [p.head[0] + 14 + x, p.head[1] + 2], fa: [10, 5], fk: [11, 46], tk: [21, 46] });
  const shift = (p, x) => with_(p, Object.fromEntries(["fh", "th", "fe", "te", "club"].map(n => [n, [p[n][0] + x, p[n][1]]])));
  // Frames: [pose, seconds to get there, seconds to stay, words shown while it stays]
  const T = Object.fromEntries(["setup", "waist", "down", "hit", "throw"].map(n => [n, oneHand(P[n], 46)])), L = Object.fromEntries(["setup", "waist", "down", "hit", "throw"].map(n => [n, oneHand(P[n], 74)]));
  const reachBack = { th: [58, 118], te: [38, 110] };
  const FILMS = {
    towel: { tool: "towel", frames: [[T.setup, .5, .8, "Left hand only"], [with_(T.waist, { ...reachBack, club: [86, 150] }), 1, .5, "Back to shoulder height"], [T.down, .3, 0], [T.hit, .22, 0], [T.throw, .25, 1.8, "Left arm long"]] },
    left: { tool: "club", frames: [[L.setup, .5, .8, "Left hand only"], [L.waist, 1, .5, "Hand waist high"], [L.down, .3, 0], [L.hit, .22, 0], [L.throw, .25, 1.8, "Left arm long"]] },
    step: { tool: "club", ball: true, frames: [[shift(together(P.setup), 0), .5, .8, "Feet together"], [with_(together(P.top), {}), 1.1, .3, "Swing back"], [with_(P.top, { hip: [-3, 84], sh: [5, 128] }), .5, .5, "Step first"], [P.down, .25, 0], [P.hit, .2, 0], [P.throw, .2, 0], [P.up, .3, 0], [P.finish, .35, 1.6, "Finish on your right foot"]] },
    past: { tool: "club", ball: true, spot: true, frames: [[P.setup, .5, .8, "Look past the ball"], [P.waist, 1, .5, "Hands waist high"], [P.down, .28, 0], [P.hit, .2, 0], [P.throw, .22, 1.8, "Both arms long"]] },
    full: { tool: "club", ball: true, frames: [[P.setup, .5, .6, "Set up as normal"], [P.waist, .6, 0], [P.top, .5, .4, "No rush"], [P.down, .3, 0], [P.hit, .2, 0], [P.throw, .2, .7, "Throw it past the ball"], [P.up, .3, 0], [P.finish, .35, 2, "Hold it"]] },
  };
  for (const f of Object.values(FILMS)) f.length = f.frames.reduce((n, x) => n + x[1] + x[2], 0);
  function at(film, t) {
    t %= film.length; let from = film.frames.at(-1)[0];
    for (const [pose, go, stay, words] of film.frames) {
      if (t < go) { const k = t / go, e = stay || go > .4 ? k * k * (3 - 2 * k) : k; return { p: between(from, pose, e), words: "", hit: film.frames.indexOf(film.frames.find(f => f[0] === pose)) }; }
      t -= go; if (t < stay) return { p: pose, words, hit: film.frames.findIndex(f => f[0] === pose) };
      t -= stay; from = pose;
    }
    return { p: from, words: "", hit: 0 };
  }
  function draw(canvas, id, t) {
    const film = FILMS[id], g = canvas.getContext("2d"), W = canvas.width, H = canvas.height, { p, words, hit } = at(film, t), k = H / 262, X = x => W / 2 + (x + 22) * k, Y = y => H - 40 * k / 1.6 - y * k;
    const line = (pts, w, c) => { g.strokeStyle = c; g.lineWidth = w * k; g.lineCap = g.lineJoin = "round"; g.beginPath(); pts.forEach((q, i) => g[i ? "lineTo" : "moveTo"](X(q[0]), Y(q[1]))); g.stroke(); };
    const dot = (q, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(X(q[0]), Y(q[1]), r * k, 0, 7); g.fill(); };
    const GREY = "#8fa0b0", DARK = "#667686", ARM = "#56b4e9", OK = "#f0e442";
    g.fillStyle = "#1b242c"; g.fillRect(0, 0, W, H); g.fillStyle = "#24443a"; g.fillRect(0, Y(0), W, H);
    const fs = [p.sh[0] - p.sw, p.sh[1] + p.tilt / 2], ts = [p.sh[0] + p.sw, p.sh[1] - p.tilt / 2], fh = [p.hip[0] - p.hw, p.hip[1]], th = [p.hip[0] + p.hw, p.hip[1]];
    // Where the throw goes
    g.fillStyle = "#b8c4ce"; g.font = `600 ${11 * k}px Segoe UI, sans-serif`; g.textAlign = "left"; g.fillText("◀ Net", 12 * k, Y(0) + 18 * k);
    if (film.spot) { g.fillStyle = OK; g.beginPath(); g.ellipse(X(-58), Y(1), 13 * k, 4 * k, 0, 0, 7); g.fill(); g.textAlign = "center"; g.fillText("Throw here", X(-58), Y(0) + 18 * k); }
    // Behind the body: far arm at the front side
    line([th, p.tk, p.ta], 11, DARK); line([p.ta, [p.ta[0] + 3, 2]], 8, "#dfe6ec");
    line([fh, p.fk, p.fa], 11, GREY); line([p.fa, [p.fa[0] - 5, 2]], 8, "#dfe6ec");
    g.fillStyle = GREY; g.strokeStyle = GREY; g.lineWidth = 12 * k; g.lineJoin = "round"; g.beginPath(); [fs, ts, th, fh].forEach((q, i) => g[i ? "lineTo" : "moveTo"](X(q[0]), Y(q[1]))); g.closePath(); g.fill(); g.stroke();
    line([p.sh, p.head], 9, "#c9a58a"); dot(p.head, 12, "#d9b79c");
    line([fs, p.fe, p.fh], 8, DARK);
    if (film.tool === "towel") { const [a, b] = [p.th, p.club], m = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * .12, (a[1] + b[1]) / 2 - (b[0] - a[0]) * .12]; line([a, m, b], 5, "#f2f5f7"); dot(b, 5, "#f2f5f7"); }
    else { line([p.th, p.club], 2.4, "#f2f5f7"); line([p.club, [p.club[0] - 5, p.club[1] + 1]], 5, "#f2f5f7"); }
    line([ts, p.te, p.th], 9, ARM); dot(p.th, 5, "#d9b79c");
    if (film.ball) { const order = film.frames.findIndex(f => f[0] === P.hit); if (hit <= order) dot([-9, 3], 3.2, "#fff"); }
    if (words) { g.font = `600 ${15 * k}px Segoe UI, sans-serif`; g.textAlign = "center"; const w = g.measureText(words).width; g.fillStyle = "#12161bdd"; g.fillRect(W / 2 - w / 2 - 10 * k, 7 * k, w + 20 * k, 24 * k); g.fillStyle = "#fff"; g.fillText(words, W / 2, 24 * k); }
  }
  function throwAt(id) { let t = 0; for (const [, go, stay, words] of FILMS[id].frames) { if (/long|Throw it|right foot/.test(words ?? "")) return t + go + 0.1; t += go + stay; } return 0; }
  return { draw, throwAt, FILMS };
})();
