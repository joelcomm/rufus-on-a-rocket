// Bakes a real city into the images the shader reads (see "the surveyed city" in shader.js).
//
//   node tools/bake-city.js <city> <data dir> <elevation dir> <out dir>
//
// city: sf or paris (see CITIES below for what each expects in its data dir).
// elevation dir: the zoom 11 Terrain Tiles covering the city, as raw 256 × 256 RGB files named t_<x>_<y>.rgb.
// out dir: receives city.rgb, top.rgb and, where the city has water or mapped greenery, land.rgb (raw RGB,
//   south row first) and city.json; tools/pack-city.py turns the raw files into images.
//
// city image, 4 m to a texel:
//   R  distance to the nearest outside wall, negative indoors: (R - 128) / 8 metres
//   G  low eight bits of the roof's height above the sea in half metres (the roof of the nearest building)
//   B  the two high bits of that height, then six bits of distance to the kerb: ((B & 63) - 32) / 2 metres
// top image, 16 m to a texel:
//   R  the tallest roof within 16 m, in 2 m steps rounded up     B  the same within 128 m
//   G  how much of the cell is open ground (neither building nor street)
// land image, 8 m to a texel:
//   R  distance to the water's edge, negative on the water: (R - 128) / 4 metres     G  tree cover
const fs = require('fs'), path = require('path');
const [, , CITY, DATA, DEM, OUT] = process.argv;
const R = 6378137, RAD = Math.PI / 180, CIRC = 2 * Math.PI * R, ZOOM = 11, N = 256 * 2 ** ZOOM;
const files = re => fs.readdirSync(DATA).filter(f => re.test(f)).map(f => JSON.parse(fs.readFileSync(path.join(DATA, f))));
const parts = (g, single) => !g ? [] : g.type === single ? [g.coordinates] : g.coordinates;
// Each city reads its own sources and hands over buildings (polygons, height in metres), streets (lines,
// half the roadway's width), water and greenery (polygons). Coordinates are longitude, latitude.
const CITIES = {
  // San Francisco, from data.sf.gov: b_*.json are pages of Building Footprints (dataset ynuv-fyni: "shape",
  // "hgt_median_m"); streets.json is the street centre lines (3psu-pn9h: "line", "classcode", "layer", "active").
  sf: {name: 'San Francisco', west: -122.5160, south: 37.7040, width: 3536, height: 3608, lat: 37.77,
    read(add) {
      for (const page of files(/^b_\d+\.json$/)) for (const row of page) { const h = Number(row.hgt_median_m); add.building(parts(row.shape, 'Polygon'), h > 0 ? h : 6); }
      const HALF = {1: 11, 2: 9.5, 3: 8, 4: 7, 5: 6, 6: 4.5, 0: 3.5};
      for (const row of files(/^streets\.json$/)[0]) {
        const layer = row.layer || '';
        if (!row.line || row.active === false || /^PAPER|PSEUDO|UPROW|PARKING/.test(layer)) continue;
        let hw = HALF[row.classcode] || 3;
        if (/^PARKS/.test(layer)) hw = Math.min(hw, 4.5);
        if (/^PRIVATE/.test(layer)) hw = Math.min(hw, 3.5);
        if (/PEDESTRI/.test(layer)) hw = 2.5;
        add.street(parts(row.line, 'LineString'), hw);
      }
    }},
  // Paris and its near suburbs, from IGN's BD TOPO (data.geopf.fr WFS, as GeoJSON pages): b_* batiment
  // ("hauteur"), r_* troncon_de_route ("largeur_de_chaussee"), w_* surface_hydrographique, g_* zone_de_vegetation.
  paris: {name: 'Paris', west: 2.225, south: 48.812, width: 3584, height: 2592, lat: 48.86, look: 1, iron: [2.29449, 48.85826, 75],
    read(add) {
      let foot = null;
      for (const page of files(/^b_\d+\.json$/)) for (const {geometry, properties: p} of page.features) {
        if (/projet|construction|ruine/i.test(p.etat_de_l_objet || '')) continue;
        const polys = parts(geometry, 'Polygon');
        if (p.nature === 'Tour, donjon' && polys.length && Math.hypot((polys[0][0][0][0] - 2.2945) * 73, (polys[0][0][0][1] - 48.8583) * 111) < .25) { if (p.hauteur > 50 && p.hauteur < 80) foot = polys[0][0]; continue; }
        add.building(polys, p.hauteur > 0 ? p.hauteur : p.nombre_d_etages > 0 ? 3 * p.nombre_d_etages : 10);
      }
      if (foot) {   // the Eiffel Tower is surveyed as four blocks; give it its sweep instead, as a stack of shrinking squares
        const cx = foot.reduce((s, c) => s + c[0], 0) / foot.length, cz = foot.reduce((s, c) => s + c[1], 0) / foot.length;
        const PROFILE = [[0, 62], [57, 33], [115, 19], [200, 9.5], [276, 7.5], [300, 3], [324, 1.5]];   // height, half-width
        for (let h = 12; h <= 324; h += 12) {
          const k = PROFILE.findIndex(q => q[0] >= h), [h0, w0] = PROFILE[k - 1], [h1, w1] = PROFILE[k], w = w0 * (w1 / w0) ** ((h - h0) / (h1 - h0)) / 49;
          add.building([[foot.map(c => [cx + (c[0] - cx) * w, cz + (c[1] - cz) * w])]], h);
        }
      }
      for (const page of files(/^r_\d+\.json$/)) for (const {geometry, properties: p} of page.features) {
        if (Number(p.position_par_rapport_au_sol) < 0 || /Sentier|Escalier|Chemin/.test(p.nature)) continue;   // tunnels and footpaths
        add.street(parts(geometry, 'LineString'), Math.max((p.largeur_de_chaussee || 0) / 2, p.nature === 'Type autoroutier' ? 5 : 3));
      }
      for (const page of files(/^w_\d+\.json$/)) for (const {geometry, properties: p} of page.features) if (!(Number(p.position_par_rapport_au_sol) < 0)) add.water(parts(geometry, 'Polygon'));
      for (const page of files(/^g_\d+\.json$/)) for (const {geometry} of page.features) add.green(parts(geometry, 'Polygon'));
    }}
};
const place = CITIES[CITY];
if (!place) throw Error('unknown city: ' + CITY);
const WEST = place.west, SOUTH = place.south, MPP = 4, W = place.width, H = place.height, KB = Math.cos(place.lat * RAD);
const CLOSE = 2, REACH = 16;                       // gaps narrower than CLOSE are built over · how far the wall distance is kept
const northing = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)), N0 = northing(SOUTH);
const px = lon => (lon - WEST) * RAD * R * KB, pz = lat => (northing(lat) - N0) * KB;

