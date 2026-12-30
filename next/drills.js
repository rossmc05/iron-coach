"use strict";
// The throw-the-club drills, in the order they build the swing. Nothing here touches the page, so it can be tested alone.
// Left-handed player: the left arm does the throwing, and the right foot is nearest the target.
const Drills = (() => {
  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 : null; };
  const MPH = 2.236936;
  // Ball speed divided by club speed. A centred strike gets close to 1.33 with a 7 iron.
  const STRIKE = { "4 iron": 1.3, "5 iron": 1.3, "6 iron": 1.28, "7 iron": 1.25, "8 iron": 1.22, "9 iron": 1.19, "Pitching wedge": 1.14 };
  const CHECKS = {
    arm: { by: "Video", value: r => r?.long, pass: (v, s) => v >= byId(s.drill).far, show: (v, s) => `Long until ${v}°, goal ${byId(s.drill).far}° (90° is hand at shoulder height)`, yes: "Left arm threw long", no: "Left arm folded early", say: "Left arm folded early.", fix: "Keep throwing past the ball until your arm points at the net." },
    body: { by: "Video", value: r => r && (r.chestFinish + r.hipFinish) / 2, pass: v => v <= 25, show: v => `${Math.round(v)}% of your stance away, goal 25%`, yes: "Body on your front foot", no: "Body hung back", say: "Your body hung back.", fix: "Go with the throw. Finish with your chest over your right foot." },
    hold: { by: "Video", value: r => r?.sway, pass: v => v <= 6, show: v => v <= 6 ? "Steady" : "Still moving", yes: "Held the finish", no: "Lost your balance", say: "You lost your balance.", fix: "Swing a little slower and hold the finish for three seconds." },
    solid: { by: "R10", value: (r, s) => s.ballSpeed && s.clubSpeed ? s.ballSpeed / s.clubSpeed : null, pass: (v, s) => v >= (STRIKE[s.club] ?? 1.25), show: (v, s) => `Strike ${v.toFixed(2)}, goal ${(STRIKE[s.club] ?? 1.25).toFixed(2)}`, yes: "Solid strike", no: "Weak strike", say: "Weak strike.", fix: "Slow down, and make the club brush the mat just past the ball." },
    start: { by: "R10", value: (r, s) => s.ballSpeed ? s.direction : null, pass: v => Math.abs(v) <= 6, show: v => `${Math.abs(v).toFixed(0)}° ${v < 0 ? "left" : "right"}, goal within 6°`, yes: "Started at the target", no: "Started off line", say: "It started off line.", fix: "Throw the clubhead at the target, not around you." },
  };
  const LIST = [
    { id: "towel", far: 60, name: "Throw the towel", ball: false, hand: "left", need: ["arm"], also: [], cue: "Snap it past your front foot", kit: "A small towel with a knot in the end. No club, no ball.",
      steps: ["Hold the towel in your left hand. Put your right hand on your chest.", "Swing it back to shoulder height.", "Throw the knot low, past your right foot. Don't let go."], why: "Teaches your left arm to throw, not pull." },
    { id: "left", far: 60, name: "Left-hand throw", ball: false, hand: "left", need: ["arm"], also: [], cue: "Throw the clubhead at the net", kit: "7 iron, no ball. Grip down to the bottom of the grip.",
      steps: ["Hold the club in your left hand only. Right hand on your chest.", "Swing back until your hand is waist high.", "Throw the clubhead past where the ball would be, and stop with your arm long. Hold on tight."], why: "The same throw, now with the club." },
    { id: "step", name: "Step and throw", ball: true, need: ["body"], also: ["solid"], cue: "Step, then throw", kit: "7 iron and a ball. Half speed.",
      steps: ["Start with your feet together.", "Swing back, then step toward the net with your right foot.", "Throw the club after the step, and finish on your right foot."], why: "Your body goes first, and the throw follows it." },
    { id: "past", far: 80, name: "Throw past the ball", ball: true, need: ["arm", "solid"], also: ["start"], cue: "Throw it past the ball", kit: "7 iron and a ball. Half swing.",
      steps: ["Swing back until your hands are waist high.", "Forget the ball. Throw the clubhead at a spot past it.", "Stop with both arms long, pointing at the net."], why: "The ball just gets in the way of the throw." },
    { id: "full", far: 100, name: "Throw and hold", ball: true, need: ["arm", "body", "solid"], also: ["hold", "start"], cue: "Throw it and hold", kit: "7 iron and a ball. Three-quarter speed.",
      steps: ["Make your full backswing, with no rush at the top.", "Throw the clubhead past the ball.", "Let it carry you onto your right foot, and hold for three seconds."], why: "Everything together. This is your swing." },
  ];
  const byId = id => LIST.find(d => d.id === id);
  // Judges one swing for its drill. ok is true, false, or null when it couldn't be read.
  function judge(shot, review) {
    const d = byId(shot.drill); if (!d) return null;
    const one = (id, need) => { const c = CHECKS[id], v = c.value(review, shot), known = Number.isFinite(v), ok = known ? c.pass(v, shot) : null; return { id, need, by: c.by, ok, text: known ? ok ? c.yes : c.no : c.by === "R10" ? "The R10 missed that one" : "Couldn't see that", detail: known ? c.show(v, shot) : "" }; };
    const checks = [...d.need.map(id => one(id, true)), ...d.also.map(id => one(id, false))], need = checks.filter(c => c.need);
    const miss = need.find(c => c.ok === false) ?? null, ok = miss ? false : need.some(c => c.ok === null) ? null : true;
    const next = miss ?? (ok ? checks.find(c => c.ok === false) : null);
    return { ok, checks, miss, fix: next ? CHECKS[next.id].fix : ok ? "That's it. Same again." : "", say: miss ? `${CHECKS[miss.id].say} ${CHECKS[miss.id].fix}` : ok ? "Good throw." : "" };
  }
  const reps = (shots, id) => shots.filter(s => s.drill === id && s.phase === "throw" && !s.excluded);
  const NEED = 4, OF = 5;
  // A drill is learned the first time 4 of 5 swings in a row pass. Swings that couldn't be read don't count either way.
  function progress(shots, reviews, id) {
    const read = reps(shots, id).map(s => judge(s, reviews[s.video])?.ok).filter(ok => ok !== null && ok !== undefined);
    let learned = false;
    for (let i = OF; i <= read.length; i++) if (read.slice(i - OF, i).filter(Boolean).length >= NEED) learned = true;
    const last = read.slice(-OF);
    return { learned, last, good: last.filter(Boolean).length, now: last.length === OF && last.filter(Boolean).length >= NEED, total: read.length };
  }
  const current = (shots, reviews) => LIST.find(d => !progress(shots, reviews, d.id).learned) ?? LIST.at(-1);
  return { LIST, CHECKS, byId, judge, reps, progress, current, median, MPH, NEED, OF };
})();
if (typeof module !== "undefined") module.exports = Drills;
