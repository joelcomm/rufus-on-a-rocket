// Dev-only helpers for inspecting biomes from the browser console; not loaded by the game.
(() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  window.findWhere = (pred, x0 = 0, z0 = 0) => {
    const o = {};
    for (let ring = 0; ring < 300; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
      const x = x0 + dx * 800, z = z0 + dz * 800;
      if (pred(World.sample(x, z, o))) return {x, z};
    }
    return null;
  };
  window.tourAt = async (p, alt = 160, opts = {}) => {
    RocketPup.pause(true); RocketPup.scale = opts.scale || 1;
    const f = RocketPup.fly;
    f.x = p.x; f.z = p.z; f.floor = f.want = f.under = -1e9; f.y = 1000; f.turn = 0;
    Object.assign(RocketPup.cam, {yaw: 0, pitch: .2, dist: 5.5, first: false, lookYaw: 0, lookPitch: 0}, opts.cam || {});
    if (opts.tod !== undefined) RocketPup.time(opts.tod);
    if (opts.heading !== undefined) { f.heading = opts.heading; RocketPup.cam.heading = opts.heading; }
    for (let i = 0; i < 10; i++) { RocketPup.step(6, .0005); await sleep(12); }
    f.floor = f.want = f.under = -1e9;
    for (let i = 0; i < 4; i++) { RocketPup.step(2, .0005); await sleep(12); }
    const fl = f.floor;
    f.y = opts.abs ? alt : Math.max(alt, fl + (opts.clear || 10)); f.vy = 0; f.climb = 0;
    for (let i = 0; i < 3; i++) { RocketPup.step(2, .0005); f.vy = 0; await sleep(12); }
    const ms = RocketPup.step(3, .0005);
    const here = World.sample(f.x, f.z);
    return {err: document.getElementById('error').textContent.slice(0, 1500), p, ms: +ms.toFixed(1), y: Math.round(f.y), floor: Math.round(fl), biome: World.biome(here),
      here: Object.fromEntries(Object.entries(here).map(([k, v]) => [k, +(+v).toFixed(2)]))};
  };
  window.tour = (b, alt, opts) => tourAt(World.find(b, RocketPup.fly.x, RocketPup.fly.z), alt, opts);
  window.look = (cam, tod) => { Object.assign(RocketPup.cam, cam); if (tod !== undefined) RocketPup.time(tod); RocketPup.fly.vy = 0; return +RocketPup.step(2, .0005).toFixed(1); };
})();

// Scripted flight: hold keys for a while and report how close the rider came to what lies below.
(() => {
  const ch = new MessageChannel(); let wake = null;
  ch.port1.onmessage = () => { const w = wake; wake = null; w && w(); };
  const yieldNow = () => new Promise(r => { wake = r; ch.port2.postMessage(0); });
  const key = (c, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {code: c}));
  window.TEST = [];
  window.flyTest = async (biome, secs, keys, opts = {}) => {
    ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].forEach(c => key(c, false));
    RocketPup.pause(true);
    const p = opts.at || World.find(biome, RocketPup.fly.x, RocketPup.fly.z), f = RocketPup.fly;
    f.x = p.x; f.z = p.z; f.y = opts.alt || 150; f.floor = f.want = f.under = -1e9; f.vy = 0; f.climb = 0; f.turn = 0;
    if (opts.heading !== undefined) f.heading = opts.heading;
    RocketPup.time(opts.tod === undefined ? .3 : opts.tod);
    for (let i = 0; i < 20; i++) { RocketPup.step(1, .0005); await yieldNow(); }
    keys.forEach(c => key(c, true));
    let minGap = 1e9, maxDy = 0, maxY = -1e9, minY = 1e9, prev = f.y, ms = 0, pops = 0; const x0 = f.x, z0 = f.z;
    for (let i = 0; i < secs * 60; i++) {
      ms += RocketPup.step(1, 1 / 60); await yieldNow();
      if (i > 30) { minGap = Math.min(minGap, f.y - f.under); maxDy = Math.max(maxDy, Math.abs(f.y - prev)); if (Math.abs(f.y - prev) > 1.6) pops++; }
      prev = f.y; maxY = Math.max(maxY, f.y); minY = Math.min(minY, f.y);
    }
    keys.forEach(c => key(c, false));
    const res = {biome, keys: keys.join(), dist: Math.round(Math.hypot(f.x - x0, f.z - z0)), minGap: +minGap.toFixed(2), maxStep: +maxDy.toFixed(2), pops,
      minY: Math.round(minY), maxY: Math.round(maxY), y: Math.round(f.y), under: Math.round(f.under), ms: +(ms / (secs * 60)).toFixed(1), err: document.getElementById('error').textContent};
    TEST.push(res); return res;
  };
  window.flySuite = async () => {
    TEST.length = 0;
    await flyTest('countryside', 12, ['KeyW']);
    await flyTest('mountains', 14, ['KeyW'], {alt: 300});
    await flyTest('city', 14, ['KeyW'], {alt: 260});
    await flyTest('forest', 10, ['KeyW', 'KeyD']);
    await flyTest('town', 10, ['KeyW', 'KeyA']);
    await flyTest('ocean', 6, ['KeyS'], {alt: 950});
    TEST.push('done');
  };
})();