// ---- the ground, exactly as earth.js and the shader make it from the same tiles
const tiles = new Map();
function pixel(ix, iy) {
  const key = (ix >> 8) + '_' + (iy >> 8);
  let t = tiles.get(key);
  if (!t) { t = fs.readFileSync(path.join(DEM, 't_' + key + '.rgb')); tiles.set(key, t); }
  const k = (((iy & 255) << 8) | (ix & 255)) * 3;
  return t[k] * 256 + t[k + 1] - 32768;
}
function smooth(lon, lat) {
  const gx = (lon / 360 + .5) * N - .5, gy = (.5 - northing(lat) / CIRC) * N - .5, ix = Math.round(gx), iy = Math.round(gy), tx = gx - ix, ty = gy - iy;
  const wx = [.5 * (.5 - tx) * (.5 - tx), .75 - tx * tx, .5 * (.5 + tx) * (.5 + tx)], wy = [.5 * (.5 - ty) * (.5 - ty), .75 - ty * ty, .5 * (.5 + ty) * (.5 + ty)];
  let sum = 0;
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) sum += wx[i] * wy[j] * pixel(ix + i - 1, iy + j - 1);
  return sum;
}
const shore = h => h > 0 ? h * h / (h + 5) : -h * h / (5 - h);
const ground = (lon, lat) => { const h = smooth(lon, lat); return Math.max(shore(h > .5 ? Math.max(h, .6) : Math.min(h, -5)), 0); };

