// Rufus and his rocket as glTF: node tools/export-pup.js <out.glb> [coat voxel in metres, .006]
// Runs the game's own pup.js with a stand-in for Merlin that measures each solid here instead of writing GLSL,
// turns the smooth solids into clean surfaces and wraps the furry ones in triangles, and keeps what moves (head, ears, jaw, tongue, eyelids, tail) on nodes of its own.
// The coat's relief and silver hairs follow riderMap and shadeRider in shader.js.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const out = process.argv[2], COAT = +(process.argv[3] || .006);
const {hypot, abs, max, min, floor} = Math, clamp = (x, a, b) => max(a, min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// ---- clean surfaces for the smooth solids: a profile of [radius, height, normal out, normal up] turned about the y axis
const TURN = 2 * Math.PI, arc = (n, a, b, f) => Array.from({length: n + 1}, (_, i) => f(a + (b - a) * i / n));
function lathe(profile, segs, to = (x, y, z) => [x, y, z]) {
  const P = [], N = [], quads = [], uv = [], w = segs + 1;
  profile.forEach(([r, y, nr, ny], j) => { for (let i = 0; i <= segs; i++) { const a = TURN * i / segs, c = Math.cos(a), s = Math.sin(a); P.push(to(r * c, y, r * s)); N.push(to(nr * c, ny, nr * s, true)); uv.push([i / segs, j / (profile.length - 1)]); } });
  for (let j = 0; j < profile.length - 1; j++) if (!profile[j].last) for (let i = 0; i < segs; i++) quads.push([j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i]);
  return {P, N, quads, uv};
}
const edge = (...rows) => { rows[rows.length - 1].last = true; return rows; }, segsFor = r => r > .15 ? 64 : r > .05 ? 40 : 20;
// A flat plate: an outline in y and z, given thickness along x.
function plate(line, hx) {
  const P = [], N = [], quads = [], face = (pts, n) => { const o = P.length; pts.forEach(p => { P.push(p); N.push(n); }); for (let i = 1; i < pts.length - 1; i++) quads.push([o, o + i, o + i + 1, o + i + 1]); };
  for (const s of [-1, 1]) face(line.map(([y, z]) => [s * hx, y, z]), [s, 0, 0]);
  const cy = line.reduce((a, p) => a + p[0], 0) / line.length, cz = line.reduce((a, p) => a + p[1], 0) / line.length;
  line.forEach((a, i) => { const b = line[(i + 1) % line.length], l = hypot(b[0] - a[0], b[1] - a[1]); let n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; if (n[0] * (a[0] - cy) + n[1] * (a[1] - cz) < 0) n = n.map(v => -v); face([[-hx, ...a], [hx, ...a], [hx, ...b], [-hx, ...b]], [0, ...n]); });
  return {P, N, quads};
}

// ---- the solids: [distance, material] at a point
const prim = (material, surface, f) => ({material, surface, f}), capped = (x, y) => hypot(max(x, 0), max(y, 0)) + min(max(x, y), 0);
const Merlin = {
  sphere: (r, m) => prim(m, () => lathe(arc(r > .06 ? 24 : 14, -TURN / 4, TURN / 4, a => [r * Math.cos(a), r * Math.sin(a), Math.cos(a), Math.sin(a)]), segsFor(r)), (x, y, z) => hypot(x, y, z) - r),
  box: (b, m, e = 0) => Object.assign(prim(m, () => plate([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([y, z]) => [y * (b[1] + e), z * (b[2] + e)]), b[0] + e), (x, y, z) => { x = abs(x) - b[0]; y = abs(y) - b[1]; z = abs(z) - b[2]; return hypot(max(x, 0), max(y, 0), max(z, 0)) + min(max(x, y, z), 0) - e; }), {half: b.map(v => v + e)}),
  cylinder: (r, h, m) => Object.assign(prim(m, () => lathe([...edge([0, -h, 0, -1], [r, -h, 0, -1]), ...edge([r, -h, 1, 0], [r, h, 1, 0]), ...edge([r, h, 0, 1], [0, h, 0, 1])], segsFor(r)), (x, y, z) => capped(hypot(x, z) - r, abs(y) - h)), {tube: [r, h]}),
  torus: (r, t, m) => prim(m, () => lathe(arc(16, 0, TURN, a => [r + t * Math.cos(a), t * Math.sin(a), Math.cos(a), Math.sin(a)]), 96, (x, y, z) => [x, z, y]), (x, y, z) => hypot(hypot(x, y) - r, z) - t),
  ellipsoid: (r, m) => prim(m, () => { const s = max(...r), S = lathe(arc(s > .3 ? 40 : 20, -TURN / 4, TURN / 4, a => [Math.cos(a), Math.sin(a), 0, 0]), segsFor(s)); S.N = S.P.map(p => { const n = p.map((v, i) => v / r[i]), l = hypot(...n); return n.map(v => v / l); }); S.P = S.P.map(p => p.map((v, i) => v * r[i])); return S; }, (x, y, z) => { const a = hypot(x / r[0], y / r[1], z / r[2]), b = hypot(x / r[0] ** 2, y / r[1] ** 2, z / r[2] ** 2); return a * (a - 1) / max(b, 1e-6); }),
  capsule: (a, b, r, m) => { const d = b.map((v, i) => v - a[i]), dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; const L = Math.sqrt(dd), u = d.map(v => v / L), e = abs(u[0]) < .9 ? [1, 0, 0] : [0, 1, 0], cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], c0 = cross(u, e), l0 = hypot(...c0), v = c0.map(t => t / l0), w = cross(u, v);
    const surface = () => lathe([...arc(6, -TURN / 4, 0, q => [r * Math.cos(q), r * Math.sin(q), Math.cos(q), Math.sin(q)]), ...arc(6, 0, TURN / 4, q => [r * Math.cos(q), L + r * Math.sin(q), Math.cos(q), Math.sin(q)])], 20, (x, y, z, flat) => [0, 1, 2].map(i => v[i] * x + u[i] * y + w[i] * z + (flat ? 0 : a[i])));
    return prim(m, surface, (x, y, z) => { x -= a[0]; y -= a[1]; z -= a[2]; const t = clamp((x * d[0] + y * d[1] + z * d[2]) / dd, 0, 1); return hypot(x - d[0] * t, y - d[1] * t, z - d[2] * t) - r; }); },
  group: (...children) => ({op: 'group', children}), blend: (k, ...children) => ({op: 'blend', k, children}), cut: (a, b) => ({op: 'cut', children: [a, b], surface: () => carved(a, b)}),
  place: (shape, x, y, z, yaw = 0, roll = 0, pitch = 0) => ({shape, at: [x, y, z, yaw, roll, pitch]}), hide: (hidden) => ({hidden})
};
const {materials, root} = new Function('Merlin', fs.readFileSync(path.join(__dirname, '../pup.js'), 'utf8') + '\nreturn rocketPup();')(Merlin);
const NAMES = ['White paint', 'Red paint', 'Steel', 'Chrome', 'Coat', 'Beard', 'Eye', 'Nose', 'Tongue', 'Collar', 'Gold', 'Saddle', 'Flame', 'Ears', 'Brows', 'Bib', 'Glint', 'Tag', 'Eyelid', 'Mouth'];
const FUR = m => materials[m].fur > 0;