// GPU cost per biome and quick framing, for comparing shader changes.
(() => {
  const nap = ms => new Promise(r => setTimeout(r, ms));
  window.gpuMs = async (n = 6, dt = 1 / 60) => {
    const gl = document.getElementById('view').getContext('webgl2'), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); RocketPup.step(1, dt); gl.endQuery(ext.TIME_ELAPSED_EXT); gl.flush();
      for (let k = 0; k < 300 && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE); k++) await nap(3);
      sum += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q);
    }
    return +(sum / n).toFixed(1);
  };
  window.SPOTS = [['countryside', 20], ['meadow', 20], ['forest', 25], ['mountains', 60], ['desert', 20], ['winter', 25], ['ocean', 20], ['town', 30], ['city', 80]];
  window.bench = async (spots = SPOTS) => {
    const out = {};
    for (const [b, clear] of spots) {
      await tourAt(World.find(b, 0, 0), 0, {scale: .5, tod: .2, clear, heading: .6, cam: {yaw: 0, pitch: .2, dist: 5.5}});
      out[b] = await gpuMs();
    }
    out.err = document.getElementById('error').textContent.slice(0, 600);
    return out;
  };
  // Frame a biome from origin-relative search, converge the picture, and report.
  window.view = async (b, clear = 14, cam = {}, opts = {}) => {
    const r = await tourAt(World.find(b, opts.x || 0, opts.z || 0), 0, {scale: opts.scale || .6, tod: opts.tod === undefined ? .2 : opts.tod, clear, heading: opts.heading === undefined ? .6 : opts.heading,
      cam: {yaw: .5, pitch: .12, dist: 7, ...cam}});
    const dt = opts.dt || .004;
    for (let i = 0; i < (opts.frames || 30); i++) { if (opts.specks) opts.specks.forEach((v, k) => RocketPup.specks[k] = v || 0); RocketPup.step(1, dt); await nap(3); }
    return JSON.stringify([r.biome, r.y, r.err]);
  };
})();

