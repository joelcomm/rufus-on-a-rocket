// Rufus on a Rocket: flight, cameras, day cycle and frame loop.
(() => {
  const $ = id => document.getElementById(id);
  const canvas = $('view'), params = new URLSearchParams(location.search);
  const ORIGIN = 4096, ATLAS = World.atlas || 256, TEXEL = World.texel || 160, SPEED = 62, CEILING = 1260, CLEARANCE = 6, DAY = 960;
  const BOOST = 1.3;   // extra speed at full boost
  const TURN = .85, CLIMB = 46;   // radians a second at full lock; metres a second up or down at full stick
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
  const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

  // Sky keyframes: Merlin's Glacier, Amber and Dusk atmospheres, plus night.
  const SKY = {
    day: {fog: [.62, .8, .97], zenith: [.075, .225, .56], water: [.035, .15, .23]},
    amber: {fog: [.98, .59, .35], zenith: [.13, .34, .42], water: [.038, .18, .17]},
    dusk: {fog: [.57, .33, .45], zenith: [.042, .06, .18], water: [.047, .07, .14]},
    night: {fog: [.03, .045, .085], zenith: [.006, .01, .03], water: [.012, .022, .045]}
  };
  const blendSky = (a, b, t) => ({fog: mix3(a.fog, b.fog, t), zenith: mix3(a.zenith, b.zenith, t), water: mix3(a.water, b.water, t)});
  // Light and air for a time of day (0..1, mostly daylight) over a given climate.
  function atmosphere(tod, b) {
    const u = tod < .72 ? tod / .72 * .5 : .5 + (tod - .72) / .28 * .5;
    const angle = 2 * Math.PI * u, e = Math.sin(angle) * (u < .5 ? .86 : .6), flat = Math.sqrt(1 - e * e), az = .9 + angle * .5;
    const sky = e >= .04 ? blendSky(SKY.amber, SKY.day, sstep(.04, .32, e))
      : e >= -.1 ? blendSky(SKY.dusk, SKY.amber, sstep(-.1, .04, e)) : blendSky(SKY.night, SKY.dusk, sstep(-.28, -.1, e));
    const daylight = sstep(-.04, .1, e), moonlight = sstep(-.1, -.24, e);
    const cold = sstep(.3, .15, b.T), tropic = sstep(.55, .8, b.T), dry = b.desert;
    const tint = (c, t) => [c[0] * t[0], c[1] * t[1], c[2] * t[2]];
    return {
      sun: daylight > 0 ? [flat * Math.sin(az), e, flat * Math.cos(az)] : unit([-.5, .62, .6]),
      sunColor: daylight > 0 ? mix3([3, 1.3, .45], [2.75, 2.5, 2.2], sstep(0, .4, e)).map(c => c * daylight) : [.13 * moonlight, .17 * moonlight, .26 * moonlight],
      fog: tint(sky.fog, mix3(mix3([1, 1, 1], [1.08, .97, .82], .6 * dry), [.94, .97, 1.02], .5 * cold)),
      zenith: sky.zenith,
      water: tint(sky.water, mix3(mix3([1, 1, 1], [.6, 1.25, 1.3], tropic), [.9, .78, .72], cold)),
      // night · cloud cover · haze density · ground mist, which gathers overnight and burns off as the sun climbs
      weather: [sstep(.06, -.12, e), clamp(.2 + .55 * b.W - .35 * dry + .25 * cold, .05, .9) * ((Places.all[Places.here] || {}).clear ? .35 : 1), 7e-5 * (1 + .5 * dry + cold + .3 * b.W),
        clamp(.3 + .9 * b.W - dry, 0, 1) * (tod < .36 ? sstep(.34, .1, e) : .35 * sstep(.3, .05, e) + .65 * sstep(.3, 1, (tod - .72) / .28))]
    };
  }

  const start = World.start || World.find(params.get('biome') || 'countryside') || {x: 0, z: 0};   // a world may name its own starting point
  const fly = {x: start.x, z: start.z, y: Number(params.get('alt')) || start.alt || 150, heading: start.heading === undefined ? .6 : start.heading, turn: 0, climb: 0, vy: 0, floor: -1e9, want: -1e9, under: -1e9,
    speed: SPEED, boost: 0};
  const cam = {first: false, yaw: 0, pitch: .2, dist: 5.5, heading: fly.heading, lookYaw: 0, lookPitch: 0, ground: -1e9};
  const keys = new Set(), here = {}, force = {};   // force: RocketPup.force.cloud = .9 (or .storm, .mist) overrides the weather, for a look at it
  let engine, time = 0, last = 0, tod = params.has('tod') ? Number(params.get('tod')) : .085, paused = false;

  // ---- input
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    startSound();
    if (!e.repeat) {
      if (e.code === 'KeyM') muted = !muted;
      if (e.code === 'KeyC') return Sights.open();
      if (e.code === 'KeyP') return snapshot();
      if (photo && photo.taken && /^(Key[WASDQER]|Arrow|Space|Escape|Enter)/.test(e.code)) carryOn();
      if (e.code === 'KeyQ') perform('left'); else if (e.code === 'KeyE') perform('right'); else if (e.code === 'KeyR') perform('loop');
    }
    keys.add(e.code);
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  function setView(first) {
    cam.first = first; cam.lookYaw = 0; cam.lookPitch = first ? -.14 : 0;
    $('swap').textContent = first ? 'click to step back out' : 'click to ride first person';
  }
  let drag = null;
  canvas.onpointerdown = e => { startSound(); canvas.focus(); canvas.setPointerCapture(e.pointerId); drag = {x: e.clientX, y: e.clientY, travel: 0, at: performance.now()}; };
  canvas.onpointermove = e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY; drag.travel += Math.abs(dx) + Math.abs(dy);
    if (cam.first) { cam.lookYaw = clamp(cam.lookYaw - dx * .004, -2.6, 2.6); cam.lookPitch = clamp(cam.lookPitch - dy * .004, -1.1, 1.1); }
    else { cam.yaw -= dx * .005; cam.pitch = clamp(cam.pitch + dy * .004, -.5, 1.35); }
  };
  canvas.onpointerup = canvas.onpointercancel = e => {
    if (drag && e.type === 'pointerup' && drag.travel < 6 && performance.now() - drag.at < 450) photo ? carryOn() : setView(!cam.first);
    drag = null;
  };
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(clamp(e.deltaY, -300, 300) * .0015), 3.5, 28); }, {passive: false});

  // ---- engine sound, made here rather than recorded: hissing noise through two filters. A low one gives
  // the steady rumble; a higher band opens into a roar as boost comes on, with a droning tone underneath
  // that rises with the throttle. Browsers only allow sound after a key or a click, so it starts then. M mutes.
  let sound = null, muted = false;
  function startSound() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (sound) { if (sound.ctx.state === 'suspended' && !document.hidden) sound.ctx.resume(); return; }
    if (!Ctx) return;
    const ctx = new Ctx(), buffer = ctx.createBuffer(1, 4 * ctx.sampleRate, ctx.sampleRate), data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const node = (make, set) => { const n = make.call(ctx); set(n); return n; };
    const hiss = node(ctx.createBufferSource, n => { n.buffer = buffer; n.loop = true; });
    const filter = (type, f, q) => node(ctx.createBiquadFilter, n => { n.type = type; n.frequency.value = f; n.Q.value = q; });
    const gain = v => node(ctx.createGain, n => { n.gain.value = v; });
    const rumble = filter('lowpass', 180, .9), deep = filter('lowpass', 320, .5), roar = filter('bandpass', 700, .5);
    const rumbleGain = gain(1.6), roarGain = gain(0), droneGain = gain(.05), master = gain(0);
    const drone = node(ctx.createOscillator, n => { n.type = 'sawtooth'; n.frequency.value = 46; });
    hiss.connect(rumble).connect(deep).connect(rumbleGain).connect(master);
    hiss.connect(roar).connect(roarGain).connect(master);
    drone.connect(droneGain).connect(deep);
    master.connect(ctx.destination); hiss.start(); drone.start();
    sound = {ctx, buffer, rumble, roar, roarGain, drone, droneGain, master};
  }
  function engineSound() {
    if (!sound) return;
    const t = sound.ctx.currentTime, b = fly.boost, strain = Math.abs(fly.turn) + Math.abs(fly.climb) / CLIMB, set = (param, v) => param.setTargetAtTime(v, t, .07);
    set(sound.master.gain, muted ? 0 : .26 + .24 * b);
    set(sound.rumble.frequency, 170 + 330 * b + 50 * strain);
    set(sound.roarGain.gain, .035 + .32 * b + .03 * strain);
    set(sound.roar.frequency, 600 + 1000 * b);
    set(sound.drone.frequency, 44 + 40 * b + 5 * strain);
    set(sound.droneGain.gain, .05 + .07 * b);
  }
  // Everything else that is heard, made the same way: each is a few tones and puffs of noise, played once.
  function play(name, far = 0) {
    if (!sound || muted || sound.ctx.state !== 'running') return;
    const ctx = sound.ctx, now = ctx.currentTime + .01, out = ctx.createGain(); out.connect(ctx.destination);
    // a tone that glides through [seconds, hertz] and swells through [seconds, loudness], coloured by an optional filter
    const chain = (src, at, len, loud, filter) => { const g = ctx.createGain(); g.gain.setValueAtTime(0, at); loud.forEach(([t, v]) => g.gain.linearRampToValueAtTime(v, at + t)); let n = src; for (const [type, f, q] of filter || []) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; n.connect(b); n = b; } n.connect(g).connect(out); src.start(at); src.stop(at + len); };
    const tone = (type, at, pitch, loud, filter, shake) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(pitch[0][1], at); pitch.slice(1).forEach(([t, f]) => o.frequency.exponentialRampToValueAtTime(f, at + t)); const len = loud[loud.length - 1][0] + .02;
      if (shake) { const l = ctx.createOscillator(), d = ctx.createGain(); l.frequency.value = shake[0]; d.gain.value = shake[1]; l.connect(d).connect(o.frequency); l.start(at); l.stop(at + len); } chain(o, at, len, loud, filter); };
    const puff = (at, loud, filter) => { const s = ctx.createBufferSource(); s.buffer = sound.buffer; const len = loud[loud.length - 1][0] + .02; chain(s, at, len, loud, filter); };
    const bark = at => { tone('sawtooth', at, [[0, 330], [.035, 560], [.13, 260]], [[.012, .34], [.07, .26], [.15, 0]], [['bandpass', 950, 1.1]]); tone('square', at, [[0, 190], [.03, 300], [.12, 150]], [[.012, .12], [.13, 0]], [['lowpass', 900, .7]]); puff(at, [[.008, .22], [.05, .1], [.12, 0]], [['bandpass', 1500, .8]]); };
    if (name === 'bark') { bark(now); if (Math.random() < .7) bark(now + .23); }
    if (name === 'howl') for (const [k, v] of [[1, .2], [2.01, .07], [3, .03]]) tone(k === 1 ? 'triangle' : 'sine', now, [[0, 250 * k], [.5, 505 * k], [1.5, 480 * k], [2.3, 290 * k]], [[.25, v], [1.5, v], [2.35, 0]], [['lowpass', 1500, .7]], [5.5, 7 * k]);
    if (name === 'crunch') for (let i = 0; i < 3; i++) puff(now + i * .07, [[.004, .3], [.05, 0]], [['bandpass', 1900 + 500 * Math.random(), 1.4]]);
    if (name === 'crunch') tone('sine', now, [[0, 520 * 2 ** (Math.min(far, 14) / 12)], [.1, 780 * 2 ** (Math.min(far, 14) / 12)]], [[.01, .1], [.2, 0]]);
    if (name === 'click') { puff(now, [[.002, .3], [.03, 0]], [['highpass', 2500, .7]]); puff(now + .09, [[.002, .22], [.04, 0]], [['highpass', 1800, .7]]); }
    if (name === 'stamp') { puff(now, [[.004, .5], [.09, 0]], [['lowpass', 420, 1]]); [523, 659, 784, 1047].forEach((f, i) => tone('triangle', now + .12 + i * .075, [[0, f]], [[.01, .13], [.38, 0]])); }
    if (name === 'whoosh') puff(now, [[.2, .26], [.75, 0]], [['bandpass', 900, .7]]);
    if (name === 'chirp') for (let i = 0; i < 7; i++) tone('sine', now + Math.random() * .7, [[0, 2600 + 900 * Math.random()], [.05, 3900 + 700 * Math.random()], [.1, 2400]], [[.01, .045], [.11, 0]]);
    if (name === 'thunder') { const d = Math.min(far / 340, 8), v = .7 * Math.exp(-far / 1700); puff(now + d, [[.03, v], [.35, .6 * v], [.6, .8 * v], [2.8, 0]], [['lowpass', 60 + 190 * Math.exp(-far / 900), .8]]); }
    setTimeout(() => out.disconnect(), 13000);
  }
  document.addEventListener('visibilitychange', () => { if (sound) sound.ctx[document.hidden ? 'suspend' : 'resume'](); });

  // ---- biome atlas: rebaked a few rows per frame whenever the flight nears its edge
  const atlas = {x: 0, z: 0, job: null, a: new Float32Array(ATLAS * ATLAS * 4), b: new Float32Array(ATLAS * ATLAS * 4), c: new Float32Array(ATLAS * ATLAS * 4)};
  function bakeAtlas(budget) {
    if (!atlas.job) {
      if (atlas.ready && Math.hypot(fly.x - atlas.x, fly.z - atlas.z) < 3000 && atlas.stamp === World.stamp) return;   // stamp: a world that is still arriving says when it has more to show
      atlas.job = {cx: Math.round(fly.x / TEXEL) * TEXEL, cz: Math.round(fly.z / TEXEL) * TEXEL, row: 0, stamp: World.stamp};
    }
    if (!World.bake(atlas.job, ATLAS, TEXEL, atlas.a, atlas.b, atlas.c, budget)) return;
    engine.field('macroA', 0, ATLAS, atlas.a); engine.field('macroB', 1, ATLAS, atlas.b); engine.field('macroC', 2, ATLAS, atlas.c);
    atlas.x = atlas.job.cx; atlas.z = atlas.job.cz; atlas.stamp = atlas.job.stamp; atlas.job = null; atlas.ready = true;
  }

  // ---- collision probe: the shader reports the height of everything ahead
  const LOOK = 48, AHEAD = Array.from({length: LOOK}, (_, i) => 40 * (1.045 ** i - 1));   // metres ahead, out to 280
  function onProbe(bytes) {
    const height = k => (bytes[k] * 256 + bytes[k + 1]) / 65535 * 2200 - 200;
    let floor = -1e9, under = -1e9;
    for (let j = 0; j < 8; j++) for (let i = 0; i < LOOK; i++) {
      const h = height((j * LOOK + i) * 4);
      floor = Math.max(floor, h + CLEARANCE - .9 * SPEED / fly.speed * Math.max(AHEAD[Math.max(i - 1, 0)] - 5 * fly.speed / SPEED, 0));   // rise early enough to clear what is coming, and earlier under boost so the climb is no steeper (a wall may begin just past the sample before); the answer is a frame or two old
      if (i < 3) under = Math.max(under, h);
    }
    fly.want = floor; fly.under = under; cam.ground = height(8 * LOOK * 4);
  }

  // Towers are too tall to dodge at the last moment, so over a dense city the floor follows most of
  // ---- monuments the shader builds itself. The probe does not see them (the Eiffel Tower is taller than it
  // looks ahead, and two of them can be flown through), so the game keeps the rocket clear of them here.
  // Each has an outline, top(a, b), in its own frame: a along ax, b across it. Met from above, the rocket is
  // carried over it like any roof, from further off. One with a gate can be flown through: aimed at the gate
  // from below the glide slope that ends there, the rocket is bound for it instead. The monument no longer
  // lifts it, the air above narrows to the arch, which is its ceiling inside, and the walls ease it inward.
  const MARKS = {
    tower: {ax: [Math.SQRT1_2, Math.SQRT1_2], both: true,   // the Eiffel Tower: a tent 330 m high, open between its legs both ways
      top: (a, b) => { const r = Math.max(Math.abs(a), Math.abs(b)); return r < 65 ? Math.min(-80 * Math.log(Math.max(r - 6.5, .01) / 59), 332) : -1e9; },
      gate: {lane: 32, zone: 520, glide: m => 42 + .25 * Math.max(m - 48, 0), keep: 19, wide: 22, ease: 80, inside: 48,
        cap: (s, m) => 13 + Math.sqrt(Math.max(784 - s * s, 0)) + .5 * Math.max(m - 40, 0)}},
    arch: {ax: [.4335, -.9012],                              // the Arc de Triomphe: a block 50 m high, the great arch through it
      top: (a, b) => Math.abs(a) < 25.5 && Math.abs(b) < 14 ? 51 : -1e9,
      gate: {lane: 9, zone: 320, glide: m => 24 + .25 * Math.max(m - 14, 0), keep: 3.2, wide: 3.2, ease: 70, inside: 16,
        cap: (s, m) => 19.3 + Math.sqrt(Math.max(53.4 - s * s, 0)) + .4 * Math.max(m - 12, 0)}},
    glass: {ax: [.9348, .3551],                            // the Louvre's pyramid, and the three small ones north, east and south of it
      top: (a, b) => {
        const m = Math.max(Math.abs(a), Math.abs(b));
        if (m < 18.5) return 22 * (1 - m / 18.5) + 1.5;
        for (const [ca, cb] of [[45.9, 0], [0, 46.2], [0, -46.2]]) if (Math.abs(a - ca) + Math.abs(b - cb) < 6.5) return 6;
        return -1e9;
      }},
    church: {ax: [.905, .426],                             // Notre-Dame: one level clear of the towers, and the spire's cone above it
      top: (a, b) => a > -68 && a < 73 && Math.abs(b) < 28 ? Math.max(72, 100 - 2.8 * Math.hypot(a - 6, b)) : -1e9}
  };
  function clearOf(t, k, dt) {
    if (t.base === undefined) { const o = World.sample(t.x, t.z, {}); if (!o.known) return; t.base = Math.max(o.elev > 0 ? o.elev * o.elev / (o.elev + 5) : 0, 0); t.floor = -1e9; }
    const [ux, uz] = k.ax, g = k.gate, frame = (x, z) => [(x - t.x) * ux + (z - t.z) * uz, (x - t.x) * uz - (z - t.z) * ux];
    let [a, b] = frame(fly.x, fly.z);
    if (Math.hypot(a, b) > 760) { t.bound = false; t.floor = -1e9; return; }
    const across = () => k.both ? Math.min(Math.abs(a), Math.abs(b)) : Math.abs(a), m = k.both ? Math.max(Math.abs(a), Math.abs(b)) : Math.abs(b);   // off the line through the gate · along it
    if (!g || across() > g.lane || m > g.zone) t.bound = false; else if (fly.y - t.base < g.glide(m)) t.bound = true;
    if (!t.bound) {
      let want = -1e9;
      for (let d = 0; d <= 480; d += 1) {                                    // every metre, so the answer does not come in steps
        const ang = fly.heading - fly.turn * TURN * d / (2 * fly.speed), fx = Math.sin(ang), fz = Math.cos(ang);
        for (let side = -1; side <= 1; side++) {
          const w = side * (5 + .04 * d), [p, q] = frame(fly.x + fx * d - fz * w, fly.z + fz * d + fx * w);
          want = Math.max(want, t.base + k.top(p, q) + CLEARANCE - .9 * SPEED / fly.speed * Math.max(d - 5, 0));
        }
      }
      const from = Math.max(t.floor, Math.min(fly.y, want));               // a steady climb, never a leap
      t.floor = want < from ? Math.max(want, t.floor - .6 * fly.speed * dt) : from + Math.min(want - from, 1.5 * fly.speed * dt);   // and let go as steadily
      if (fly.y < t.floor) { fly.y += (t.floor - fly.y) * ease(25, dt); fly.climb = Math.max(fly.climb, 0); }
      return;
    }
    t.floor = -1e9;
    if (m < g.ease && across() > g.keep) {                                 // towards a wall or a leg: eased back into the passage
      const e = ease(m < g.inside ? 8 : 3, dt);
      if (k.both && Math.abs(b) < Math.abs(a)) b += (Math.sign(b) * g.keep - b) * e; else a += (Math.sign(a) * g.keep - a) * e;
      fly.x = t.x + a * ux + b * uz; fly.z = t.z + a * uz - b * ux;
    }
    let cap = t.base + g.cap(Math.min(across(), m < g.inside ? 99 : g.wide), m);
    if (m > g.inside) cap = Math.max(cap, fly.floor + .5);                 // a roof on the way in still comes first
    if (fly.y > cap) { fly.y += (cap - fly.y) * ease(m < g.inside ? 25 : 6, dt); fly.climb = Math.min(fly.climb, 0); }
  }
  // the skyline, read from the climate atlas along the curve being flown. The probe handles the rest.
  const spot = {}, towers = u => { const c = sstep(.75, 1, u); return 9 + 31 * sstep(.5, .75, u) + 170 * c * c; };
  function skyline() {
    let top = -1e9;
    for (const d of [0, 50, 110, 180, 260]) for (const side of d ? [-.35, 0, .35] : [0]) {
      const a = fly.heading - fly.turn * TURN * d / (2 * fly.speed) + side;
      World.sample(fly.x + Math.sin(a) * d, fly.z + Math.cos(a) * d, spot);
      if (spot.urban > .5) top = Math.max(top, spot.elev + .72 * towers(spot.urban) + 10 - .5 * d);
    }
    return top;
  }

  // ---- what the air carries past the camera: snow where it is cold and rain under a storm. (The shader
  // can also draw petals, pollen, leaves, sand, spray and fireflies; those are left switched off.)
  const specks = new Float32Array(8), carried = [0, 0, 0], WIND = [.8944272, .4472136], flock = [100, 0, 0];
  const FALL = [1.4, 9, .35, -.05, .9, .1, -.4, 0], BLOW = [3, 2, 2.5, 1.5, 3, 11, 6, .3];   // metres a second downward and downwind
  function carry(dt, air) {
    const cold = sstep(.3, .15, here.T), cloud = air.weather[1];
    const want = [cold * (.3 + .4 * cloud + .5 * air.rain), .9 * air.rain * (1 - cold), 0, 0, 0, 0, 0, 0];
    let sum = 0, fall = 0, blow = 0;
    for (let i = 0; i < 8; i++) { specks[i] += (want[i] - specks[i]) * ease(.6, dt); sum += specks[i]; fall += specks[i] * FALL[i]; blow += specks[i] * BLOW[i]; }
    if (sum > 1e-4) { fall /= sum; blow /= sum; }
    const v = [WIND[0] * blow, -fall, WIND[1] * blow];
    for (let i = 0; i < 3; i++) carried[i] = (carried[i] + v[i] * dt) % 512;
    return v;
  }

  // ---- storms: rain falls where the broadest swell of the cloud cover peaks (the shader draws the
  // same field), and lightning strikes somewhere in it every few seconds
  const lattice = (ix, iz) => { let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 8) * 5.9604645e-8; };
  function stormAt(x, z) {
    const X = (x - time * 10 * WIND[0]) / 4096, Z = (z - time * 10 * WIND[1]) / 4096, ix = Math.floor(X), iz = Math.floor(Z);
    const q = f => f * f * f * (f * (f * 6 - 15) + 10), u = q(X - ix), v = q(Z - iz);
    const a = lattice(ix, iz), b = lattice(ix + 1, iz), c = lattice(ix, iz + 1), d = lattice(ix + 1, iz + 1);
    return sstep(.6, .78, a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
  }
  // Storms come in spells, at random: minutes of fair weather, then a few minutes in which the swells brew
  // into storms, building and clearing over half a minute. About half of the spells bring a rainbow.
  const spell = {on: 0, wait: 120 + 360 * Math.random(), left: 0, bow: 0};
  function brewing(dt) {
    if (spell.left > 0) { if ((spell.left -= dt) <= 0) spell.wait = 300 + 480 * Math.random(); }
    else if ((spell.wait -= dt) <= 0) { spell.left = 100 + 130 * Math.random(); spell.bow = Math.random() < .5 ? 1 : 0; }
    spell.on = clamp(spell.on + (spell.left > 0 ? dt : -dt) / 30, 0, 1);
    return spell.on * spell.on * (3 - 2 * spell.on);
  }
  const strike = {x: 0, z: 0, seed: 0, age: 9, wait: 2}, bolt = [0, 0, 0];
  function lightning(dt, stormy, ox, oz) {
    strike.age += dt;
    if ((strike.wait -= dt) < 0 && stormy > .05) {
      strike.wait = .5;                                                   // nothing found: look again shortly
      for (let i = 0; i < 8; i++) {                                        // mostly ahead, where it will be seen
        const a = cam.heading + cam.yaw + (Math.random() - .5) * (i < 5 ? 1.6 : 6.28), r = 350 + 3200 * Math.sqrt(Math.random());
        const x = fly.x + Math.sin(a) * r, z = fly.z + Math.cos(a) * r;
        if (stormy * stormAt(x, z) > .45) { strike.x = x; strike.z = z; strike.seed = Math.random() * 90; strike.age = 0; strike.wait = 1.5 + 7 * Math.random(); play('thunder', r); break; }
      }
    }
    const t = strike.age;                                                  // a stroke and two fainter return strokes
    bolt[0] = strike.x - ox; bolt[1] = strike.z - oz; bolt[2] = strike.seed;
    return t > 1 ? 0 : Math.exp(-11 * t) + (t > .14 ? .75 * Math.exp(-15 * (t - .14)) : 0) + (t > .3 ? .5 * Math.exp(-12 * (t - .3)) : 0);
  }

  // ---- Rufus's face and tail: he blinks every few seconds, and his tongue comes out for a while and goes
  // back in. Boosting excites him: the tongue hangs right out and the tail wags twice as fast.
  const face = {blink: 0, wink: 3, lick: 1, out: 1, swap: 4, wag: 0, glad: 0, dive: 0, bark: 0, howl: 0, song: 2, snack: 0, look: 0}; let soaked = 0;
  function expression(dt) {
    if ((face.wink -= dt) < -.17) face.wink = Math.random() < .2 ? .14 : 1.5 + 4.5 * Math.random();   // now and then twice in a row
    const t = -face.wink;
    face.blink = t < 0 ? 0 : t < .05 ? t / .05 : t < .09 ? 1 : Math.max(0, 1 - (t - .09) / .08);
    if ((face.swap -= dt) < 0) { face.out = 1 - face.out; face.swap = face.out ? 3 + 7 * Math.random() : .8 + 2.2 * Math.random(); }
    face.lick += ((face.howl > 0 ? 0 : face.snack > 0 ? 1.2 : fly.boost > .3 ? 1.35 : face.out) - face.lick) * ease(9, dt);
    face.glad = Math.max(0, face.glad - dt);
    face.wag = (face.wag + dt * 10 * (1 + fly.boost + (face.glad > 0 ? 1.2 : 0))) % (2000 * Math.PI);
    // his ears go flat in a dive, he sings along to a storm, barks when he is pleased and looks at whatever is worth it
    face.dive += (clamp(-fly.vy / 40, 0, 1) - face.dive) * ease(5, dt);
    face.bark = Math.max(0, face.bark - dt); face.snack = Math.max(0, face.snack - dt);
    if (face.howl > 0) face.howl -= dt; else if (soaked > .45 && (face.song -= dt) < 0) { face.howl = 2.5; face.song = 13 + 14 * Math.random(); play('howl'); }
    face.look += (Sights.gaze() * (face.howl > 0 || trick ? 0 : 1) - face.look) * ease(3, dt);
    const b = face.bark, h = clamp(Math.min(face.howl, 2.5 - face.howl) * 4, 0, 1), jaw = Math.max(b > 0 ? Math.max(0, Math.sin(b * Math.PI / .23)) : 0, face.snack > 0 ? .7 * Math.abs(Math.sin(face.snack * 16)) : 0);
    mood[0] = face.dive; mood[1] = face.howl > 0 ? h : 0; mood[2] = jaw; mood[3] = face.look;
  }
  const mood = [0, 0, 0, 0];
  function praise() { face.glad = 2.5; if (face.bark <= 0 && face.howl <= 0) { face.bark = .46; play('bark'); } }

  // ---- tricks: Q and E roll him right over, R takes him round a loop. They are drawn on top of the flight, which
  // carries on underneath, so a trick never flies him into anything.
  let trick = null;
  function perform(kind) {
    if (trick || paused || photo) return;
    trick = {kind, t: 0, long: kind === 'loop' ? 2.1 : 1.05}; play('whoosh'); face.glad = 2;
  }

  // ---- the photo button: P stops the world, draws the view again and again at full detail until it is as good as it
  // gets, and saves it. The view can still be turned, and P takes another; any flight key goes on from there.
  let photo = null;
  function snapshot() {
    if (paused && !photo || Sights.reading) return;
    photo = {left: 22, taken: false, scale: photo ? photo.scale : scale}; keys.clear(); play('click');
    document.body.classList.add('still'); $('caption').textContent = 'Developing…';
  }
  function carryOn() { if (!photo) return; scale = photo.scale; photo = null; last = performance.now(); document.body.classList.remove('still'); }
  function develop() {
    scale = photo.left > 0 ? 1 : .7; tick(1e-6);
    if (photo.left <= 0 || --photo.left > 0) return;
    const copy = document.createElement('canvas'); copy.width = canvas.width; copy.height = canvas.height; copy.getContext('2d').drawImage(canvas, 0, 0);
    copy.toBlob(blob => { const a = document.createElement('a'), at = new Date(), two = n => String(n).padStart(2, '0'); a.href = URL.createObjectURL(blob); a.download = `rufus-${Places.here}-${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}.jpg`; if (!force.keep) a.click(); lastPhoto = blob; setTimeout(() => URL.revokeObjectURL(a.href), 20000); }, 'image/jpeg', .94);
    photo.taken = true; document.body.classList.remove('flash'); void document.body.offsetWidth; document.body.classList.add('flash'); $('caption').textContent = 'Photo saved · drag to look round, P for another, any flight key to carry on';
  }
  let lastPhoto = null;

  // The height of the ground at a point, as the shader draws it: the climate atlas and the fine relief laid over it.
  // null where the atlas does not reach.
  const relief = (x, z) => {
    let X = x / 2048, Z = z / 2048, dx = 0, dz = 0, a = 0, b = 1;
    for (let k = 0; k < 9; k++) {
      const ix = Math.floor(X), iz = Math.floor(Z), f = X - ix, g = Z - iz, q = t => t * t * t * (t * (t * 6 - 15) + 10), e = t => 30 * t * t * (t * (t - 2) + 1), u = q(f), v = q(g), A = lattice(ix, iz), B = lattice(ix + 1, iz), C = lattice(ix, iz + 1), D = lattice(ix + 1, iz + 1), m = A - B - C + D;
      dx += e(f) * (B - A + m * v); dz += e(g) * (C - A + m * u);
      a += b * (A + (B - A) * u + (C - A) * v + m * u * v) / (1 + dx * dx + dz * dz); b *= .42;
      [X, Z] = [2 * X + Z + .37, 2 * Z - X + .71];
    }
    return a;
  };
  function ground(x, z, bare) { // bare: without the dunes, which lie down round a landmark
    if (!atlas.ready) return null;
    const u = (x - atlas.x) / TEXEL + ATLAS / 2 - .5, v = (z - atlas.z) / TEXEL + ATLAS / 2 - .5, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
    if (i < 0 || j < 0 || i >= ATLAS - 1 || j >= ATLAS - 1) return null;
    const at = (buf, c) => { const k = (j * ATLAS + i) * 4 + c, r = ATLAS * 4; return (buf[k] * (1 - f) + buf[k + 4] * f) * (1 - g) + (buf[k + r] * (1 - f) + buf[k + r + 4] * f) * g; };
    const h = at(atlas.a, 0) + at(atlas.a, 1) * 900 * (relief(x, z) - .42), s = h > 0 ? h * h / (h + 5) : 0;
    if (h < -300) return null;                                            // the real world's heights have not arrived here yet
    if (bare || at(atlas.b, 0) < .01) return s;
    const swell = (X, Z) => { const ix = Math.floor(X), iz = Math.floor(Z), q = t => t * t * t * (t * (t * 6 - 15) + 10), u = q(X - ix), v = q(Z - iz); return 1 - Math.abs(2 * ((lattice(ix, iz) * (1 - u) + lattice(ix + 1, iz) * u) * (1 - v) + (lattice(ix, iz + 1) * (1 - u) + lattice(ix + 1, iz + 1) * u) * v) - 1); };
    return s + at(atlas.b, 0) * (15 * swell(x / 128, z / 512) ** 2 + 2.2 * swell(x / 32, z / 128));
  }

  // ---- heads-up display
  let shown = '', pending = '', pendingFor = 0, hudAt = 0;
  function hud(dt) {
    const key = World.biome(here);
    if (key !== pending) { pending = key; pendingFor = 0; }
    pendingFor += dt;
    if (pending !== shown && (pendingFor > 2 || !shown)) {
      shown = pending;
      const label = $('biome');
      label.classList.remove('in'); void label.offsetWidth;
      label.textContent = World.names[shown]; label.classList.add('in');
    }
    if ((hudAt += dt) > .25) { hudAt = 0; $('alt').textContent = 'Altitude ' + Math.round(fly.y) + ' m · ' + Math.round(fly.speed * 3.6) + ' km/h'; }
  }

  // ---- resolution governor: the scene is drawn at whatever share of the screen's pixels keeps the
  // GPU busy for about three quarters of each frame (the browser needs the rest to put the page on screen); the temporal pipeline turns that into a full-size
  // picture. A lightly loaded GPU slows its own clock until it looks about 70% busy anyway, so a
  // reading in that band says only "not too much": the scene is then nudged up until the reading
  // climbs. Frames that arrive late overrule the timer, and the size that caused them is avoided for a while.
  let scale = .4, interval = 1 / 60, heat = 0, settle = 0, late = 0, cap = 1, holdOff = 0, calm = 0, warm = 4;
  function govern(dt) {
    if (dt > .25) { late = 0; cap = 1; return; }                        // a stall (the window was hidden), not a slow frame
    if ((warm -= dt) > 0) return;                                       // the first frames wait on shaders and the atlas
    late += ((dt > interval * 1.45 ? 1 : 0) - late) * .04;
    settle += dt; holdOff -= dt; calm += dt; cap = Math.min(1, cap + dt * .004);
    const ms = engine.gpuTime();
    if (ms !== null && settle > .15) heat += (ms - heat) * (heat ? .12 : 1);   // the frames right after a change of size pay for new buffers
    if (settle < .5) return;
    const busy = heat / (1000 * interval);                              // share of the frame the GPU spends drawing
    let next = scale;
    if (late > .1) { next = scale * .9; cap = next; late = 0; holdOff = 3; }
    else if (heat && busy > .84) { next = scale * Math.max(.75, Math.sqrt(.76 / busy)); holdOff = 1.5; }
    else if (holdOff <= 0 && (!heat || busy < .64)) next = Math.min(scale * Math.min(1.06, Math.sqrt(.74 / Math.max(busy, .1))), cap);
    else if (holdOff <= 0 && busy < .76 && calm > (busy < .71 ? 1.5 : 5)) next = Math.min(scale * 1.03, cap);
    next = clamp(next, .22, 1);
    if (next !== scale) { heat *= (next / scale) ** 2; scale = next; settle = 0; calm = 0; }
  }

  // Fast displays are paced down to about 60 frames a second: the pixels are worth more than the extra frames.
  const beats = []; let every = 1, beat = 0, lastBeat = 0;
  function pace(now) {
    const gap = (now - lastBeat) / 1000; lastBeat = now;
    if (gap > .002 && gap < .05) beats.push(gap);
    if (beats.length >= 48) {
      const refresh = beats.sort((a, b) => a - b)[8]; beats.length = 0;
      every = Math.max(1, Math.round(.0155 / refresh)); interval = refresh * every;
    }
    return ++beat % every === 0;
  }

  const NOCITY = [0, 0, 0, 0], originK = new Int32Array(2), flag = [new Int32Array([0]), new Int32Array([1])], riderRot = new Float32Array(9);
  let drawn = 0, swing = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!pace(now)) return;
    const elapsed = (now - last) / 1000 || .016; last = now;
    if (paused) return;
    if (photo) return develop();
    tick(Math.min(.05, elapsed));
    if (++frames === 120) stage = 'running'; else if (frames === 900 && recall()) note(null);   // a settled run clears an old reset
    if (drawn >= 0 && ++drawn >= 8 && performance.now() > 3200) { drawn = -1; document.body.classList.add('ready'); }   // the picture has settled and Rufus is aboard: lift the loading screen
    govern(elapsed);
  }
  function tick(dt) {
    time += dt; tod = (tod + dt / DAY) % 1;

    // flight: W pushes the nose down and S pulls it up, A/D bank and turn; the floor rises ahead of obstacles
    const key = (...codes) => codes.some(c => keys.has(c)) ? 1 : 0;
    fly.turn += (key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft') - fly.turn) * ease(5.5, dt);
    let want = (key('KeyS', 'ArrowDown') - key('KeyW', 'ArrowUp')) * CLIMB * (1 + .5 * fly.boost);
    if (want > 0) want *= clamp((CEILING - fly.y) / 80, 0, 1);
    fly.climb += (want - fly.climb) * ease(4.5, dt);
    fly.heading -= fly.turn * TURN * dt;
    const before = fly.y;
    fly.y += fly.climb * dt;
    // The samples ahead are metres apart, so a wall's answer climbs in steps as it nears. The floor itself
    // rises steadily, a little faster than the slope the steps follow and never far behind them.
    fly.floor = fly.want < fly.floor ? fly.want : Math.max(fly.floor + Math.min(fly.want - fly.floor, fly.speed * dt), fly.want - 12);
    const floor = Math.max(fly.floor, skyline());
    if (fly.y < floor) { fly.y += (floor - fly.y) * ease(25, dt); fly.climb = Math.max(fly.climb, 0); }
    fly.y = Math.max(Math.min(fly.y, CEILING), fly.under + 2.5);
    if (World.city) for (const key in MARKS) if (World.city[key]) clearOf(World.city[key], MARKS[key], dt);
    if (dt > 1e-4) Sights.steer(dt);
    fly.vy += ((fly.y - before) / dt - fly.vy) * ease(4, dt);
    // boost: Space opens the throttle for as long as it is held
    const burning = keys.has('Space');
    fly.boost += ((burning ? 1 : 0) - fly.boost) * ease(burning ? 3 : 1.6, dt);
    fly.speed = SPEED * (1 + BOOST * fly.boost);
    fly.x += Math.sin(fly.heading) * fly.speed * dt; fly.z += Math.cos(fly.heading) * fly.speed * dt;

    // floating origin and rider frame (L left, U up, F forward)
    originK[0] = Math.round(fly.x / ORIGIN); originK[1] = Math.round(fly.z / ORIGIN);
    const ox = originK[0] * ORIGIN, oz = originK[1] * ORIGIN;
    let pitch = Math.atan2(fly.vy, fly.speed), roll = fly.turn * .85 + .03 * Math.sin(time * 1.3), up0 = 0, on0 = 0;
    if (trick) {
      const u = (trick.t += dt) / trick.long, a = 2 * Math.PI * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI) * .55);   // starts and ends gently
      if (u >= 1) trick = null; else if (trick.kind === 'loop') { pitch += a; up0 = 19 * (1 - Math.cos(a)); on0 = 19 * Math.sin(a); } else roll += trick.kind === 'left' ? -a : a;
    }
    const F = [Math.sin(fly.heading) * Math.cos(pitch), Math.sin(pitch), Math.cos(fly.heading) * Math.cos(pitch)];
    const L0 = [Math.cos(fly.heading), 0, -Math.sin(fly.heading)], U0 = cross(F, L0);
    const L = L0.map((v, i) => v * Math.cos(roll) + U0[i] * Math.sin(roll)), U = U0.map((v, i) => v * Math.cos(roll) - L0[i] * Math.sin(roll));
    riderRot.set([...L, ...U, ...F]);
    const rider = [fly.x - ox + on0 * Math.sin(fly.heading), fly.y + .12 * Math.sin(time * .9) + up0, fly.z - oz + on0 * Math.cos(fly.heading)];
    const at = (l, u, f) => rider.map((v, i) => v + L[i] * l + U[i] * u + F[i] * f);

    // camera: orbit the rider, or ride along at the dog's eye
    cam.heading += Math.atan2(Math.sin(fly.heading - cam.heading), Math.cos(fly.heading - cam.heading)) * ease(3.5, dt);
    let eye, target, up = [0, 1, 0];
    if (cam.first) {
      const cp = Math.cos(cam.lookPitch), d = [Math.sin(cam.lookYaw) * cp, Math.sin(cam.lookPitch), Math.cos(cam.lookYaw) * cp];
      eye = at(0, 1.1, .16);
      target = eye.map((v, i) => v + L[i] * d[0] + U[i] * d[1] + F[i] * d[2]);
      up = unit([U[0] * .75, U[1] * .75 + .25, U[2] * .75]);
    } else {
      const a = cam.heading + cam.yaw, cp = Math.cos(cam.pitch);
      target = [rider[0], rider[1] + .55, rider[2]];
      swing += ((trick && trick.kind === 'loop' ? 1 : 0) - swing) * ease(4, dt);
      const dist = cam.dist * (1 + .16 * fly.boost + .55 * swing);                      // the rocket pulls away from the camera under boost
      eye = [target[0] - Math.sin(a) * cp * dist, target[1] + Math.sin(cam.pitch) * dist, target[2] - Math.cos(a) * cp * dist];
      eye[1] = Math.max(eye[1], cam.ground + 1.5, 1);
    }


    bakeAtlas(4);
    World.sample(fly.x, fly.z, here);
    const air = atmosphere(tod, here);
    if (force.cloud !== undefined) air.weather[1] = force.cloud;
    if (force.mist !== undefined) air.weather[3] = force.mist;
    const brew = brewing(dt), stormy = force.storm !== undefined ? force.storm : sstep(.2, .5, air.weather[1]) * brew;
    air.rain = stormy * stormAt(fly.x, fly.z);
    const flash = lightning(dt, stormy, ox, oz);
    const wafted = carry(dt, air);
    soaked = air.rain;
    if (dt > 1e-4) { expression(dt); Sights.update(dt, air); }
    // birds keep near the rocket's height, well clear of the ground, and stay down at night, in the cold and in the rain
    const ground = Math.max(here.elev, 0), roost = clamp(fly.y - 45, ground + 45, ground + 320);
    flock[0] += (roost - flock[0]) * (Math.abs(roost - flock[0]) > 250 ? 1 : ease(.25, dt));
    flock[1] = .35 * (1 - air.weather[0]) * (1 - .6 * sstep(.3, .15, here.T)) * (1 - .6 * here.desert) * (1 - air.rain);
    flock[2] = .1 + .8 * (1 - sstep(-.02, .03, here.s));                 // gulls over the sea
    const past = [Math.sin(fly.heading) * fly.speed, fly.vy, Math.cos(fly.heading) * fly.speed].map((v, i) => (wafted[i] - v) * .0125);   // a speck's travel past the camera in most of a frame, so its streaks join up from one frame to the next
    const town = World.city;                                               // a surveyed city, once its maps have arrived
    if (town && !town.shown) town.shown = engine.image('cityMap', 3, town.map, true) && engine.image('cityTop', 11, town.top, false) && (!town.land || engine.image('cityLand', 12, town.land, true)) ? 1 : -1;
    const on = town && town.shown > 0, site = t => on && t && t.base !== undefined ? [t.x - ox, t.z - oz, t.base, 1] : NOCITY;
    const shared = {originK, macro: [atlas.x - ox, atlas.z - oz, 1 / (ATLAS * TEXEL)], city: on ? [town.x - ox, town.z - oz, town.perMetre, town.coast ? 2 : town.land ? 1 : 0] : NOCITY,
      glade: Sights.glade(ox, oz), cityLook: on ? town.look || 0 : 0, eiffelSite: site(on && town.tower), arcSite: site(on && town.arch), notreSite: site(on && town.church), glassSite: site(on && town.glass)};
    const going = fly.heading + Math.atan2(Sights.slide, fly.speed);      // look where he is really going, when he slides round something
    engine.probe(LOOK, 9, {...shared, probe: flag[1], probeP: [fly.x - ox, fly.z - oz, Math.sin(going), Math.cos(going)],
      probeK: -fly.turn * TURN / (2 * fly.speed), probeC: [eye[0], eye[2]]}, onProbe);
    engine.draw({eye, target, up, zoom: 1.9 - .34 * fly.boost, origin: [ox, oz], mover: {pos: rider, rot: riderRot}, props: Sights.props(ox, oz, eye), shutter: .3 + .45 * fly.boost},
      air, time, scale, {...shared, probe: flag[0], sunColor: air.sunColor, weather: air.weather,
        riderPos: rider, riderRot, fpv: cam.first ? 1 : 0, boost: fly.boost, stormy, rainbow: force.storm !== undefined ? 1 : spell.bow, bolt, flash, blink: face.blink, lick: face.lick, wag: face.wag, mood,
        flurry: specks.subarray(0, 4), flurry2: specks.subarray(4), drift: carried, streak: past, bend: -fly.turn * TURN / (2 * fly.speed), flock});
    Sights.shoot(canvas);
    hud(dt);
    engineSound();
  }

  // What became of the graphics context. A browser that resets its graphics process (a driver that hangs on the
  // world shader, say) then refuses the site a context, and all the page is told is "no": so the reset is noted
  // where the next load can find it, and a refusal says what led to it.
  const RESET = 'rufus-graphics-reset', began = performance.now(), secs = ms => (ms / 1000).toFixed(1) + ' s';
  let stage = 'compiling its shaders', frames = 0, refusal = '', turnedAway = false;
  const recall = () => { try { const was = JSON.parse(localStorage.getItem(RESET)); return was && Date.now() - was.when < 432e5 ? was : null; } catch (e) { return null; } };
  const note = was => { try { was ? localStorage.setItem(RESET, JSON.stringify(was)) : localStorage.removeItem(RESET); } catch (e) {} };
  const early = was => was.stage !== 'running';
  const blame = 'A reset this early usually means the game\'s shader is too much for this graphics driver, rather than anything in your settings: please send this message to whoever shared the game.';
  function machine() {                                                   // what this browser will say about its graphics without a WebGL 2 context
    const probe = document.createElement('canvas'), one = probe.getContext('webgl'), ext = one && one.getExtension('WEBGL_debug_renderer_info');
    return 'WebGL 1: ' + (one ? 'available · ' + one.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : one.RENDERER) : 'refused too') + '\n' + navigator.userAgent;
  }
  function refused() {
    const was = recall(), ago = was && Math.max(1, Math.round((Date.now() - was.when) / 6e4));
    return ['The browser would not give this page a WebGL 2 context, so the game cannot draw.',
      'The browser\'s reason: ' + (refusal || 'none given'),
      was ? `${ago < 2 ? 'A moment' : ago < 90 ? ago + ' minutes' : Math.round(ago / 60) + ' hours'} ago the browser reset its graphics process ${secs(was.after)} after this page opened, while the game was ${was.stage}${was.count > 1 ? ' (' + was.count + ' times running)' : ''}. Browsers block WebGL for a site after that, until they are restarted.${early(was) ? ' ' + blame : ''}`
        : 'If WebGL 2 works on other sites in this browser, it has most likely been blocked for this one after a graphics reset: restart the browser and load the page again. If it works nowhere, hardware acceleration is off or the graphics driver is blocked (chrome://gpu or about:support says which).',
      machine()].join('\n\n');
  }
  const lost = was => [`The browser reset its graphics process ${secs(was.after)} after the page opened, while the game was ${was.stage}, and the game lost its WebGL context.`,
    was.count > 2 ? 'That is ' + was.count + ' times running, so the game has stopped retrying.' : 'The game starts again if the browser gives the context back.',
    early(was) ? blame : '', machine()].filter(Boolean).join('\n\n');
  const report = text => { $('error').textContent = text; document.body.classList.add('ready'); };

  function launch() {
    try {
      const t0 = performance.now();
      engine = Merlin.renderer(canvas, rocketPup(), {shader: MerlinWorldShader, effects: MerlinWorldEffects, props: MerlinProps, temporal: true});
      const gl = canvas.getContext('webgl2'), ext = gl.getExtension('WEBGL_debug_renderer_info');
      console.info(`Rufus on a Rocket: shaders ready in ${Math.round(performance.now() - t0)} ms on ${gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)}`);
      stage = 'drawing its first frames';
      atlas.ready = false; atlas.job = null;
      bakeAtlas(Infinity);
      Sights.start({engine, fly, cam, canvas, ground, praise, sound: play, eat(n) { face.snack = .4; face.glad = 1.2; play('crunch', n); }, hold(on) { paused = on; keys.clear(); last = performance.now(); if (sound) sound.ctx[on ? 'suspend' : 'resume'](); }});
      requestAnimationFrame(frame);
    } catch (error) {
      turnedAway = error.code === 'nocontext';
      report(turnedAway ? refused() : error.code === 'lost' ? lost({after: performance.now() - began, stage, count: 1}) : error.message);
    }
  }
  canvas.addEventListener('webglcontextcreationerror', e => { refusal = e.statusMessage || ''; if (turnedAway) report(refused()); });
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    const was = recall(), now = {when: Date.now(), after: performance.now() - began, stage, count: (was && Date.now() - was.when < 6e5 ? was.count : 0) + 1};
    note(now); report(lost(now));
  });
  canvas.addEventListener('webglcontextrestored', () => { const was = recall(); if (!was || was.count < 3) location.reload(); });
  requestAnimationFrame(() => requestAnimationFrame(launch));           // let the loading screen reach the display before the shaders compile

  // Console handle for exploring: RocketPup.go('city'), RocketPup.time(.7), RocketPup.fly.y = 300
  window.RocketPup = {
    fly, cam, specks, mood, ground, perform, snapshot, carryOn, praise, get photo() { return photo; }, get lastPhoto() { return lastPhoto; }, develop, get trick() { return trick; }, force, strike, spell, stormAt, face, get sound() { return sound; }, biomes: Object.keys(World.names),
    go(biome) { const p = World.find(biome, fly.x, fly.z); if (p) { fly.x = p.x; fly.z = p.z; fly.floor = fly.want = fly.under = -1e9; } return p; },
    time(t) { if (t !== undefined) tod = t; return tod; },
    pause(on = !paused) { paused = on; if (sound) sound.ctx[on ? 'suspend' : 'resume'](); return paused; },
    // Advance n frames by hand and report the average GPU milliseconds per frame; adapt lets the resolution governor run.
    step(n = 1, dt = 1 / 60, adapt = false) {
      const gl = canvas.getContext('webgl2'), t0 = performance.now();
      for (let i = 0; i < n; i++) { tick(dt); if (adapt) govern(interval); }
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));   // wait for the GPU
      return (performance.now() - t0) / n;
    },
    get scale() { return scale; }, set scale(v) { scale = v; },
    get clock() { return time; }, get flock() { return flock; },
    get gpu() { return {ms: heat, frame: 1000 * interval, every, late, cap}; }   // what the governor is working from
  };
})();