// The two solids that are cut: the engine bell, a tube with a floor, and the fin, a plate sliced across a corner.
function carved(a, b) {
  if (b.shape.tube) { // one cylinder out of another, both along the same line; seen from the frame of the first
    const [R, h] = a.shape.tube, [r] = b.shape.tube, F = frame(a.at), depth = inward(F, outward(frame(b.at), [0, b.shape.tube[1], 0]))[1], other = inward(F, outward(frame(b.at), [0, -b.shape.tube[1], 0]))[1], up = max(depth, other) > h, floor = up ? min(depth, other) : max(depth, other), s = up ? 1 : -1;
    const S = lathe([...edge([0, -s * h, 0, -s], [R, -s * h, 0, -s]), ...edge([R, -s * h, 1, 0], [R, s * h, 1, 0]), ...edge([R, s * h, 0, s], [r, s * h, 0, s]), ...edge([r, s * h, -1, 0], [r, floor, -1, 0]), ...edge([r, floor, 0, s], [0, floor, 0, s])], 64);
    return {...S, P: S.P.map(p => outward(F, p)), N: S.N.map(n => turnOut(F, n))};
  }
  const [hx, hy, hz] = a.half, F = frame(b.at), [, by, bz] = b.shape.half; let line = [[-hy, -hz], [hy, -hz], [hy, hz], [-hy, hz]];
  const sides = [[1, by, 1], [1, by, -1], [2, bz, 1], [2, bz, -1]].map(([i, d, s]) => p => s * inward(F, [0, ...p])[i] - d);        // above 0 outside the cutter
  const across = sides.filter(f => line.some(p => f(p) > 0) && line.some(p => f(p) < 0)).map(f => line.flatMap((p, i) => { const q = line[(i + 1) % 4], u = f(p), v = f(q); return [...(u >= 0 ? [p] : []), ...(u < 0 !== v < 0 ? [p.map((t, k) => mix(t, q[k], u / (u - v)))] : [])]; }));
  const whole = field({op: 'cut', children: [a, b]}), fit = across.map(l => [max(...l.map(p => abs(whole(0, ...p)))), l]).sort((x, y) => x[0] - y[0])[0];
  if (!fit || fit[0] > .006) throw Error('the fin is not a plate with one corner sliced off any more');
  return plate(fit[1], hx);
}

