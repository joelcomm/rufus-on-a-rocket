// World atlas: slow climate fields that decide which biome lies where. Temperature, rainfall,
// coastline and mountain ranges each drift over tens of kilometres, so neighbouring biomes are
// always plausible (snow never borders desert). SPAN sets how far apart they lie: smaller brings
// the next biome sooner.
// The fields are baked into three data textures for the shader and sampled directly for the HUD.
const World = (() => {
  const SPAN = .65;
  const seed = (Number(new URLSearchParams(location.search).get('seed')) || 7) | 0;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  function hash(ix, iz, s) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(s + seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 8) / 16777216;
  }
  function noise(x, z, s) {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  // Fractal noise in about [-1, 1].
  function fbm(x, z, s, octaves) {
    let sum = 0, amp = 1, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * (2 * noise(x, z, s + i * 101) - 1); norm += amp;
      x = x * 2.03 + 17.7; z = z * 2.03 - 9.3; amp *= .5;
    }
    return sum / norm;
  }

  // Climate without settlements. Wavelengths in km, before SPAN.
  function climate(x, z, o) {
    const X = x / (1000 * SPAN), Z = z / (1000 * SPAN);
    o.s = fbm(X / 22, Z / 22, 11, 4) * 2.1 + .1;                    // shore coordinate: land above zero
    o.T = clamp(.5 + 1.3 * fbm(X / 38 + 5.2, Z / 38 - 1.7, 23, 2), 0, 1);
    o.W = clamp(.5 + 1.3 * fbm(X / 27 - 3.1, Z / 27 + 8.4, 37, 2), 0, 1);
    const chain = 1 - Math.abs(fbm(X / 20, Z / 20, 41, 3)) * 3.6;   // ranges follow the creases of a slow field
    const massif = sstep(-.12, .22, fbm(X / 34 + 2.2, Z / 34, 43, 2));
    o.mtn = sstep(.35, .9, chain) * massif * sstep(.08, .3, o.s);
    o.hills = .035 + .1 * sstep(-.25, .35, fbm(X / 8, Z / 8, 47, 2));
    o.isl = sstep(-.02, .28, fbm(X / 13, Z / 13, 53, 2)) * sstep(-.06, -.22, o.s);
    return o;
  }

  // Cities and towns sit at jittered grid sites that pass a suitability test.
  const sites = new Map(), probe = {};
  function site(ix, iz, size, salt, chance, rmin, rmax, maxMtn) {
    const key = salt + ':' + ix + ':' + iz;
    let found = sites.get(key);
    if (found === undefined) {
      found = null;
      if (hash(ix, iz, salt) < chance) {
        const x = (ix + .2 + .6 * hash(ix, iz, salt + 1)) * size, z = (iz + .2 + .6 * hash(ix, iz, salt + 2)) * size;
        climate(x, z, probe);
        if (probe.s > .07 && probe.mtn < maxMtn && probe.T > .06)
          found = {x, z, r: mix(rmin, rmax, hash(ix, iz, salt + 3))};
      }
      if (sites.size > 20000) sites.clear();
      sites.set(key, found);
    }
    return found;
  }
  const levels = [
    {size: 6500, salt: 301, chance: .6, rmin: 900, rmax: 1700, maxMtn: .1, town: false, cx: NaN, cz: NaN, near: []},
    {size: 2600, salt: 401, chance: .45, rmin: 450, rmax: 700, maxMtn: .4, town: true, cx: NaN, cz: NaN, near: []}
  ];
  function settled(x, z) {
    const wobble = 1 + .28 * fbm(x / 650, z / 650, 59, 2);
    let u = 0;
    for (const lv of levels) {
      const cx = Math.floor(x / lv.size), cz = Math.floor(z / lv.size);
      if (cx !== lv.cx || cz !== lv.cz) {   // neighbouring sites change only when the point crosses a cell
        lv.cx = cx; lv.cz = cz; lv.near.length = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const c = site(cx + dx, cz + dz, lv.size, lv.salt, lv.chance, lv.rmin, lv.rmax, lv.maxMtn);
          if (c) lv.near.push(c);
        }
      }
      for (const c of lv.near) {
        const d = Math.hypot(x - c.x, z - c.z) / c.r * wobble;
        u = Math.max(u, lv.town ? .58 * sstep(1, .25, d) : .38 * sstep(1.7, 1.05, d) + .62 * sstep(1, .15, d));
      }
    }
    return u;
  }

  // Rivers follow the creases of a slow field. Returns the distance in metres to the nearest one
  // (signed: which bank), from the field's value and how fast it changes.
  const course = (X, Z) => fbm(X / 9 + 1.3 + .05 * fbm(X / 1.1, Z / 1.1, 89, 1), Z / 9 - 4.1 + .05 * fbm(X / 1.1 + 7, Z / 1.1, 97, 1), 83, 2);
  function river(X, Z) {
    const e = .04, c = course(X, Z), gx = (course(X + e, Z) - c) / e, gz = (course(X, Z + e) - c) / e;
    return clamp(c / Math.max(Math.hypot(gx, gz), .02) * 1000 * SPAN, -600, 600);
  }

  // Everything the shader needs at one point.
  function sample(x, z, o = {}) {
    climate(x, z, o);
    const X = x / (1000 * SPAN), Z = z / (1000 * SPAN), {s, T, W, mtn} = o;
    const land = sstep(-.01, .04, s);
    o.urban = settled(x, z) * sstep(.012, .05, s) * (1 - sstep(.15, .45, mtn));
    // a river is widest in the lowlands, narrows toward its source in the hills and dries up in the desert
    o.river = river(X, Z);
    o.bed = 12 * sstep(.005, .05, s) * (1 - sstep(.12, .42, mtn)) * (1 - sstep(.3, .7, sstep(.58, .74, T) * sstep(.52, .36, W))) * sstep(.08, .2, T);
    o.desert = sstep(.58, .74, T) * sstep(.52, .36, W) * land;
    o.meadow = sstep(.02, .26, fbm(X / 15 + 7, Z / 15, 61, 2)) * sstep(.24, .34, T) * sstep(.74, .62, T) * sstep(.26, .4, W) * land * (1 - sstep(.1, .35, mtn));
    o.farm = land * sstep(.05, .13, s) * (1 - sstep(.1, .5, o.desert)) * sstep(.2, .32, T) * (1 - sstep(.08, .3, mtn)) *
      sstep(-.14, .12, fbm(X / 10, Z / 10 + 3, 67, 2)) * (1 - o.meadow) * (1 - sstep(.3, .6, o.urban));
    let forest = sstep(.4, .62, W + .3 * fbm(X / 4.5, Z / 4.5, 71, 3)) * (1 - .93 * o.farm) * (1 - .92 * o.meadow);
    forest = Math.max(forest, .05 + .06 * o.meadow) * (1 - sstep(.15, .55, o.desert)) * land * (1 - sstep(.25, .5, o.urban));
    o.forest = Math.max(forest, .3 * sstep(.08, .2, o.urban) * (1 - .7 * sstep(.45, .7, o.urban)));
    o.lush = mix(clamp(.12 + .62 * W - .4 * o.desert, 0, 1), 1, o.meadow);
    o.rug = (s > 0 ? o.hills + .8 * mtn : .5 * o.hills) * (1 - .8 * sstep(.05, .3, o.urban)) * (1 - .5 * o.farm);
    o.rug = Math.max(o.rug, .3 * o.isl);
    o.elev = s > 0 ? 10 * sstep(0, .03, s) + 140 * Math.pow(Math.min(s, 1.2), 1.3) + 210 * mtn : mix(Math.max(-160, s * 520), -16, .85 * o.isl);
    // the river runs along the floor of a broad valley: level ground, clear of buildings (flagged by a negative urban value)
    const flow = sstep(1, 5, o.bed), reach = Math.abs(o.river), plain = flow * sstep(300, 125, reach);
    if (plain > 0) {
      o.rug *= 1 - plain;
      o.elev -= flow * sstep(340, 0, reach) * Math.min(20, .5 * Math.max(o.elev - 4, 0));
      o.urban = o.urban * (1 - plain) - .2 * plain;
    }
    return o;
  }

  // Fills rows of the two atlas textures until the time budget runs out; true when complete.
  const scratch = {};
  function bake(job, size, texel, bufA, bufB, bufC, budget) {
    const start = performance.now();
    while (job.row < size) {
      const z = job.cz + (job.row - size / 2 + .5) * texel;
      for (let i = 0, k = job.row * size * 4; i < size; i++, k += 4) {
        const o = sample(job.cx + (i - size / 2 + .5) * texel, z, scratch);
        bufA[k] = o.elev; bufA[k + 1] = o.rug; bufA[k + 2] = o.urban; bufA[k + 3] = o.T;
        bufB[k] = o.desert; bufB[k + 1] = o.farm; bufB[k + 2] = o.forest; bufB[k + 3] = o.lush;
        bufC[k] = o.river; bufC[k + 1] = o.bed; bufC[k + 2] = o.W; bufC[k + 3] = o.mtn;
      }
      job.row++;
      if (performance.now() - start > budget) break;
    }
    return job.row >= size;
  }

  const names = {
    ocean: 'Open Ocean', islands: 'Island Chain', city: 'City', town: 'Town', peaks: 'Frozen Peaks', mountains: 'Mountains',
    desert: 'Desert', winter: 'Winter Wonderland', countryside: 'Countryside', meadow: 'Spring Meadows', forest: 'Forest',
    coast: 'Coast', grassland: 'Rolling Grassland'
  };
  function biome(o) {
    if (o.s < -.05) return o.isl > .5 ? 'islands' : 'ocean';
    if (o.urban > .68) return 'city';
    if (o.urban > .25) return 'town';
    if (o.mtn > .35) return o.T < .25 ? 'peaks' : 'mountains';
    if (o.desert > .5) return 'desert';
    if (o.T < .2) return 'winter';
    if (o.farm > .5) return 'countryside';
    if (o.meadow > .5) return 'meadow';
    if (o.forest > .5) return 'forest';
    if (o.s < .06) return 'coast';
    return 'grassland';
  }
  // Nearest place of a given biome, searching outward in rings.
  function find(key, x = 0, z = 0) {
    const o = {};
    for (let ring = 0; ring < 400; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
      const px = x + dx * 600, pz = z + dz * 600;
      if (biome(sample(px, pz, o)) === key) return {x: px, z: pz};
    }
    return null;
  }
  return {sample, bake, biome, names, find};
})();