// ---- what the city is made of
const buildings = [], streets = [], water = [], green = [];
const project = polys => polys.map(poly => poly.map(ring => { const a = new Float64Array(ring.length * 2); ring.forEach((c, i) => { a[2 * i] = px(c[0]); a[2 * i + 1] = pz(c[1]); }); return a; })).flat();
const flat = (list, polys) => { const rings = project(polys); if (rings.length) list.push(rings); };
place.read({
  building(polys, height) {
    const rings = project(polys);
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, lon = 0, lat = 0, n = 0;
    for (const a of rings) for (let k = 0; k < a.length; k += 2) { minx = Math.min(minx, a[k]); maxx = Math.max(maxx, a[k]); minz = Math.min(minz, a[k + 1]); maxz = Math.max(maxz, a[k + 1]); }
    for (const poly of polys) for (const ring of poly) for (const c of ring) { lon += c[0]; lat += c[1]; n++; }
    if (!n || maxx < 0 || minx > W * MPP || maxz < 0 || minz > H * MPP) return;
    buildings.push({rings, minx, maxx, minz, maxz, roof: ground(lon / n, lat / n) + Math.max(height, 2.5)});
  },
  street(lines, half) { for (const line of lines) streets.push({line, half}); },
  water(polys) { flat(water, polys); },
  green(polys) { flat(green, polys); }
});
console.log(buildings.length, 'buildings');

// Calls each(texel) for every texel whose centre lies inside the rings.
function fill(rings, each) {
  let minz = 1e9, maxz = -1e9;
  for (const a of rings) for (let k = 1; k < a.length; k += 2) { minz = Math.min(minz, a[k]); maxz = Math.max(maxz, a[k]); }
  const j0 = Math.max(0, Math.ceil(minz / MPP - .5)), j1 = Math.min(H - 1, Math.floor(maxz / MPP - .5));
  for (let j = j0; j <= j1; j++) {
    const z = (j + .5) * MPP, xs = [];
    for (const a of rings) for (let k = 0; k + 3 < a.length; k += 2) {
      const z1 = a[k + 1], z2 = a[k + 3];
      if ((z1 <= z) !== (z2 <= z)) xs.push(a[k] + (z - z1) * (a[k + 2] - a[k]) / (z2 - z1));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] / MPP - .5)), i1 = Math.min(W - 1, Math.floor(xs[k + 1] / MPP - .5));
      for (let i = i0; i <= i1; i++) each(j * W + i);
    }
  }
}
// which texel centres are indoors, and in which building
const owner = new Int32Array(W * H).fill(-1);
buildings.forEach((b, id) => fill(b.rings, k => { const o = owner[k]; if (o < 0 || buildings[o].roof < b.roof) owner[k] = id; }));