// ---- live placements: the same expressions the shader runs. At rest nothing sways, and his tongue is out.
const REST = {clock: 0, wag: 0, boost: 0, lick: 1, blink: 0, mood: {x: 0, y: 0, z: 0, w: 0}, still: true}, cache = new Map();
function value(e, s) {
  if (typeof e === 'number') return e;
  if (!cache.has(e)) cache.set(e, new Function('sin', 'max', 'min', 'smoothstep', 'clock', 'wag', 'boost', 'lick', 'blink', 'mood', 'return ' + e));
  return cache.get(e)(s.still ? () => 0 : Math.sin, max, min, smoothstep, s.clock, s.wag, s.boost, s.lick, s.blink, s.mood);
}
// A frame: local = R (p - t), rows of R. Points go back by p = R' local + t.
function frame(at, s = REST) {
  const [x, y, z, a, b, c] = at.map(e => value(e, s)), turn = (p, i, j, w) => { const C = Math.cos(w), S = Math.sin(w), u = p[i], v = p[j]; p[i] = C * u + S * v; p[j] = -S * u + C * v; };
  const cols = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p => { turn(p, 0, 2, a); turn(p, 0, 1, b); turn(p, 1, 2, c); return p; });
  return {t: [x, y, z], cols};                                                    // cols[k]: where the parent's axis k lands
}
const inward = (F, p) => { const d = p.map((v, i) => v - F.t[i]); return [0, 1, 2].map(i => F.cols[0][i] * d[0] + F.cols[1][i] * d[1] + F.cols[2][i] * d[2]); };
const turnOut = (F, l) => F.cols.map(c => c[0] * l[0] + c[1] * l[1] + c[2] * l[2]), outward = (F, l) => turnOut(F, l).map((v, i) => v + F.t[i]);
function quat(F) { // of the rotation local -> parent
  const m = F.cols, t = m[0][0] + m[1][1] + m[2][2]; let q;
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); q = [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4]; }
  else { const i = m[0][0] > m[1][1] && m[0][0] > m[2][2] ? 0 : m[1][1] > m[2][2] ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = 2 * Math.sqrt(1 + m[i][i] - m[j][j] - m[k][k]); q = [0, 0, 0, (m[k][j] - m[j][k]) / s]; q[i] = s / 4; q[j] = (m[j][i] + m[i][j]) / s; q[k] = (m[k][i] + m[i][k]) / s; }
  return q;
}
let hitMat = 0; // the material of whatever field() last measured
function field(n) {
  if (n.f) return (x, y, z) => { hitMat = n.material; return n.f(x, y, z); };
  if (n.shape) { const F = frame(n.at), f = field(n.shape), [a, b, c] = F.cols, t = F.t; return (x, y, z) => { x -= t[0]; y -= t[1]; z -= t[2]; return f(a[0] * x + b[0] * y + c[0] * z, a[1] * x + b[1] * y + c[1] * z, a[2] * x + b[2] * y + c[2] * z); }; }
  const fs = n.children.map(field);
  if (n.op === 'cut') return (x, y, z) => { const a = fs[0](x, y, z), m = hitMat, b = fs[1](x, y, z); hitMat = m; return max(a, -b); };
  return (x, y, z) => { let d = fs[0](x, y, z), m = hitMat;
    for (let i = 1; i < fs.length; i++) { const e = fs[i](x, y, z), h = n.op === 'blend' ? clamp(.5 + .5 * (e - d) / n.k, 0, 1) : d < e ? 1 : 0; d = n.op === 'blend' ? mix(e, d, h) - n.k * h * (1 - h) : min(d, e); if (h <= .5) m = hitMat; }
    hitMat = m; return d; };
}

