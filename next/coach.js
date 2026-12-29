"use strict";
// The coaching rules. Nothing here touches the page, so it can be tested alone.
const Coach = (() => {
  const PLAN = [["warm", 5], ["marks", 5], ["drill", 10], ["scored", 10]];
  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 : null; };
  const spread = a => { if (a.length < 2) return 0; const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
  const MPH = 2.236936, counts = s => s.ballSpeed && s.clubSpeed && !s.excluded;

  // Swing changes, in teaching order. `value` reads a swing, `pass` says whether it met the goal.
  const CHANGES = [
    { id: "finish", name: "Finish on your front foot", cue: "Finish on your front foot", part: "finish",
      value: (s, r) => r && (r.chestFinish + r.hipFinish) / 2, goal: 25, pass: v => v <= 25, show: v => `${Math.round(v)}% away`, target: "25% or less",
      means: "How far your chest and hips are from your front foot at the finish, as a share of your stance.",
      yes: "On your front foot", no: "Short of your front foot",
      drills: [
        { name: "Step drill", steps: ["Stand with your feet nearly together.", "As you swing back, step your left foot out to its normal place.", "As you start down, take a small step toward the target with your right foot.", "Swing through and hold the finish for three seconds.", "Try it slowly without a ball first, then hit at half speed."] },
        { name: "Walk-through drill", steps: ["Set up as normal and swing at half speed.", "After you hit the ball, let your left foot come off the mat.", "Walk it past your right foot, toward the target.", "If you can't walk through, your weight stayed back."] }] },
    { id: "arm", name: "Shorter, firmer backswing", cue: "Short and firm at the top", part: "top",
      value: (s, r) => r?.armTop, goal: 162, pass: v => v >= 162, byVisit: true, show: v => `${Math.round(v)}°`, target: "162° or more",
      means: "How straight your right arm is at the top, where 180° is fully straight. One swing is too rough to judge, so only a visit's typical swing counts.",
      yes: "Right arm stayed firm", no: "Your right arm folded at the top",
      drills: [
        { name: "Half swings", steps: ["Swing back slowly and stop when your right arm is level with the floor.", "Swing through and stop when your left arm is level.", "Add speed only while both stopping points stay the same."] },
        { name: "Push-away drill", steps: ["At setup, stretch both arms out so your hands feel pushed away from your chest.", "Keep that stretch all the way back.", "Stop as soon as the stretch starts to go, and swing from there."] }] },
    { id: "start", name: "Start the ball at the target", cue: "Start it at the target", part: "hit",
      value: s => s.direction, goal: 4, pass: v => Math.abs(v) <= 4, show: v => `${Math.abs(v).toFixed(1)}° ${v < 0 ? "left" : "right"}`, target: "within 4°",
      means: "Which way the ball started, from the R10. Your clubface has most to do with it.",
      yes: "Started at the target", no: "Started off target",
      drills: [
        { name: "Half swings at a target", steps: ["Pick a spot on the net in line with your target.", "Swing back only until your right arm is level with the floor.", "Swing through to level, and start the ball at your spot."] },
        { name: "Start-line gate", steps: ["Put two soft markers about 3 feet in front of the ball, a foot apart.", "Swing at half speed and send the ball between them.", "Move them closer as you get better."] }] },
  ];
  // Things that were steady in the baseline. They only come up if they drift.
  const WATCH = [
    { id: "headTop", name: "Head movement going back", value: r => r.headTop },
    { id: "headDrop", name: "Head drop into the ball", value: r => r.headDrop },
    { id: "hipHit", name: "Hip move toward the target", value: r => r.hipHit },
  ];
  const STEADY = { name: "Feet-together swings", steps: ["Stand with your feet a hand's width apart.", "Make smooth half-speed swings without losing your balance.", "Keep your head level from start to finish."] };
  const MARKS = {
    toe: { name: "Inside marker", cue: "Miss the marker", steps: ["Put a soft marker, like foam or card, just on your side of the ball.", "Hit the ball without touching the marker.", "Start with half swings."] },
    heel: { name: "Outside marker", cue: "Miss the marker", steps: ["Put a soft marker, like foam or card, just past the far side of the ball.", "Hit the ball without touching the marker.", "Start with half swings."] },
    mat: { name: "Towel drill", cue: "Miss the towel", steps: ["Lay a thin towel 6 inches behind the ball, on the side away from the target.", "Hit the ball without touching the towel."] },
    low: { name: "Tape line", cue: "Brush past the line", steps: ["Put a strip of tape on the mat, across your target line.", "Without a ball, brush the mat just past the tape three times.", "Then put the ball on the tape and do the same."] },
  };

  const played = (shots, club) => shots.filter(s => s.club === club && counts(s));
  // The baseline is 20 shots from before coaching started, or a set recorded for a new club.
  function baseline(shots, club) {
    const all = played(shots, club), first = all.find(s => s.session)?.at ?? "9", set = all.filter(s => s.phase === "baseline"), old = all.filter(s => !s.phase && s.at < first);
    const use = set.length >= 20 ? set.slice(-20) : old.length >= 20 ? old.slice(-20) : null;
    if (!use) return { shots: set, need: 20 - set.length };
    const typical = median(use.map(s => s.ballSpeed * MPH));
    return { shots: use, need: 0, typical, line: Math.round(0.93 * typical) };
  }
  const solid = (s, base) => s.ballSpeed * MPH >= base.line;
  function rate(change, list, reviews) {
    const v = list.map(s => change.value(s, reviews[s.video])).filter(Number.isFinite);
    const good = change.byVisit ? (v.length && change.pass(median(v)) ? v.length : 0) : v.filter(change.pass).length;
    return { n: v.length, good, typical: median(v), share: v.length ? good / v.length : null };
  }
  function sessions(shots, club) {
    const m = new Map();
    for (const s of shots) if (s.session && s.club === club) { if (!m.has(s.session)) m.set(s.session, []); m.get(s.session).push(s); }
    return [...m].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([id, list]) => ({ id, list, scored: list.filter(s => s.phase === "scored" && counts(s)) }));
  }
  // Works out what to coach next from everything recorded so far, so it gives the same answer on any day or PC.
  function next(shots, reviews, club, before = null) {
    const base = baseline(shots, club), start = Object.fromEntries(CHANGES.map(c => [c.id, rate(c, base.shots, reviews)]));
    const state = { focus: null, drill: 0, visits: 0, passed: 0, done: [], parked: [], why: "" };
    const pick = latest => {
      const open = CHANGES.filter(c => !state.done.includes(c.id) && !state.parked.includes(c.id) && !(latest[c.id]?.n >= 6 && latest[c.id].share >= 0.8));
      const c = open[0] ?? CHANGES.find(c => state.parked.includes(c.id)) ?? CHANGES.at(-1);
      state.parked = state.parked.filter(id => id !== c.id); state.focus = c.id; state.drill = 0; state.visits = 0; state.passed = 0;
    };
    pick(start); state.why = "This is the first thing to change, from your baseline.";
    for (const ses of sessions(shots, club)) {
      if (before && ses.id >= before) break;
      const latest = Object.fromEntries(CHANGES.map(c => [c.id, rate(c, ses.scored, reviews)])), now = latest[state.focus];
      if (now.n < 6) continue; // too few readings to judge
      const c = CHANGES.find(x => x.id === state.focus);
      state.visits++; state.passed = now.share >= 0.8 ? state.passed + 1 : 0;
      const back = CHANGES.find(x => state.done.includes(x.id) && latest[x.id].n >= 6 && latest[x.id].share < 0.5);
      if (state.passed >= 2) { state.done.push(c.id); pick(latest); state.why = `"${c.name}" held up on two visits, so you've moved on.`; }
      else if (back) { state.done = state.done.filter(id => id !== back.id); state.focus = back.id; state.visits = state.passed = 0; state.why = `"${back.name}" has slipped, so it's back for now.`; }
      else if (state.visits >= 6) { state.parked.push(c.id); pick(latest); state.why = `"${c.name}" isn't sticking after six visits, so you're trying another change.`; }
      else if (state.visits % 3 === 0 && now.share < (start[c.id].share ?? 0) + 0.2) { state.drill = 1 - state.drill; state.why = "The last drill wasn't changing your swing, so here's a different one."; }
      else state.why = now.share >= 0.8 ? "You met the goal last visit. One more visit like that and you move on." : c.byVisit ? `Your typical swing was ${c.show(now.typical)} last visit. The goal is ${c.target}.` : `You met this goal on ${now.good} of ${now.n} last visit.`;
    }
    const change = CHANGES.find(c => c.id === state.focus);
    return { ...state, change, plan: change.drills[state.drill], start };
  }
  // What has drifted from the baseline: well outside its normal range, on the typical swing.
  function drift(list, base, reviews) {
    return WATCH.map(w => {
      const was = base.shots.map(s => reviews[s.video]).filter(Boolean).map(w.value), is = list.map(s => reviews[s.video]).filter(Boolean).map(w.value);
      if (was.length < 8 || is.length < 6) return { ...w, was: median(was), is: median(is), moved: null };
      return { ...w, was: median(was), is: median(is), moved: Math.abs(median(is) - median(was)) > Math.max(6, 2 * spread(was)) };
    });
  }
  // Contact is learned when 26 of the last 30 scored shots are solid.
  function contact(shots, club, base) {
    const last = sessions(shots, club).flatMap(s => s.scored).slice(-30);
    return { n: last.length, good: last.filter(s => solid(s, base)).length };
  }
  function phaseOf(list, skips = []) {
    for (const [name, size] of PLAN) { const n = list.filter(s => s.phase === name && counts(s)).length; if (n < size && !skips.includes(name)) return { name, n, size }; }
    return { name: "done", n: 0, size: 0 };
  }
  // Ten against ten needs about four more solid shots before it's more than luck.
  function compare(good, n, base) {
    const was = base.shots.filter(s => solid(s, base)).length / base.shots.length, need = 1.96 * Math.sqrt(was * (1 - was) * (1 / n + 1 / base.shots.length));
    return good / n - was > need ? "better" : good / n - was < -need ? "worse" : "same";
  }
  return { PLAN, CHANGES, WATCH, STEADY, MARKS, MPH, median, counts, baseline, solid, rate, sessions, next, drift, contact, phaseOf, compare };
})();
if (typeof module !== "undefined") module.exports = Coach;