// is a point inside any building?
const CELL = 32, GW = Math.ceil(W * MPP / CELL), GH = Math.ceil(H * MPP / CELL), grid = Array.from({length: GW * GH}, () => []);
buildings.forEach((b, id) => {
  for (let j = Math.max(0, Math.floor(b.minz / CELL)); j <= Math.min(GH - 1, Math.floor(b.maxz / CELL)); j++)
    for (let i = Math.max(0, Math.floor(b.minx / CELL)); i <= Math.min(GW - 1, Math.floor(b.maxx / CELL)); i++) grid[j * GW + i].push(id);
});
function indoors(x, z) {
  const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
  if (i < 0 || j < 0 || i >= GW || j >= GH) return false;
  for (const id of grid[j * GW + i]) {
    const b = buildings[id];
    if (x < b.minx || x > b.maxx || z < b.minz || z > b.maxz) continue;
    let inside = false;
    for (const a of b.rings) for (let k = 0; k + 3 < a.length; k += 2) {
      const z1 = a[k + 1], z2 = a[k + 3];
      if ((z1 <= z) !== (z2 <= z) && x < a[k] + (z - z1) * (a[k + 2] - a[k]) / (z2 - z1)) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

// Squared distance from every texel centre to the nearest piece of outside wall, and to the nearest
// piece of wall shared with a neighbour (or facing one across a gap too narrow to keep).
const wall = new Float32Array(W * H).fill(REACH * REACH), wallOf = new Int32Array(W * H).fill(-1);
const party = new Float32Array(W * H).fill(1e9), partyOf = new Int32Array(W * H).fill(-1);
function spread(ax, az, bx, bz, reach, dist, of, id) {
  const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - reach) / MPP - .5)), i1 = Math.min(W - 1, Math.floor((Math.max(ax, bx) + reach) / MPP - .5));
  const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - reach) / MPP - .5)), j1 = Math.min(H - 1, Math.floor((Math.max(az, bz) + reach) / MPP - .5));
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const qx = (i + .5) * MPP - ax, qz = (j + .5) * MPP - az, t = Math.min(1, Math.max(0, (qx * dx + qz * dz) / l2)), ex = qx - t * dx, ez = qz - t * dz, d = ex * ex + ez * ez;
    if (d < dist[j * W + i]) { dist[j * W + i] = d; of[j * W + i] = id; }
  }
}
let kept = 0, shared = 0;
buildings.forEach((b, id) => {
  for (const a of b.rings) for (let k = 0; k + 3 < a.length; k += 2) {
    const x1 = a[k], z1 = a[k + 1], dx = a[k + 2] - x1, dz = a[k + 3] - z1, len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const n = Math.ceil(len / 2), nx = dz / len * CLOSE, nz = -dx / len * CLOSE;
    for (let s = 0; s < n; s++) {
      const ax = x1 + dx * s / n, az = z1 + dz * s / n, bx = x1 + dx * (s + 1) / n, bz = z1 + dz * (s + 1) / n, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (indoors(mx + nx, mz + nz) && indoors(mx - nx, mz - nz)) { shared++; spread(ax, az, bx, bz, 1.5, party, partyOf, id); }
      else { kept++; spread(ax, az, bx, bz, REACH, wall, wallOf, id); }
    }
  }
});
console.log(kept, 'pieces of outside wall,', shared, 'shared');
for (let k = 0; k < W * H; k++) if (owner[k] < 0 && party[k] < Math.min(wall[k], 2.25)) owner[k] = partyOf[k];   // a closed gap is indoors

// ---- streets: distance to the kerb
const kerb = new Float32Array(W * H).fill(16);
let lanes = 0;
for (const {line, half: hw} of streets) {
  for (let k = 0; k + 1 < line.length; k++) {
    const ax = px(line[k][0]), az = pz(line[k][1]), bx = px(line[k + 1][0]), bz = pz(line[k + 1][1]), reach = hw + 16;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx) - reach) / MPP - .5)), i1 = Math.min(W - 1, Math.floor((Math.max(ax, bx) + reach) / MPP - .5));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz) - reach) / MPP - .5)), j1 = Math.min(H - 1, Math.floor((Math.max(az, bz) + reach) / MPP - .5));
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const qx = (i + .5) * MPP - ax, qz = (j + .5) * MPP - az, t = Math.min(1, Math.max(0, (qx * dx + qz * dz) / l2)), d = Math.hypot(qx - t * dx, qz - t * dz) - hw;
      if (d < kerb[j * W + i]) kerb[j * W + i] = d;
    }
    lanes++;
  }
}
console.log(lanes, 'stretches of street');