// ---- the coat
const fract = x => x - floor(x), rnd = n => fract(Math.sin(n) * 43758.5453);
function n3(x, y, z) { const i = floor(x), j = floor(y), k = floor(z), s = v => v * v * (3 - 2 * v), u = s(x - i), v = s(y - j), w = s(z - k), n = i + 57 * j + 113 * k;
  const c = o => mix(mix(rnd(n + o), rnd(n + o + 1), u), mix(rnd(n + o + 57), rnd(n + o + 58), u), v); return mix(c(0), c(113), w); }
const relief = (q, fur) => { const [x, y, z] = q; return .013 * n3(34 * x, 30 * y, 11 * z) + .011 * n3(15 * x, 15 * y, 9 * z) + .006 * n3(61 * x, 61 * y, 61 * z) - .012 + (fur - 1) * (.04 * n3(10 * x, 10 * y, 10 * z) - .012) + .007 * (n3(7 * x, 7 * y, 5 * z) - .5); };
const encode = c => c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055, light = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
function shade(q, m) { // how light the coat is at q, 0..1 as a screen shows it: the place along its row of the picture
  const [x, y, z] = q, M = materials[m], fine = n3(33 * x, 33 * y, 33 * z), // (half the silver of the game's, whose finer strands blur into the black)
    strand = n3(95 * x, 30 * y, 60 * z) + .25 * (n3(9 * x, 9 * y, 9 * z) - .5);
  return clamp(encode(clamp(mix(light(M.color), .33, .5 * M.silver * smoothstep(.58, .82, strand) || 0) * (.6 + .8 * fine) * (.62 + .76 * n3(34 * x, 30 * y, 11 * z)), 0, 1)), 0, 1);
}