// The shader's landmark lottery, replayed here so a turbine or a boat can be found and flown to.
(() => {
  const u = x => x >>> 0, mul = Math.imul;
  const hash4 = (x, y) => {
    let h = u(mul(x, 374761393) + mul(y, 668265263)); h = u(mul(h ^ (h >>> 13), 1274126177)); h = u(h ^ (h >>> 16));
    return [2654435761, 2246822519, 3266489917, 668265263].map(k => { let v = u(mul(h, k)); v = u(v ^ (v >>> 15)); v = u(mul(v, 2246822519)); v = u(v ^ (v >>> 13)); return (v >>> 8) * 5.9604645e-8; });
  };
  const hash = (x, y) => { let h = u(mul(x, 374761393) + mul(y, 668265263)); h = u(mul(h ^ (h >>> 13), 1274126177)); return (u(h ^ (h >>> 16)) >>> 8) * 5.9604645e-8; };
  const wn = (x, z, n) => { const X = x * n / 4096, Z = z * n / 4096, ix = Math.floor(X), iz = Math.floor(Z), fx = X - ix, fz = Z - iz, q = f => f * f * f * (f * (f * 6 - 15) + 10), ux = q(fx), uz = q(fz);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1); return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz; };
  const st = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  window.findMark = (kind, x0 = RocketPup.fly.x, z0 = RocketPup.fly.z) => {
    const cx = Math.floor(x0 / 512), cz = Math.floor(z0 / 512), o = {};
    for (let ring = 0; ring < 60; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
      const r = hash4(cx + dx + 11, cz + dz + 5), x = (cx + dx + .2 + .6 * r[2]) * 512, z = (cz + dz + .2 + .6 * r[3]) * 512;
      World.sample(x, z, o);
      if (kind === 'boat' ? o.elev < -70 && o.rug < .075 && r[0] < .75 && o.T > .22
        : o.elev >= 4 && o.urban <= .03 && o.rug <= .09 && o.T >= .22 && r[0] <= (.25 + .75 * o.farm) * st(.45, .6, wn(x, z, 5))) return {x, z, r};
    }
    return null;
  };
  // Park the rocket short of a spot, facing it.
  window.visit = async (p, back = 60, alt = 20, cam = {}, opts = {}) => {
    const h = opts.heading === undefined ? .6 : opts.heading;
    const r = await tourAt({x: p.x - Math.sin(h) * back, z: p.z - Math.cos(h) * back}, alt, {scale: opts.scale || .6, tod: opts.tod === undefined ? .2 : opts.tod, heading: h, abs: opts.abs, clear: opts.clear || 8, cam: {yaw: 0, pitch: .15, dist: 6, ...cam}});
    for (let i = 0; i < (opts.frames || 24); i++) { RocketPup.step(1, opts.dt || .003); await new Promise(r => setTimeout(r, 3)); }
    return JSON.stringify([r.biome, r.y, r.err]);
  };
})();

// Park at a point and absolute height, converge the picture, report. cam and opts as for tourAt.
window.at = async (p, alt, cam = {}, o = {}) => {
  const r = await tourAt(p, alt, {abs: o.abs !== false, scale: o.scale || .6, tod: o.tod === undefined ? .25 : o.tod, heading: o.heading === undefined ? .6 : o.heading, cam: {yaw: .4, pitch: .2, dist: 7, ...cam}});
  for (let i = 0; i < (o.frames || 40); i++) { RocketPup.step(1, o.dt || .004); await new Promise(r => setTimeout(r, 3)); }
  return JSON.stringify([r.biome, r.y, r.floor, r.err]);
};
window.WET = {x: -28000, z: -27200};

// The shader's cloud cover, replayed, so a cloud can be found and flown into.
(() => {
  const u = x => x >>> 0, mul = Math.imul;
  const hash = (x, y) => { let h = u(mul(x, 374761393) + mul(y, 668265263)); h = u(mul(h ^ (h >>> 13), 1274126177)); return (u(h ^ (h >>> 16)) >>> 8) * 5.9604645e-8; };
  const wn = (x, z, n) => { const X = x * n / 4096, Z = z * n / 4096, ix = Math.floor(X), iz = Math.floor(Z), fx = X - ix, fz = Z - iz, q = f => f * f * f * (f * (f * 6 - 15) + 10), ux = q(fx), uz = q(fz);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1); return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz; };
  window.coverAt = (x, z, y = .5) => Math.min(1, Math.max(0, (.32 * wn(x, z, 1) + .3 * wn(x, z, 3) + .25 * wn(x, z, 7) + .065 - (.7 - .44 * y)) * 5));
  window.findCloud = (x0, z0, y = .5, want = .9) => { for (let ring = 0; ring < 80; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
    const x = x0 + dx * 300, z = z0 + dz * 300; if (coverAt(x, z, y) >= want) return {x, z}; } return null; };
})();