// ---- pack
const city = Buffer.alloc(W * H * 3), CW = W / 4, CH = H / 4, cellTop = new Float32Array(CW * CH), open = new Float32Array(CW * CH);
let indoor = 0, tallest = 0;
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const k = j * W + i, d = Math.sqrt(wall[k]), inside = owner[k] >= 0, id = inside ? owner[k] : d < 8 ? wallOf[k] : -1;
  const code = id >= 0 ? Math.min(1023, Math.max(1, Math.round(buildings[id].roof * 2))) : 0;
  city[3 * k] = Math.min(255, Math.max(0, Math.round((inside ? -d : d) * 8) + 128));
  city[3 * k + 1] = code & 255;
  city[3 * k + 2] = (code >> 8) << 6 | Math.min(63, Math.max(0, Math.round(kerb[k] * 2) + 32));
  const c = (j >> 2) * CW + (i >> 2);
  if (inside || d < 4.5) cellTop[c] = Math.max(cellTop[c], code / 2);
  if (!inside && kerb[k] > 1) open[c] += 1 / 16;
  if (inside) { indoor++; tallest = Math.max(tallest, code / 2); }
}
function widest(src, reach) {                         // the largest value within reach cells, each way
  const row = new Float32Array(CW * CH), out = new Float32Array(CW * CH);
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) { let m = 0; for (let x = Math.max(0, i - reach); x <= Math.min(CW - 1, i + reach); x++) m = Math.max(m, src[j * CW + x]); row[j * CW + i] = m; }
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) { let m = 0; for (let y = Math.max(0, j - reach); y <= Math.min(CH - 1, j + reach); y++) m = Math.max(m, row[y * CW + i]); out[j * CW + i] = m; }
  return out;
}
const near = widest(cellTop, 1), far = widest(cellTop, 8), top = Buffer.alloc(CW * CH * 3);
for (let c = 0; c < CW * CH; c++) { top[3 * c] = Math.ceil(near[c] / 2); top[3 * c + 1] = Math.round(open[c] * 255); top[3 * c + 2] = Math.ceil(far[c] / 2); }
fs.mkdirSync(OUT, {recursive: true});
fs.writeFileSync(path.join(OUT, 'city.rgb'), city);
fs.writeFileSync(path.join(OUT, 'top.rgb'), top);
const meta = {name: place.name, west: WEST, south: SOUTH, scale: KB, metres: MPP, width: W, height: H, map: 'map.webp', top: 'top.png'};
if (water.length || green.length) {   // the water's edge and the tree cover, at half the resolution
  const wet = new Uint8Array(W * H), leafy = new Uint8Array(W * H);
  for (const rings of water) fill(rings, k => { wet[k] = 1; });
  for (const rings of green) fill(rings, k => { leafy[k] = 1; });
  // distance in texels from each texel to the nearest one that is (or is not) water, by two sweeps
  const sweep = inside => {
    const d = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) d[k] = wet[k] === inside ? 0 : 1e9;
    const pass = (k, o, w) => { const v = d[k + o] + w; if (v < d[k]) d[k] = v; };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i; if (i) pass(k, -1, 1); if (j) { pass(k, -W, 1); if (i) pass(k, -W - 1, 1.414); if (i < W - 1) pass(k, -W + 1, 1.414); } }
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) { const k = j * W + i; if (i < W - 1) pass(k, 1, 1); if (j < H - 1) { pass(k, W, 1); if (i < W - 1) pass(k, W + 1, 1.414); if (i) pass(k, W - 1, 1.414); } }
    return d;
  };
  const toWater = sweep(1), toLand = sweep(0), LW = W / 2, LH = H / 2, land = Buffer.alloc(LW * LH * 3);
  for (let j = 0; j < LH; j++) for (let i = 0; i < LW; i++) {
    let sd = 0, cover = 0;
    for (const k of [2 * j * W + 2 * i, 2 * j * W + 2 * i + 1, (2 * j + 1) * W + 2 * i, (2 * j + 1) * W + 2 * i + 1]) { sd += (wet[k] ? .5 - toLand[k] : toWater[k] - .5) * MPP / 4; cover += leafy[k] / 4; }
    land[3 * (j * LW + i)] = Math.min(255, Math.max(0, Math.round(sd * 4) + 128));
    land[3 * (j * LW + i) + 1] = Math.round(cover * 255);
  }
  fs.writeFileSync(path.join(OUT, 'land.rgb'), land);
  meta.land = 'land.png';
}
if (place.look) meta.look = place.look;
if (place.iron) meta.iron = place.iron;
fs.writeFileSync(path.join(OUT, 'city.json'), JSON.stringify(meta));
console.log('indoors', (100 * indoor / (W * H)).toFixed(1) + '% of the map · tallest roof', tallest, 'm above the sea');