// ---- triangles round a field (surface nets, each corner then pulled onto the surface)
function wrap(f, h) {
  const R = 2.1, C = .06, lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let x = -R; x < R; x += C) for (let y = -R; y < R; y += C) for (let z = -R; z < R; z += C) if (f(x, y, z) < C) [x, y, z].forEach((v, i) => { lo[i] = min(lo[i], v); hi[i] = max(hi[i], v); });
  const o = lo.map(v => v - 1.5 * C + .37 * h), n = hi.map((v, i) => Math.ceil((v + 1.5 * C - o[i]) / h) + 1), B = 8, d = new Float32Array(n[0] * n[1] * n[2]).fill(1), X = 1, Y = n[0], Z = n[0] * n[1];
  for (let k = 0; k < n[2]; k += B) for (let j = 0; j < n[1]; j += B) for (let i = 0; i < n[0]; i += B) {
    const e = f(o[0] + (i + 4) * h, o[1] + (j + 4) * h, o[2] + (k + 4) * h), far = abs(e) > 24 * h + .03;
    for (let c = k; c < min(k + B, n[2]); c++) for (let b = j; b < min(j + B, n[1]); b++) for (let a = i; a < min(i + B, n[0]); a++) d[a + b * Y + c * Z] = far ? e : f(o[0] + a * h, o[1] + b * h, o[2] + c * h); }
  const P = [], quads = [], id = new Int32Array(d.length).fill(-1);
  for (let c = 0; c < n[2] - 1; c++) for (let b = 0; b < n[1] - 1; b++) for (let a = 0; a < n[0] - 1; a++) {
    const w = a + b * Y + c * Z; let s = [0, 0, 0], m = 0, neg = 0;
    for (let q = 0; q < 8; q++) if (d[w + (q & 1) * X + (q >> 1 & 1) * Y + (q >> 2) * Z] < 0) neg++;
    if (!neg || neg === 8) continue;
    for (let q = 0; q < 8; q++) for (let ax = 0; ax < 3; ax++) if (!(q >> ax & 1)) { const p = [q & 1, q >> 1 & 1, q >> 2], u = d[w + p[0] + p[1] * Y + p[2] * Z], v = d[w + p[0] + p[1] * Y + p[2] * Z + [X, Y, Z][ax]]; if (u < 0 !== v < 0) { p[ax] += u / (u - v); s = s.map((t, i) => t + p[i]); m++; } }
    id[w] = P.length; P.push([o[0] + (a + s[0] / m) * h, o[1] + (b + s[1] / m) * h, o[2] + (c + s[2] / m) * h]);
  }
  for (let c = 1; c < n[2] - 1; c++) for (let b = 1; b < n[1] - 1; b++) for (let a = 1; a < n[0] - 1; a++) { const w = a + b * Y + c * Z;
    [[X, Y, Z], [Y, Z, X], [Z, X, Y]].forEach(([e, u, v]) => { if (d[w] < 0 !== d[w + e] < 0) { const q = [id[w - u - v], id[w - v], id[w], id[w - u]]; quads.push(d[w] < 0 ? q : q.reverse()); } }); }
  const slope = (p, e) => { const g = [0, 1, 2].map(i => { const a = p.slice(), b = p.slice(); a[i] += e; b[i] -= e; return (f(...a) - f(...b)) / (2 * e); }); return g; };
  for (const p of P) for (let i = 0; i < 3; i++) { const g = slope(p, .2 * h), v = f(...p), s = clamp(v / max(g[0] ** 2 + g[1] ** 2 + g[2] ** 2, .3), -.4 * h, .4 * h); for (let k = 0; k < 3; k++) p[k] -= s * g[k]; }
  return {P, N: P.map(p => { const g = slope(p, .35 * h), l = hypot(...g) || 1; return g.map(v => v / l); }), quads};
}

// ---- the parts
const [rocket, body, collar, hidden] = root.children, poise = hidden.hidden, neck = poise.at.slice(0, 3), head = poise.shape.shape, H = head.children, jaw = H[10], back = neck.map(v => -v);
const shifted = n => ({shape: n, at: [...back, 0, 0, 0]}), moved = n => ({...n, at: n.at.map((v, i) => i > 2 ? v : typeof v === 'string' ? `(${v})+(${back[i]})` : v + back[i])});
const tail = body.children[body.children.length - 1], bare = {...body, children: body.children.slice(0, -1)};
const node = (name, at, solids, children = []) => ({name, at, solids, children});
const tree = node('Rufus on a Rocket', null, [], [
  node('Rufus', null, [], [
    node('Body', null, [bare]), node('Collar', null, [collar]), node('Tail', tail.at, [tail.shape]),
    node('Head', poise.at, [H[0], H[3], H[4], H[7], H[8], H[9]].map(shifted), [
      node('Ear.L', moved(H[1]).at, [H[1].shape]), node('Ear.R', moved(H[2]).at, [H[2].shape]),
      node('Eyelid.L', moved(H[5]).at, [H[5].shape]), node('Eyelid.R', moved(H[6]).at, [H[6].shape]),
      node('Jaw', moved(jaw).at, jaw.shape.children.slice(0, 2), [node('Tongue', jaw.shape.children[2].at, [jaw.shape.children[2].shape])])])]),
  node('Rocket', null, [rocket])]);