// Nearest stretch of river to a point.
window.findRiver = (x0 = RocketPup.fly.x, z0 = RocketPup.fly.z) => { const o = {}; for (let ring = 0; ring < 300; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
  const x = x0 + dx * 60, z = z0 + dz * 60; World.sample(x, z, o); if (o.bed > 9 && Math.abs(o.river) < 6) return {x, z}; } return null; };

// Nearest place a storm stands right now (needs RocketPup.force.storm or a wet climate).
window.findStorm = (x0 = RocketPup.fly.x, z0 = RocketPup.fly.z, want = .9) => { for (let ring = 0; ring < 80; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
  const x = x0 + dx * 300, z = z0 + dz * 300; if (RocketPup.stormAt(x, z) >= want) return {x, z}; } return null; };
window.reloadAll = async () => { await Promise.all([...document.scripts].filter(s => s.src && !s.src.includes('harness')).map(s => fetch(s.src, {cache: 'reload'}))); setTimeout(() => location.reload(), 50); return 'ok'; };

// The effects shader's flock lottery, replayed: where the flock of a 512 m cell is right now, and its kind.
(() => {
  const u = x => x >>> 0, mul = Math.imul;
  const rnd = (x, y, z) => { let h = u(mul(x, 374761393) + mul(y, 668265263) + mul(z, 2246822519)); h = u(mul(h ^ (h >>> 13), 1274126177)); h = u(h ^ (h >>> 16));
    return [2654435761, 2246822519, 3266489917, 668265263].map(k => { let v = u(mul(h, k)); v = u(v ^ (v >>> 15)); v = u(mul(v, 2246822519)); v = u(v ^ (v >>> 13)); return (v >>> 8) * 5.9604645e-8; }); };
  window.flockIn = (cx, cz) => { const r = rnd(cx, 977, cz), r2 = rnd(cx, 982, cz), dir = r[0] > .5 ? 1 : -1, R = 90 + 150 * r2[0], a = 2 * Math.PI * r[0] + RocketPup.clock * dir * (11 + 6 * r2[1]) / R, k = (r[2] * 7) % 1;
    return {x: (cx + .5) * 512 + R * Math.cos(a) + 90 * (r2[2] - .5), z: (cz + .5) * 512 + R * Math.sin(a) + 90 * (r2[3] - .5), y: RocketPup.flock[0] + 70 * r[1], chance: r[3], kind: k < .4 ? 'V' : k < .72 ? 'line' : 'swarm', pale: (r[0] * 13) % 1}; };
  window.findFlock = (kind, x0 = RocketPup.fly.x, z0 = RocketPup.fly.z) => { const cx = Math.floor(x0 / 512), cz = Math.floor(z0 / 512);
    for (let ring = 0; ring < 30; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
      const f = flockIn(cx + dx, cz + dz); if (f.kind === kind && f.chance < RocketPup.flock[1]) return {cx: cx + dx, cz: cz + dz}; } return null; };
  // Park beside a cell's flock, looking at it.
  window.seeFlock = async (c, back = 45, tod = .25) => { await at({x: c.cx * 512 + 256, z: c.cz * 512 + 256}, 200, {}, {abs: false, tod, frames: 4});
    const f = flockIn(c.cx, c.cz), fl = RocketPup.fly; fl.x = f.x - Math.sin(.6) * back; fl.z = f.z - Math.cos(.6) * back; fl.y = f.y - 4; fl.vy = 0; fl.climb = 0;
    Object.assign(RocketPup.cam, {yaw: 0, pitch: .12, dist: 6});
    for (let i = 0; i < 30; i++) { fl.y = flockIn(c.cx, c.cz).y - 4; fl.vy = 0; RocketPup.step(1, .0005); await new Promise(r => setTimeout(r, 3)); }
    return JSON.stringify(flockIn(c.cx, c.cz)); };
})();

// Where the boat circling a site (from findMark('boat')) is right now.
window.boatAt = b => { const a = 2 * Math.PI * b.r[1] + RocketPup.clock * .05 * (b.r[1] > .5 ? 1 : -1); return {x: b.x + 80 * Math.cos(a), z: b.z + 80 * Math.sin(a)}; };
