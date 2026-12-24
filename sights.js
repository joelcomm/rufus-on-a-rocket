// Things to see and do: landmarks to find, balloons, the blimp, birds and trails of treats in the sky, and the
// postcards they earn. The game (game.js) calls update() once a frame, draws what props() returns and asks steer()
// to keep the rocket off the models. Nothing here can be lost, and nothing is counted but postcards.
const Sights = (() => {
  const TAU = 2 * Math.PI, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ease = (rate, dt) => 1 - Math.exp(-rate * dt), place = Places.all[Places.here] || {sites: {}, cards: []}, invented = Places.here === 'invented';
  const hash = (x, z, s) => { let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(s + 11, 1442695041)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 8) / 16777216; };
  let game, meshes = new Map(), time = 0;
  const mesh = name => { if (!meshes.has(name)) { const m = MerlinProps.build(name); meshes.set(name, {...m, gpu: game.engine.mesh(m)}); } return meshes.get(name); };
  const turned = (yaw, size = 1, pitch = 0, roll = 0) => { // columns: where x, y and z go
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll), t = (a, b, c) => { const a1 = a * cr - b * sr, b1 = a * sr + b * cr, b2 = b1 * cp + c * sp, c2 = c * cp - b1 * sp; return [(a1 * cy + c2 * sy) * size, b2 * size, (c2 * cy - a1 * sy) * size]; };
    return new Float32Array([...t(1, 0, 0), ...t(0, 1, 0), ...t(0, 0, 1)]);
  };

  // ---- the album: which postcards have been earned, each with the picture taken at that moment
  const SHELF = 'rufus-postcards', album = (() => { try { return JSON.parse(localStorage.getItem(SHELF)) || {}; } catch (e) { return {}; } })();
  const keep = () => {
    try { for (const [k, c] of Object.entries(JSON.parse(localStorage.getItem(SHELF)) || {})) if (!album[k]) album[k] = c; } catch (e) {}   // cards earned in another tab meanwhile
    for (;;) { try { localStorage.setItem(SHELF, JSON.stringify(album)); return; } catch (e) { const old = Object.values(album).find(c => c.photo); if (!old) return; delete old.photo; } }
  };   // out of room: the oldest pictures go, never the cards
  let earned = null;
  const key = card => Places.here + '/' + card.id;
  function stamp(card) {
    if (album[key(card)] || earned) return;
    earned = card;                                                        // the picture is taken once this frame is drawn
  }

  // ---- landmarks. In the real places they stand where they stand; the invented world hides one in most squares of its map.
  const sites = [], SQUARE = 3600, squares = new Map();
  const CLEAR = {castle: 72, pagoda: 32, stones: 50, arch: 70, pyramids: 330, pyramid: 130, sphinx: 45, statue: 42, windmill: 24, lighthouse: 28, watchtower: 30, church: 26, palace: 74, liberty: 60, coit: 20};   // kept free of trees and houses
  function site(name, model, x, z, o = {}) {
    const m = mesh(model), yaw = o.yaw || 0, s = {name, model, x, z, yaw, size: o.size || 1, y: o.y, tintA: o.tintA, m, rot: turned(yaw, o.size), clear: o.clear || (CLEAR[model] || 0) * (o.size || 1), reach: m.radius * (o.size || 1), raze: o.raze};
    sites.push(s); return s;
  }
  const KIND = {
    coast: ['lighthouse', 'lighthouse'], islands: ['lighthouse', 'lighthouse'], countryside: ['windmill', 'windmill'], grassland: ['castle', 'castle'], meadow: ['stones', 'stones'], forest: ['pagoda', 'pagoda'],
    desert: ['redarch', 'arch', [.56, .23, .11]], winter: ['icearch', 'arch', [.62, .74, .85]], peaks: ['icearch', 'arch', [.62, .74, .85]], town: ['statue', 'statue'], ocean: ['torii', 'torii']
  };
  function survey() { // look over the squares around the rocket, a few points of one new square a frame
    const cx = Math.floor(game.fly.x / SQUARE), cz = Math.floor(game.fly.z / SQUARE);
    for (let r = 0; r <= 2; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const ix = cx + i, iz = cz + j, id = ix + ',' + iz;
      if (squares.has(id)) continue;
      let best = null; const o = {}, e = {};
      for (let k = 0; k < 14; k++) {
        const x = (ix + .15 + .7 * hash(ix, iz, 2 * k)) * SQUARE, z = (iz + .15 + .7 * hash(ix, iz, 2 * k + 1)) * SQUARE;
        World.sample(x, z, o);
        let biome = World.biome(o); if (biome === 'coast' && o.elev < 0) biome = 'ocean'; const kind = KIND[biome]; if (!kind || Math.abs(o.river) < 90 && o.bed > 1) continue;
        let score = hash(ix, iz, 50 + k) + (biome === 'coast' || biome === 'islands' ? .6 : 0) - 9 * Math.max(0, o.rug - .05);
        if (biome === 'ocean') { if (o.elev < -30 || o.elev > -5) continue; score += .25; }                       // a gate stands in the shallows
        else if (o.elev < 3 || o.rug > .22) continue;
        if (o.urban > .3 && biome !== 'town') continue;
        World.sample(x + 60, z + 60, e); score -= Math.abs(e.elev - o.elev) / 12;
        if (!best || score > best.score) best = {x, z, kind: biome === 'desert' && hash(ix, iz, 90) < .45 ? ['pyramids', 'pyramids'] : kind, score};
      }
      squares.set(id, best ? site(best.kind[0], best.kind[1], best.x, best.z, {yaw: TAU * hash(ix, iz, 99), tintA: best.kind[2], y: best.kind[1] === 'torii' ? 0 : undefined}) : null);
      return;
    }
    if (squares.size > 120) for (const [id, s] of squares) { const [ix, iz] = id.split(',').map(Number); if (Math.max(Math.abs(ix - cx), Math.abs(iz - cz)) > 3) { squares.delete(id); if (s) sites.splice(sites.indexOf(s), 1); } }
  }
  function stand(s) { if (s.y === undefined) { const g = game.ground(s.x, s.z, true); if (g !== null) s.y = g - .3; } return s.y !== undefined; }
  const inside = (s, x, y, z) => { const dx = x - s.x, dz = z - s.z, c = Math.cos(s.yaw), n = Math.sin(s.yaw); return [(dx * c - dz * n) / s.size, (y - s.y) / s.size, (dx * n + dz * c) / s.size]; };   // a point in the model's own measure

  // ---- balloons: some drift in most of the sky, and here and there a whole meeting of them
  const BAY = 1000, moor = new Map(), CLOTH = [[[.75, .09, .05], [.85, .8, .7]], [[.85, .5, .05], [.62, .07, .05]], [[.05, .22, .55], [.86, .78, .2]], [[.09, .4, .32], [.85, .82, .72]], [[.42, .1, .45], [.9, .55, .12]], [[.85, .3, .08], [.12, .16, .4]], [[.75, .2, .35], [.85, .82, .78]]];
  const wave = (x, z) => { const u = x / 7000, v = z / 7000, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, q = t => t * t * (3 - 2 * t), m = (a, b, t) => a + (b - a) * q(t); return m(m(hash(i, j, 7), hash(i + 1, j, 7), f), m(hash(i, j + 1, 7), hash(i + 1, j + 1, 7), f), g); };
  let balloons = [];
  function fleet() {
    const cx = Math.floor(game.fly.x / BAY), cz = Math.floor(game.fly.z / BAY), list = [], city = World.city;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
      const ix = cx + i, iz = cz + j, id = ix + ',' + iz; let b = moor.get(id);
      if (b === undefined) {
        const x = (ix + .15 + .7 * hash(ix, iz, 201)) * BAY, z = (iz + .15 + .7 * hash(ix, iz, 202)) * BAY, crowd = wave(x, z) > .64 ? .8 : .08, n = hash(ix, iz, 203) < crowd ? (crowd > .5 ? 2 : 1) : 0, g = game.ground(x, z);
        if (g === null) continue;
        b = [];
        for (let k = 0; k < n; k++) { const px = x + k * 210 * (hash(ix, iz, 204) - .3), pz = z + k * 190, tall = World.tall ? World.tall(px, pz) : 0; if (tall > 150) continue;
          b.push({x: px, z: pz, base: Math.max(g, tall) + 75 + 240 * hash(ix, iz, 205 + k), p: TAU * hash(ix, iz, 208 + k), cloth: CLOTH[Math.floor(hash(ix, iz, 210 + k) * CLOTH.length)], model: ['gores', 'bands', 'swirl'][Math.floor(hash(ix, iz, 212 + k) * 3)], size: 1 + .35 * hash(ix, iz, 215 + k), push: [0, 0, 0]}); }
        moor.set(id, b);
      }
      list.push(...b);
    }
    if (moor.size > 900) moor.clear();
    balloons = list;
  }
  const drift = b => [b.x + 45 * Math.sin(time * .021 + b.p) + b.push[0], b.base + 13 * Math.sin(time * .06 + 2 * b.p) + b.push[1], b.z + 45 * Math.cos(time * .017 + b.p) + b.push[2]];

  // ---- the blimp, on a wide slow circle, brought round again if it is left behind
  const blimp = {x: 0, z: 0, y: 300, a: 0, home: null};
  function cruise(dt) {
    const f = game.fly;
    if (!blimp.home || Math.hypot(f.x - blimp.home[0], f.z - blimp.home[1]) > 5200) { const a = f.heading + .5 * (hash(Math.floor(time), 3, 5) - .5), d = blimp.home ? 2600 : 1500; blimp.home = [f.x + Math.sin(a) * d, f.z + Math.cos(a) * d]; blimp.a = hash(Math.floor(time), 9, 5) * TAU; blimp.y = null; }
    blimp.a += dt * 17 / 700; blimp.x = blimp.home[0] + 700 * Math.sin(blimp.a); blimp.z = blimp.home[1] + 700 * Math.cos(blimp.a);
    const g = game.ground(blimp.x, blimp.z) || 0, want = Math.min(Math.max(g + 170, (World.tall ? World.tall(blimp.x, blimp.z) : 0) + 80), 720);
    blimp.y = blimp.y === null ? want : blimp.y + clamp(want - blimp.y, -9 * dt, 9 * dt); blimp.yaw = blimp.a + Math.PI / 2;
  }

  // ---- flocks: they fly in a skein at the rocket's height, burst apart when it comes through and find each other again
  const flocks = [];
  function gather(k) {
    const f = game.fly, a = f.heading + (Math.random() - .5) * 1.1, d = 500 + 450 * Math.random(), n = 9 + Math.floor(8 * Math.random()), x = f.x + Math.sin(a) * d, z = f.z + Math.cos(a) * d;
    const floor = Math.max(game.ground(x, z) || 0, World.tall ? World.tall(x, z) : 0) + 28;
    flocks[k] = {x, z, y: Math.max(floor, f.y - 10 + 30 * Math.random()), heading: f.heading + (Math.random() < .5 ? 1 : -1) * (.5 + 1.6 * Math.random()), v: 13, fright: 0, size: 1 + .5 * Math.random(), pale: Math.random() < .5,
      birds: Array.from({length: n}, (_, i) => { const r = Math.ceil(i / 2), s = i % 2 ? 1 : -1; return {at: [s * r * 2.6 + Math.random() * .6, Math.random() * 1.2, -r * 3 - Math.random()], off: [0, 0, 0], vel: [0, 0, 0], p: Math.random() * TAU, rate: 7 + 2.5 * Math.random()}; })};
  }
  function flap(dt, calm) {
    const f = game.fly;
    for (let k = 0; k < 3; k++) {
      const g = flocks[k];
      if (!g || Math.hypot(g.x - f.x, g.z - f.z) > 1300) { if (calm) gather(k); else flocks[k] = null; continue; }
      g.heading += .12 * Math.sin(time * .19 + k * 2) * dt; g.x += Math.sin(g.heading) * g.v * dt; g.z += Math.cos(g.heading) * g.v * dt;
      const floor = Math.max(game.ground(g.x, g.z) || 0, World.tall ? World.tall(g.x, g.z) : 0) + 24; if (g.y < floor) g.y += Math.min(9 * dt, floor - g.y);
      const c = Math.cos(g.heading), s = Math.sin(g.heading), was = g.fright; g.fright = Math.max(0, g.fright - dt); let near = 1e9;
      for (const b of g.birds) {
        const x = g.x + b.at[0] * c + b.at[2] * s + b.off[0], y = g.y + b.at[1] + b.off[1], z = g.z - b.at[0] * s + b.at[2] * c + b.off[2], dx = x - f.x, dy = y - f.y, dz = z - f.z, d = Math.hypot(dx, dy, dz); near = Math.min(near, d);
        if (d < 34) { const p = (34 - d) * 9 * dt; b.vel[0] += dx / d * p + (Math.random() - .5) * p; b.vel[1] += Math.abs(dy) / d * p + .4 * p; b.vel[2] += dz / d * p + (Math.random() - .5) * p; g.fright = 5; }
        for (let i = 0; i < 3; i++) { b.vel[i] = clamp(b.vel[i] * Math.exp(-1.1 * dt) - b.off[i] * (g.fright > 0 ? .05 : .8) * dt, -28, 28); b.off[i] += b.vel[i] * dt; }
        b.pos = [x, y, z]; b.p += dt * b.rate * (1 + (g.fright > 0 ? 1 : 0)); b.yaw = Math.atan2(Math.sin(g.heading) * g.v + b.vel[0], Math.cos(g.heading) * g.v + b.vel[2]);
      }
      if (g.fright > 0 && was === 0) game.sound('chirp');
      if (near < 13) done('flock');
    }
  }

  // ---- treats: a trail of dog biscuits that sets off from just ahead and leads towards something worth seeing
  let trail = null, wait = 6;
  function lure() { // the nearest landmark still without its postcard, or failing that any landmark, or a balloon
    const f = game.fly, options = [];
    for (const s of sites) { const d = Math.hypot(s.x - f.x, s.z - f.z); if (d > 350 && d < 9000 && stand(s)) { const card = place.cards.find(c => [].concat(c.site || []).includes(s.name)); options.push([d * (card && !album[key(card)] ? 1 : 3), s.x, s.z, s.y + Math.min(70, .5 * s.reach + 20)]); } }
    if (World.city) for (const [name, id] of [['tower'], ['arch'], ['glass'], ['church']]) { const t = World.city[name]; if (t && t.base !== undefined) { const d = Math.hypot(t.x - f.x, t.z - f.z), card = place.cards.find(c => c.mark === name); if (d > 350) options.push([d * (card && !album[key(card)] ? 1 : 3), t.x, t.z, t.base + 60]); } }
    for (const b of balloons) { const d = Math.hypot(b.x - f.x, b.z - f.z); if (d > 400) options.push([d * 5, b.x, b.z, b.base + 14]); }
    return options.sort((a, b) => a[0] - b[0])[0];
  }
  function lay() {
    const f = game.fly, to = lure(); if (!to) return;
    let x = f.x + Math.sin(f.heading) * 210, z = f.z + Math.cos(f.heading) * 210, a = f.heading, y = f.y, list = [];
    for (let i = 0; i < 14; i++) {
      const want = Math.atan2(to[1] - x, to[2] - z), gap = Math.hypot(to[1] - x, to[2] - z); if (gap < 170) break;
      a += clamp(Math.atan2(Math.sin(want - a), Math.cos(want - a)), -.17, .17); x += Math.sin(a) * 34; z += Math.cos(a) * 34;
      const g = Math.max(game.ground(x, z) || 0, World.tall ? World.tall(x, z) : 0); y += clamp(Math.max(to[3], g + 26) - y, -7, 9); y = Math.max(y, g + 15);
      list.push({x, y: y + 3 * Math.sin(i * .9), z, eaten: 0});
    }
    if (list.length > 5) trail = {list, eaten: 0};
  }
  function nibble(dt) {
    const f = game.fly;
    if (!trail) { if ((wait -= dt) < 0) { lay(); wait = 8; } return; }
    let left = 0;
    for (const t of trail.list) {
      if (t.eaten) continue;
      const dx = f.x - t.x, dy = f.y + .6 - t.y, dz = f.z - t.z, d = Math.hypot(dx, dy, dz), past = dx * Math.sin(f.heading) + dz * Math.cos(f.heading);
      if (d < 5) { t.eaten = 1; trail.eaten++; game.eat(trail.eaten); continue; }
      if (d < 26) { const k = ease(d < 14 ? 14 : 5, dt); t.x += dx * k; t.y += dy * k; t.z += dz * k; }     // near enough: Rufus reaches for it
      if (past < 90 && d < 1200) left++;
    }
    if (!left) { const all = trail.eaten === trail.list.length; if (all) { done('treats'); game.praise(); } wait = trail.eaten > trail.list.length * .6 ? 1.5 : 30 + 25 * Math.random(); trail = null; }
  }

  // ---- postcards
  function done(test) { const c = place.cards.find(c => c.test === test); if (c) stamp(c); }
  let riverTime = 0, gated = false;
  function judge(dt, air) {
    const f = game.fly;
    // a bark for every arch, deck and gate he flies through, postcard or no
    let within = false;
    for (const s of sites) if (s.y !== undefined && s.m.gate && Math.hypot(f.x - s.x, f.z - s.z) < s.reach + 60) { const g = s.m.gate, p = inside(s, f.x, f.y, f.z); if (Math.abs(p[0] - g[0]) < g[3] && Math.abs(p[1] - g[1]) < g[4] && Math.abs(p[2] - g[2]) < Math.min(g[5], 9)) within = true; }
    if (World.city) for (const k of ['tower', 'arch']) { const t = World.city[k]; if (t && t.bound && Math.hypot(f.x - t.x, f.z - t.z) < 14) within = true; }
    if (within && !gated) game.praise(); gated = within;
    for (const c of place.cards) {
      if (c.how === undefined || album[key(c)]) continue;
      if (c.mark) { const t = World.city && World.city[c.mark]; if (!t || t.base === undefined) continue; const d = Math.hypot(f.x - t.x, f.z - t.z); if (c.how === 'through' ? t.bound && d < 13 : d < c.m && f.y < t.base + c.up) stamp(c); continue; }
      for (const s of sites) {
        if (![].concat(c.site).includes(s.name) || s.y === undefined || Math.hypot(f.x - s.x, f.z - s.z) > s.reach + 400) continue;
        if (c.how === 'near') { const y = f.y - s.y; if (Math.hypot(f.x - s.x, f.z - s.z) < c.m && y < c.up && y > (c.low || -50)) stamp(c); }
        else { const g = s.m[c.how === 'over' ? 'over' : 'gate'], p = inside(s, f.x, f.y, f.z); if (g && Math.abs(p[0] - g[0]) < g[3] && Math.abs(p[1] - g[1]) < g[4] && Math.abs(p[2] - g[2]) < g[5]) stamp(c); }
      }
    }
    for (const b of balloons) { const p = drift(b); if (Math.hypot(f.x - p[0], f.y - p[1] - 16 * b.size, f.z - p[2]) < 34) done('balloon'); }
    if (Math.hypot(f.x - blimp.x, f.y - blimp.y, f.z - blimp.z) < 55) done('blimp');
    if (f.y > 1150 && air.weather[1] > .25) done('clouds');
    if (air.rain > .5) done('storm');
    if (World.wet) { riverTime = World.wet(f.x, f.z) && f.y < (game.ground(f.x, f.z) || 0) + 28 ? riverTime + dt : Math.max(0, riverTime - 2 * dt); if (riverTime > 9) done('river'); }
    const peak = (lat, lon, m, y) => { const p = World.spot(lat, lon); return Math.hypot(f.x - p.x, f.z - p.z) < m && f.y < (game.ground(p.x, p.z) || 0) + y; };
    if (Places.here === 'alps' && peak(45.9766, 7.6585, 230, 200)) done('matterhorn');
    if (Places.here === 'hawaii' && peak(19.8207, -155.4681, 420, 250)) done('maunakea');
    if (Places.here === 'yosemite' && peak(37.7459, -119.5332, 230, 200)) done('halfdome');
  }

  // ---- keeping clear. The rocket looks along its line of flight; if a model stands in the way it slides over, by the
  // smallest shift that would take it past, and the pull is just strong enough to be there in time.
  let shove = [0, 0], held = null;
  function steer(dt) {
    const f = game.fly, near = [], fx = Math.sin(f.heading), fz = Math.cos(f.heading), climb = clamp(f.vy / f.speed, -.8, .8), ahead = 130 + f.speed * 2.2;
    for (const s of sites) if (s.y !== undefined && Math.hypot(s.x - f.x, s.z - f.z) < s.reach + ahead + 40) near.push(s);
    for (const b of balloons) { const p = drift(b); if (Math.hypot(p[0] - f.x, p[2] - f.z) < ahead + 40) near.push({x: p[0], y: p[1], z: p[2], yaw: 0, size: b.size, m: mesh(b.model)}); }
    if (Math.hypot(blimp.x - f.x, blimp.z - f.z) < ahead + 60) near.push({x: blimp.x, y: blimp.y, z: blimp.z, yaw: blimp.yaw, size: 1, m: mesh('blimp')});
    let push = [0, 0];
    if (near.length) {
      const boxes = near.map(s => { const c = Math.cos(s.yaw), n = Math.sin(s.yaw), dx = f.x - s.x, dz = f.z - s.z; return {o: [(dx * c - dz * n), f.y - s.y, (dx * n + dz * c)], d: [fx * c - fz * n, climb, fx * n + fz * c], l: [fz * c + fx * n, 0, fz * n - fx * c], s}; });
      const first = (l, v) => { // how far ahead the line, shifted l to the left and v up, first meets something; the shift counts in full from 25 m on
        let best = 1e9;
        for (const b of boxes) for (const q of b.s.m.solids) {
          const k = b.s.size; let lo = 0, hi = ahead;
          for (let i = 0; i < 3 && lo < hi; i++) { const h = q[3 + i] * k + 4.5, o = b.o[i] + b.l[i] * l + (i === 1 ? v : 0) - q[i] * k, d = b.d[i]; if (Math.abs(d) < 1e-6) { if (Math.abs(o) > h) lo = 1e9; continue; } const a = (-h - o) / d, e = (h - o) / d; lo = Math.max(lo, Math.min(a, e)); hi = Math.min(hi, Math.max(a, e)); }
          if (lo < hi && lo < best) best = lo;
        }
        return best;
      };
      const hit = first(0, 0);
      if (hit < 1e8) {
        let best = null; const low = f.y - (f.under > -1e8 ? f.under : 0);
        for (const r of [4, 8, 13, 20, 30, 42, 60, 85, 120]) { for (let i = 0; i < 8; i++) { const l = r * Math.cos(i * Math.PI / 4), v = r * Math.sin(i * Math.PI / 4); if (v < 0 && -v > low - 9) continue; if (first(l, v) < Math.min(1e8, ahead)) continue; const cost = r * (held && l * held[0] + v * held[1] < 0 ? 1.8 : 1) * (v < 0 ? 1.15 : 1); if (!best || cost < best[0]) best = [cost, l, v]; } if (best && best[0] <= r * 1.2) break; }
        if (best) { held = [best[1], best[2]]; const time = Math.max(hit - 6, 10) / f.speed, k = Math.min(1.35 / time, f.speed * 1.1 / Math.hypot(...held)); push = [held[0] * k, held[1] * k]; }
        else push = [0, 45];
      } else held = null;
    }
    const e = ease(push[0] || push[1] ? 9 : 4, dt); shove[0] += (push[0] - shove[0]) * e; shove[1] += (push[1] - shove[1]) * e;
    f.x += fz * shove[0] * dt; f.z -= fx * shove[0] * dt; f.y += shove[1] * dt;
  }

  // ---- what Rufus turns his head to look at: the nearest treat, bird, balloon or landmark in front of him
  function gaze() {
    const f = game.fly; let best = 1e9, at = null;
    const look = (x, z, weight, within) => { const dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz), side = Math.atan2(dx, dz) - f.heading, a = Math.atan2(Math.sin(side), Math.cos(side)); if (d < within && d > 6 && Math.abs(a) < 1.9 && d * weight < best) { best = d * weight; at = a; } };
    if (trail) for (const t of trail.list) if (!t.eaten) look(t.x, t.z, .5, 130);
    for (const g of flocks) if (g) look(g.x, g.z, 1, 160);
    for (const b of balloons) look(b.x, b.z, 1.4, 300);
    look(blimp.x, blimp.z, 1.2, 320); for (const s of sites) look(s.x, s.z, 1, 260 + s.reach);
    return at === null ? 0 : clamp(at, -1, 1);
  }

  // ---- a frame's worth of all of it
  let tick = 0;
  function update(dt, air) {
    time += dt; tick++;
    if (invented && tick % 3 === 0) survey();
    if (tick % 40 === 1) fleet();
    for (const s of sites) if (s.y === undefined && tick % 20 === 0) stand(s);
    cruise(dt); flap(dt, air.weather[0] < .6 && air.rain < .3); nibble(dt); judge(dt, air);
  }
  function props(ox, oz, eye) {
    const list = [], size = 1 / 900, add = (gpu, x, y, z, rot, reach, more) => { const d = Math.hypot(x - ox - eye[0], z - oz - eye[2]); if (d - reach < 13000 && reach / Math.max(d, 1) > size) list.push({mesh: gpu, pos: [x - ox, y, z - oz], rot, d, ...more}); };
    for (const s of sites) { if (s.y === undefined) continue; add(s.m.gpu, s.x, s.y, s.z, s.rot, s.reach, {tintA: s.tintA, size: s.size});
      if (s.m.hub) { const h = s.m.hub, c = Math.cos(s.yaw), n = Math.sin(s.yaw), x = h[0] * s.size, z = h[2] * s.size; add(mesh('sails').gpu, s.x + x * c + z * n, s.y + h[1] * s.size, s.z - x * n + z * c, turned(s.yaw, s.size, 0, time * .55), 17); } }
    for (const b of balloons) { const p = drift(b); add(mesh(b.model).gpu, ...p, turned(b.p + time * .02, b.size), 32, {tintA: b.cloth[0], tintB: b.cloth[1], phase: b.p, size: b.size}); }
    add(mesh('blimp').gpu, blimp.x, blimp.y, blimp.z, turned(blimp.yaw), 34, {tintA: [.78, .77, .74], tintB: [.55, .06, .05]});
    for (const g of flocks) if (g) for (const b of g.birds) if (b.pos) add(mesh('bird').gpu, ...b.pos, turned(b.yaw, g.size), 1.6, {tintA: g.pale ? [.8, .8, .78] : [.1, .1, .11], phase: b.p, shadow: false});
    if (trail) for (const t of trail.list) if (!t.eaten) add(mesh('treat').gpu, t.x, t.y, t.z, turned(time * 1.6 + t.x, 2.5), 7, {phase: t.x, shadow: false});
    return list.sort((a, b) => a.d - b.d).slice(0, 260);
  }
  // The nearest landmark's patch of ground, which the world shader keeps free of trees and houses.
  function glade(ox, oz) {
    if (place.glade) { const g = World.spot(place.glade[0], place.glade[1]); return [g.x - ox, g.z - oz, place.glade[2], 1]; }
    let best = null, d0 = 1e9; for (const s of sites) if (s.clear) { const d = Math.hypot(s.x - game.fly.x, s.z - game.fly.z) - s.clear; if (d < d0) { d0 = d; best = s; } }
    return best && d0 < 6000 ? [best.x - ox, best.z - oz, best.clear, best.raze ? 2 : 1] : [0, 0, 0, 0];
  }

  // ---- the page: the card that slides in, and the album
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
  let toast, book, hideAt;
  const total = k => Places.all[k].cards.length, have = k => Places.all[k].cards.filter(c => album[k + '/' + c.id]).length;
  function shoot(canvas) { // called straight after the frame is drawn, while its picture is still there to be read
    if (!earned) return;
    const card = earned, c = el('canvas'); earned = null; c.width = 480; c.height = 300;
    const s = Math.min(canvas.width / 480, canvas.height / 300), w = 480 * s, h = 300 * s; c.getContext('2d').drawImage(canvas, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h, 0, 0, 480, 300);
    album[key(card)] = {when: Date.now(), photo: c.toDataURL('image/jpeg', .74)}; keep();
    toast.innerHTML = `<img alt="" src="${album[key(card)].photo}"><b>${card.title}</b><small>Postcard ${have(Places.here)} of ${total(Places.here)} · <kbd>C</kbd> album</small>`;
    toast.classList.remove('in'); void toast.offsetWidth; toast.classList.add('in'); clearTimeout(hideAt); hideAt = setTimeout(() => toast.classList.remove('in'), 6500);
    count(); game.sound('stamp'); game.praise();
  }
  function count() { const b = document.getElementById('album'); if (b) b.textContent = `Postcards ${have(Places.here)}/${total(Places.here)}`; }
  function open(on) {
    if (on === undefined) on = !book.classList.contains('open');
    if (on) {
      const order = Object.keys(Places.all).sort((a, b) => (b === Places.here) - (a === Places.here));
      book.innerHTML = '<div class="page"><button class="shut" aria-label="Close the album">Close</button><h2>Rufus\'s postcards</h2>' + order.map(k => { const p = Places.all[k];
        return `<section><h3>${p.name} <small>${have(k)} of ${total(k)}</small>${k === Places.here ? '' : ` <a href="${Places.link(k)}">Fly there</a>`}</h3><ul>${p.cards.map(c => { const got = album[k + '/' + c.id];
          return `<li class="${got ? 'got' : ''}">${got && got.photo ? `<img alt="" src="${got.photo}">` : `<i>${got ? '✓' : '?'}</i>`}<b>${c.title}</b><small>${got ? new Date(got.when).toLocaleDateString() : c.hint}</small></li>`; }).join('')}</ul></section>`; }).join('') + '</div>';
      book.querySelector('.shut').onclick = () => open(false);
    }
    book.classList.toggle('open', on); book.setAttribute('aria-hidden', String(!on)); game.hold(on);
    if (on) book.querySelector('.shut').focus(); else game.canvas.focus();
  }
  function start(g) {
    game = g;
    if (!invented) for (const [name, s] of Object.entries(place.sites || {})) {
      const a = World.spot(...s.at), b = s.to && World.spot(...s.to), x = b ? (a.x + b.x) / 2 : a.x, z = b ? (a.z + b.z) / 2 : a.z;
      site(name, s.model, x, z, {yaw: b ? Math.atan2(b.x - a.x, b.z - a.z) : Math.PI - (s.yaw || 0), size: s.size, y: s.y, tintA: s.tintA, clear: s.clear, raze: s.raze});
    }
    toast = document.body.appendChild(el('div', 'postcard')); toast.setAttribute('role', 'status');
    book = document.body.appendChild(el('div', 'album')); book.setAttribute('role', 'dialog'); book.setAttribute('aria-label', 'Postcard album'); book.setAttribute('aria-hidden', 'true');
    book.addEventListener('keydown', e => { if (e.code === 'Escape' || e.code === 'KeyC') { open(false); e.stopPropagation(); } });
    const b = document.getElementById('album'); if (b) b.onclick = () => open(); count();
  }
  return {start, get slide() { return shove[0]; }, look: survey, update, steer, props, glade, gaze, shoot, open, get reading() { return !!book && book.classList.contains('open'); }, get sites() { return sites; }, get balloons() { return balloons; }, drift, blimp, flocks, album, stamp, mesh, get trail() { return trail; }, lay, inside, squares, resurvey() { squares.clear(); }};
})();