const solidsOf = (n, chain = []) => n.op === 'group' ? n.children.flatMap(c => solidsOf(c, chain)) : n.shape ? solidsOf(n.shape, [...chain, frame(n.at)]) : [{n, chain}];
const furry = n => n.f ? FUR(n.material) : furry(n.shape || n.children[0]);
const first = n => n.f ? n : first(n.shape || n.children[0]);
let tris = 0, ribbon = null; // ribbon: where on the collar each spot of its picture lies
function build(nd, outer) {
  const chain = nd.at ? [...outer, frame(nd.at)] : outer, bins = nd.bins = new Map();
  const all = nd.solids.flatMap(q => solidsOf(q)), apart = all.map(s => { const f = field(s.n); return p => f(...s.chain.reduce((q, F) => inward(F, q), p)); }), others = nd.name === 'Rocket' && apart;
  for (const s of all) {
    const base = field(s.n), fur = furry(s.n), whole = [...chain, ...s.chain], world = l => whole.reduceRight((p, F) => outward(F, p), l), here = l => s.chain.reduceRight((p, F) => outward(F, p), l);
    const f = fur ? (x, y, z) => { const d = base(x, y, z), m = hitMat; if (d > .08 || d < -.08) return d; const p = here([x, y, z]); if (apart.some((g, i) => all[i] !== s && g(p) < d)) { hitMat = m; return d; } // the coat lies flat where the eye or the nose is nearer
      const r = d - relief(world([x, y, z]), materials[m].fur); hitMat = m; return r; } : base;
    const flag = !fur && materials[first(s.n).material].flag, clean = !fur && s.n.surface && s.n.surface();
    const {P, N, quads, uv} = clean || wrap(f, COAT), W = P.map(world), place = P.map(here), turn = N.map(l => s.chain.reduceRight((p, F) => turnOut(F, p), l));
    const seen = new Map();
    for (const q of quads) {
      let m = first(s.n).material; if (!clean) { base(...[0, 1, 2].map(i => (P[q[0]][i] + P[q[1]][i] + P[q[2]][i] + P[q[3]][i]) / 4)); m = hitMat; }
      const bin = bins.get(m) || bins.set(m, {p: [], n: [], uv: [], i: []}).get(m);
      const at = q.map(v => { const key = m + '/' + v; if (!seen.has(key)) { seen.set(key, bin.p.length / 3); bin.p.push(...place[v]); bin.n.push(...turn[v]);
        if (FUR(m)) bin.uv.push((.5 + (WIDE - 1) * shade(W[v], m)) / WIDE, (ROWS.indexOf(m) * 4 + 2) / HIGH); else if (flag) { bin.uv.push(uv[v][0], (32.5 + 63 * uv[v][1]) / HIGH); ribbon = ribbon || {point: (u, v) => world([(.112 + .022 * Math.cos(TURN * v)) * Math.cos(TURN * u), (.112 + .022 * Math.cos(TURN * v)) * Math.sin(TURN * u), .022 * Math.sin(TURN * v)])}; } } return seen.get(key); });
      const D = (a, b) => hypot(...P[q[a]].map((v, i) => v - P[q[b]][i]));
      for (const t of D(0, 2) <= D(1, 3) ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]) { const [a, b, c] = t.map(k => P[q[k]]), u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]), x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        if (hypot(...x) < 1e-12 || others && others.some((f, i) => all[i] !== s && t.every(k => f(place[q[k]]) < 1e-6))) continue; // nor what lies buried in the rest of the rocket
        const n = t.reduce((a, k) => a.map((w, i) => w + N[q[k]][i]), [0, 0, 0]), out = x[0] * n[0] + x[1] * n[1] + x[2] * n[2] > 0; bin.i.push(...(out ? t : [t[0], t[2], t[1]]).map(k => at[k])); tris++; }
    }
  }
  nd.children.forEach(c => build(c, chain));
}

// ---- the coat's picture: a row of light to dark for each kind of fur, and below them the collar unrolled
const ROWS = materials.map((m, i) => i).filter(FUR), WIDE = 1024, HIGH = 96;
function picture() {
  const px = Buffer.alloc((WIDE * 3 + 1) * HIGH), crc = b => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) { const r = y >> 2; let c = [0, 0, 0];
    if (r < ROWS.length) { const b = materials[ROWS[r]].color, L = light(b), v = x / (WIDE - 1), lin = v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, grey = clamp((lin - L * 1.5) / .2, 0, 1); c = b.map(t => encode(clamp(lin * mix(t / L, 1, grey), 0, 1))); }
    else if (y >= 32) { const q = ribbon.point((x + .5) / WIDE, (y - 32) / 63), a = Math.atan2(q[0], q[2] - .155) * 2.4, t = fract(a); // starred blue fields between red and white stripes, as shadeRider draws them
      c = (t < .34 ? (Math.sin(a * 74) * Math.sin(q[1] * 190) > .8 ? [.85, .85, .85] : [.03, .06, .3]) : fract(a * 7) > .5 ? [.85, .85, .85] : [.6, .03, .04]).map(encode); }
    c.forEach((v, i) => { px[y * (WIDE * 3 + 1) + 1 + x * 3 + i] = Math.round(255 * v); }); }
  const chunk = (t, d) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, d.length + 8)), d.length + 8); return b; }, ih = Buffer.alloc(13); ih.writeUInt32BE(WIDE); ih.writeUInt32BE(HIGH, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- glTF
const g = {asset: {version: '2.0', generator: 'Rufus on a Rocket, tools/export-pup.js'}, extensionsUsed: ['KHR_materials_emissive_strength'], scene: 0, scenes: [{nodes: [0]}], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [], animations: [],
  textures: [{source: 0, sampler: 0}], samplers: [{magFilter: 9729, minFilter: 9729, wrapS: 33071, wrapT: 33071}], images: []};
const chunks = []; let size = 0;
const view = (buf, target) => { const b = Buffer.from(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength), pad = -b.length & 3; g.bufferViews.push({buffer: 0, byteOffset: size, byteLength: b.length, ...(target && {target})}); chunks.push(b, Buffer.alloc(pad)); size += b.length + pad; return g.bufferViews.length - 1; };
const accessor = (arr, type, w, target, bounds) => { const a = {bufferView: view(arr, target), componentType: arr instanceof Uint32Array ? 5125 : 5126, count: arr.length / w, type};
  if (bounds) { a.min = Array(w).fill(Infinity); a.max = Array(w).fill(-Infinity); arr.forEach((v, i) => { a.min[i % w] = min(a.min[i % w], v); a.max[i % w] = max(a.max[i % w], v); }); } g.accessors.push(a); return g.accessors.length - 1; };
const matOf = new Map(), material = m => { if (!matOf.has(m)) { const M = materials[m], pic = FUR(m) || M.flag, metal = {2: .7, 3: 1, 10: 1}[m] || 0; matOf.set(m, g.materials.length);
  g.materials.push({name: NAMES[m], pbrMetallicRoughness: {baseColorFactor: pic ? [1, 1, 1, 1] : [...M.color, 1], ...(pic && {baseColorTexture: {index: 0}}), metallicFactor: metal, roughnessFactor: FUR(m) ? .85 : m === 6 ? .06 : +clamp(1 - .9 * (M.gloss || 0), .08, .9).toFixed(2)}, ...(M.glow && {emissiveFactor: M.color, extensions: {KHR_materials_emissive_strength: {emissiveStrength: M.glow}}})}); } return matOf.get(m); };
function write(nd) {
  const e = {name: nd.name}, i = g.nodes.push(e) - 1; nd.index = i;
  if (nd.at) { const F = frame(nd.at); e.translation = F.t; e.rotation = quat(F); }
  if (nd.bins.size) e.mesh = g.meshes.push({name: nd.name, primitives: [...nd.bins].map(([m, b]) => ({attributes: {POSITION: accessor(new Float32Array(b.p), 'VEC3', 3, 34962, true), NORMAL: accessor(new Float32Array(b.n), 'VEC3', 3, 34962), ...(b.uv.length && {TEXCOORD_0: accessor(new Float32Array(b.uv), 'VEC2', 2, 34962)})}, indices: accessor(new Uint32Array(b.i), 'SCALAR', 1, 34963), material: material(m)}))}) - 1;
  if (nd.children.length) e.children = nd.children.map(write);
  return i;
}
// Every sway in pup.js beats a whole number of times in 2 pi seconds, so clips that long loop without a seam.
const shut = (t, at) => { t -= at; return t < 0 ? 0 : t < .05 ? t / .05 : t < .09 ? 1 : max(0, 1 - (t - .09) / .08); }, none = {x: 0, y: 0, z: 0, w: 0}, LOOP = 2 * Math.PI;
const clips = {
  Ride: [LOOP, t => ({clock: t, wag: 10 * t, boost: 0, lick: 1, blink: max(shut(t, 1.6), shut(t, 4.4), shut(t, 4.75)), mood: none})],
  Boost: [LOOP, t => ({clock: t, wag: 20 * t, boost: 1, lick: 1.35, blink: shut(t, 3), mood: none})],
  Howl: [3.2, t => { const h = clamp(min(t - .3, 2.8 - t) * 4, 0, 1); return {clock: t, wag: 10 * t, boost: 0, lick: 1 - smoothstep(0, .3, t) + smoothstep(2.8, 3.2, t), blink: 0, mood: {...none, y: h}}; }]
};
build(tree, []); write(tree);
const live = []; (function find(n) { if (n.at && n.at.some(v => typeof v === 'string')) live.push(n); n.children.forEach(find); })(tree);
for (const [name, [secs, state]] of Object.entries(clips)) {
  const n = Math.ceil(secs * 40), times = Float32Array.from({length: n + 1}, (_, i) => i / n * secs), clock = accessor(times, 'SCALAR', 1, 0, true), a = {name, samplers: [], channels: []};
  for (const nd of live) { const T = [], Q = []; let was = null; for (const t of times) { const F = frame(nd.at, state(t)); let q = quat(F); if (was && q.reduce((s, v, i) => s + v * was[i], 0) < 0) q = q.map(v => -v); was = q; T.push(...F.t); Q.push(...q); }
    for (const [p, v, k] of [['translation', T, 3], ['rotation', Q, 4]]) if (v.some((x, i) => abs(x - v[i % k]) > 1e-6) || p === 'rotation') { a.channels.push({sampler: a.samplers.length, target: {node: nd.index, path: p}}); a.samplers.push({input: clock, output: accessor(new Float32Array(v), k === 3 ? 'VEC3' : 'VEC4', k), interpolation: 'LINEAR'}); } 
  }
  g.animations.push(a);
}
g.images.push({name: 'Rufus coat', mimeType: 'image/png', bufferView: view(picture())}); g.buffers.push({byteLength: size});
let json = Buffer.from(JSON.stringify(g)); json = Buffer.concat([json, Buffer.alloc(-json.length & 3, 32)]);
const u32 = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeUInt32LE(x, 4 * i)); return b; };
fs.writeFileSync(out, Buffer.concat([u32(0x46546c67, 2, 28 + json.length + size, json.length, 0x4e4f534a), json, u32(size, 0x4e4942), ...chunks]));
console.log(path.basename(out), tris, 'triangles', (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
