// Bakes a real city into the images the shader reads (see "the surveyed city" in shader.js).
//
//   node tools/bake-city.js <city> <data dir> <elevation dir> <out dir>
//
// city: sf, paris, nyc or rio (see CITIES below for what each expects in its data dir).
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
//   R  distance to the water's edge, negative on the water: (R - 128) / 2 metres     G  tree cover
//   B  255 on and beside a river or canal (which the game sinks below its quays), 0 by basins, ponds and lakes;
//      for a city whose coast is drawn: 255 on and beside a beach, where the land slopes into the sea, 0 where it ends in a quay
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
  paris: {name: 'Paris', west: 2.225, south: 48.812, width: 3584, height: 2592, lat: 48.86, look: 1, tower: [2.294502, 48.858255], arch: [2.2950437, 48.8737717], church: [2.3499087, 48.8530122], glass: [2.3358573, 48.8610104],
    read(add) {
      for (const page of files(/^b_\d+\.json$/)) for (const {geometry, properties: p} of page.features) {
        if (/projet|construction|ruine/i.test(p.etat_de_l_objet || '')) continue;
        const polys = parts(geometry, 'Polygon');
        // the Eiffel Tower, the Arc de Triomphe and Notre-Dame are surveyed as plain blocks: they are left out, and
        // the shader builds each of them itself where "tower", "arch" and "church" say they stand
        const near = (lon, lat, km) => polys.length && Math.hypot((polys[0][0][0][0] - lon) * 73.2, (polys[0][0][0][1] - lat) * 111.2) < km;
        if (p.nature === 'Tour, donjon' && near(2.2945, 48.8583, .25) || p.nature === 'Arc de triomphe' && near(2.2950, 48.8738, .1) || p.nature === 'Eglise' && near(2.3499, 48.8530, .13) || near(2.33586, 48.86101, .07) && !(Number(p.hauteur) > 3)) continue;   // the last: the Louvre's pyramids
        add.building(polys, p.hauteur > 0 ? p.hauteur : p.nombre_d_etages > 0 ? 3 * p.nombre_d_etages : 10);
      }
      for (const page of files(/^r_\d+\.json$/)) for (const {geometry, properties: p} of page.features) {
        if (Number(p.position_par_rapport_au_sol) < 0 || /Sentier|Escalier|Chemin/.test(p.nature)) continue;   // tunnels and footpaths
        add.street(parts(geometry, 'LineString'), Math.max((p.largeur_de_chaussee || 0) / 2, p.nature === 'Type autoroutier' ? 5 : 3));
      }
      for (const page of files(/^w_\d+\.json$/)) for (const {geometry, properties: p} of page.features) if (!(Number(p.position_par_rapport_au_sol) < 0)) add.water(parts(geometry, 'Polygon'), /Ecoulement|Canal/.test(p.nature));
      for (const page of files(/^g_\d+\.json$/)) for (const {geometry} of page.features) add.green(parts(geometry, 'Polygon'));
    }},
  // New York, from NYC Open Data: b_*.json are pages of Building Footprints (5zhs-2jue: "the_geom", "height_roof" in feet,
  // "feature_code"), streets.json the street centre lines (inkn-q76z: "rw_type", "streetwidth" in feet), water.json the
  // hydrography (pjs3-c3z5), parks.json the parks (enfh-gkve). The New Jersey bank is OpenStreetMap's (ODbL): osm_all.json
  // its buildings, osm_nj.json its streets and the whole harbour's coastline, both Overpass answers with "out geom".
  nyc: {name: 'New York', west: -74.056, south: 40.678, width: 3288, height: 3812, lat: 40.7465, look: 2, coast: 1,
    read(add) {
      const FT = .3048, jersey = (lon, lat) => lon < -74.0245 + (lat > 40.7 ? (lat - 40.7) * .29 : 0) && lat > 40.7;   // west of the middle of the Hudson
      // the shader's prisms do no justice to these: the game stands models of them here instead (monuments.js)
      const MODELS = [[-73.98566, 40.74844], [-73.97553, 40.75162], [-74.01337, 40.71300], [-74.04454, 40.68925]];
      for (const page of files(/^b_\d+\.json$/)) for (const row of page) {
        if (!row.the_geom || ['2110', '1000', '1001', '1002', '1003'].includes(row.feature_code)) continue;
        const polys = parts(row.the_geom, 'Polygon'), ring = polys[0][0], h = Number(row.height_roof) * FT;
        let lon = 0, lat = 0; for (const c of ring) { lon += c[0] / ring.length; lat += c[1] / ring.length; }
        if (MODELS.some(([x, y], i) => Math.hypot((lon - x) * 84.3, (lat - y) * 111.2) < (i === 3 ? .09 : .045) && (h > 150 || i === 3))) { console.log('left out:', lon.toFixed(5), lat.toFixed(5), h.toFixed(0), 'm'); continue; }
        add.building(polys, h > 0 ? h : 8);
      }
      for (const e of files(/^osm_all\.json$/)[0].elements) {
        const g = e.geometry, t = e.tags || {};
        if (!g || g.length < 4 || !jersey(g[0].lon, g[0].lat)) continue;
        add.building([[g.map(c => [c.lon, c.lat])]], parseFloat(t.height) || 3.3 * parseFloat(t['building:levels']) || 9);
      }
      for (const row of files(/^streets\.json$/)[0]) {
        if (!row.the_geom || !['1', '2', '3', '9'].includes(row.rw_type)) continue;   // streets, highways, bridges and ramps: not tunnels, paths or ferries
        add.street(parts(row.the_geom, 'LineString'), Math.min(15, Math.max(3.5, (Number(row.streetwidth) || 30) * FT / 2)));
      }
      const HALF = {motorway: 11, trunk: 9, primary: 7, secondary: 6, tertiary: 5.5};
      const extra = files(/^osm_nj\.json$/)[0].elements;
      for (const e of extra) if (e.tags.highway && !e.tags.tunnel && jersey(e.geometry[0].lon, e.geometry[0].lat)) add.street([e.geometry.map(c => [c.lon, c.lat])], HALF[e.tags.highway] || 4.5);
      for (const row of files(/^water\.json$/)[0]) add.water(parts(row.the_geom, 'Polygon'), false);
      add.coast(extra.filter(e => e.tags.natural === 'coastline').map(e => e.geometry.map(c => [c.lon, c.lat])), [[-74.02, 40.72], [-73.972, 40.74], [-74.035, 40.695]]);
      for (const row of files(/^parks\.json$/)[0]) if (row.multipolygon && !/Plgd|Mall|Triangle|Plaza/i.test(row.subcategory || '')) add.green(parts(row.multipolygon, 'Polygon'));
    }},
  // Rio de Janeiro, from OpenStreetMap (ODbL): b.json its buildings, streets.json its streets, land.json its coastline, lakes,
  // beaches, woods and parks, all Overpass answers with "out tags geom". Where OSM has no building yet, rio.jsonl fills in
  // outlines Microsoft traced from satellite pictures (GlobalMLBuildingFootprints, ODbL). Few heights are mapped there: the rest
  // are taken from measured neighbours of like size, or from what is usual in the district.
  rio: {name: 'Rio de Janeiro', west: -43.262, south: -23.005, width: 3944, height: 3616, lat: -22.94, look: 3, coast: 1, flaw: [199166, 296568, 199180, 296580],
    read(add) {
      const KX = 102.5, KY = 110.9, rnd = (a, b) => { const v = Math.sin(a * 91234.7 + b * 47811.3) * 43758.5453; return v - Math.floor(v); };
      const ringOf = g => g.filter(Boolean).map(c => [c.lon, c.lat]);
      const area = r => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += (r[i][0] - r[0][0]) * (r[i + 1][1] - r[0][1]) - (r[i + 1][0] - r[0][0]) * (r[i][1] - r[0][1]); return Math.abs(a) / 2 * KX * KY * 1e6; };
      const middle = r => { let x = 0, y = 0; for (const c of r) { x += c[0] / r.length; y += c[1] / r.length; } return [x, y]; };
      // a relation's outer and inner rings, its member ways joined end to end
      const rings = e => { const out = []; for (const role of ['outer', 'inner']) { const ways = e.members.filter(m => m.geometry && (m.role || 'outer') === role).map(m => ringOf(m.geometry)); while (ways.length) { let r = ways.pop(); for (let hit = true; hit && String(r[0]) !== String(r[r.length - 1]);) { hit = false; for (let i = 0; i < ways.length; i++) { const w = ways[i], end = String(r[r.length - 1]); if (String(w[0]) === end) r = r.concat(w.slice(1)); else if (String(w[w.length - 1]) === end) r = r.concat(w.reverse().slice(1)); else continue; ways.splice(i, 1); hit = true; break; } } if (r.length > 3) out.push(r); } } return out; };
      const shapes = e => e.type === 'way' ? (e.geometry && e.geometry.length > 3 ? [ringOf(e.geometry)] : []) : rings(e);
      const list = [], cells = new Set(), at = (x, y) => Math.floor((x + 44) * KX * 125) * 1e6 + Math.floor((y + 24) * KY * 125);   // 8 m cells already built on
      const within = (r, x, y) => { let v = false; for (let i = 0; i + 1 < r.length; i++) if ((r[i][1] <= y) !== (r[i + 1][1] <= y) && x < r[i][0] + (y - r[i][1]) * (r[i + 1][0] - r[i][0]) / (r[i + 1][1] - r[i][1])) v = !v; return v; };
      const points = r => { const xs = r.map(c => c[0]), ys = r.map(c => c[1]), out = [], s = .004; for (let x = Math.min(...xs); x < Math.max(...xs); x += s / KX) for (let y = Math.min(...ys); y < Math.max(...ys); y += s / KY) if (within(r, x, y)) out.push([x, y]); return out.length ? out : [middle(r)]; };
      const skip = (x, y) => Math.hypot((x + 43.21049) * KX, (y + 22.95191) * KY) < .045 || Math.hypot((x + 43.23018) * KX, (y + 22.91213) * KY) < .165;   // the Redeemer is a model; the Maracanã is drawn below
      for (const e of files(/^b\.json$/)[0].elements) {
        const s = shapes(e); if (!s.length || e.tags.building === 'roof') continue;
        const [x, y] = middle(s[0]); if (skip(x, y)) continue;
        list.push({polys: [s], x, y, a: area(s[0]), h: parseFloat(e.tags.height) || 3.2 * parseFloat(e.tags['building:levels']) || 0});
        for (const [u, v] of points(s[0])) cells.add(at(u, v));
      }
      const mapped = list.length;
      for (const line of fs.readFileSync(path.join(DATA, 'rio.jsonl'), 'utf8').split('\n')) if (line) {
        const g = JSON.parse(line).geometry.coordinates, [x, y] = middle(g[0]), a = area(g[0]); if (a < 25 || skip(x, y)) continue;
        const pts = points(g[0]); let hit = 0; for (const [u, v] of pts) if (cells.has(at(u, v))) hit++;
        if (hit > .3 * pts.length) continue;
        // the tracing runs a terrace of tall blocks together: a big outline is cut along its length into frontages of some 18 m
        if (a < 700) { list.push({polys: [g], x, y, a, h: 0, traced: true}); continue; }
        const r = g[0]; let best = 0, ux = 1, uy = 0; for (let i = 0; i + 1 < r.length; i++) { const dx = (r[i + 1][0] - r[i][0]) * KX, dy = (r[i + 1][1] - r[i][1]) * KY, l = Math.hypot(dx, dy); if (l > best) { best = l; ux = dx / l; uy = dy / l; } }
        const cut = (poly, f) => { const out = []; for (let i = 0; i + 1 < poly.length; i++) { const p = poly[i], q = poly[i + 1], a = f(p), b = f(q); if (a >= 0) out.push(p); if ((a >= 0) !== (b >= 0)) out.push([p[0] + (q[0] - p[0]) * a / (a - b), p[1] + (q[1] - p[1]) * a / (a - b)]); } if (out.length) out.push(out[0]); return out; };
        const U = p => ((p[0] - x) * KX * ux + (p[1] - y) * KY * uy) * 1000, V = p => ((p[1] - y) * KY * ux - (p[0] - x) * KX * uy) * 1000, us = r.map(U), vs = r.map(V);
        const nu = Math.max(1, Math.round((Math.max(...us) - Math.min(...us)) / 19)), nv = Math.max(1, Math.round((Math.max(...vs) - Math.min(...vs)) / 28)), u0 = Math.min(...us), v0 = Math.min(...vs), du = (Math.max(...us) - u0) / nu, dv = (Math.max(...vs) - v0) / nv;
        for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { let p = r; for (const f of [c => U(c) - u0 - i * du, c => u0 + (i + 1) * du - U(c), c => V(c) - v0 - j * dv, c => v0 + (j + 1) * dv - V(c)]) p = p.length ? cut(p, f) : p; if (p.length > 3 && area(p) > 20) { const [px2, py2] = middle(p); list.push({polys: [[p]], x: px2, y: py2, a: area(p), whole: a, h: 0, traced: true}); } }
      }
      console.log(mapped, 'from OpenStreetMap,', list.length - mapped, 'filled in');
      const near = new Map(), box = (x, y) => Math.floor((x + 44) * KX * 4) * 1e4 + Math.floor((y + 24) * KY * 4);   // 250 m
      for (const b of list) if (b.h > 0) { const k = box(b.x, b.y); near.has(k) ? near.get(k).push(b) : near.set(k, [b]); }
      const DISTRICTS = [[-22.970, -43.186, 1.35, 34], [-22.984, -43.205, 1.15, 30], [-22.984, -43.223, .95, 28], [-22.935, -43.177, 1.1, 34], [-22.951, -43.184, .85, 30], [-22.938, -43.188, .7, 27], [-22.907, -43.178, 1.0, 46], [-22.925, -43.235, 1.6, 27], [-22.905, -43.112, 1.6, 36], [-22.962, -43.205, .8, 24]];   // latitude, longitude, km across half, metres
      let own = 0, like = 0;
      for (const b of list) {
        let h = b.h; const r = rnd(b.x * 100, b.y * 100);
        if (h > 0) own++; else {
          const k = box(b.x, b.y), hs = []; for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const o of near.get(k + dx * 1e4 + dy) || []) if (o.a > b.a / 2.2 && o.a < b.a * 2.2) hs.push(o.h);
          const usual = DISTRICTS.reduce((m, [la, lo, km, t]) => { const d = Math.hypot((b.x - lo) * KX, (b.y - la) * KY) / km; return d < 1 ? Math.max(m, t * (1 - .35 * d * d)) : m; }, 0);
          if (hs.length >= 6 && !(usual && b.a > 190)) { hs.sort((p, q) => p - q); h = hs[Math.floor(hs.length * (.25 + .5 * r))]; like++; }
          else h = b.a > 170 && !(b.whole > 9000) ? (usual ? usual * (.55 + .6 * r) : 7 + 9 * r * r) : b.whole > 9000 ? 11 + 3 * r : 4.5 + 4.5 * r;
        }
        add.building(b.polys, Math.min(h, 170), b.traced);
      }
      console.log(own, 'heights measured,', like, 'like their neighbours');
      const oval = (a, b) => Array.from({length: 49}, (_, i) => { const t = i / 24 * Math.PI, u = a * Math.cos(t), v = b * Math.sin(t); return [-43.23018 + (u * .94 - v * .34) / KX / 1000, -22.91213 + (u * .34 + v * .94) / KY / 1000]; });
      add.building([[oval(150, 132), oval(66, 48).reverse()]], 32); add.building([[oval(100, 82), oval(60, 42).reverse()]], 13);
      const HALF = {motorway: 10, trunk: 9, primary: 8, secondary: 6.5, tertiary: 5.5, service: 2.6, pedestrian: 3};
      for (const e of files(/^streets\.json$/)[0].elements) if (!e.tags.tunnel && !(Number(e.tags.layer) < 0) && !/parking_aisle|driveway/.test(e.tags.service || '')) add.street([ringOf(e.geometry)], HALF[e.tags.highway.replace('_link', '')] ? HALF[e.tags.highway.replace('_link', '')] * (/_link/.test(e.tags.highway) ? .6 : 1) : 4.2);
      const land = files(/^land\.json$/)[0].elements;
      add.coast(land.filter(e => e.type === 'way' && e.tags.natural === 'coastline').map(e => ringOf(e.geometry)), [[-43.17, -23.0], [-43.14, -22.90], [-43.145, -22.93]]);
      for (const e of land) { const n = e.tags.natural, s = n === 'coastline' ? [] : shapes(e); if (!s.length) continue;
        if (n === 'water') add.water([s], false); else if (n === 'beach' || n === 'sand') add.beach([s]);
        else if (/wood|scrub/.test(n || '') || /park|garden/.test(e.tags.leisure || '') || /forest|grass/.test(e.tags.landuse || '')) add.green([s]); }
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
  if (place.flaw && ix >= place.flaw[0] && iy >= place.flaw[1] && ix <= place.flaw[2] && iy <= place.flaw[3]) {   // as earth.js mends it
    const [x0, y0, x1, y1] = place.flaw, u = (ix - x0 + 1) / (x1 - x0 + 2), v = (iy - y0 + 1) / (y1 - y0 + 2);
    return .5 * (pixel(x0 - 1, iy) * (1 - u) + pixel(x1 + 1, iy) * u + pixel(ix, y0 - 1) * (1 - v) + pixel(ix, y1 + 1) * v);
  }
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
const buildings = [], streets = [], water = [], green = [], sand = [], rivers = new Set(), shores = [], seeds = [];
const project = polys => polys.map(poly => poly.map(ring => { const a = new Float64Array(ring.length * 2); ring.forEach((c, i) => { a[2 * i] = px(c[0]); a[2 * i + 1] = pz(c[1]); }); return a; })).flat();
const flat = (list, polys) => { const rings = project(polys); if (rings.length) list.push(rings); };
place.read({
  building(polys, height, loose) {   // loose: traced from the air, and not to be trusted out on the water
    const rings = project(polys);
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, lon = 0, lat = 0, n = 0;
    for (const a of rings) for (let k = 0; k < a.length; k += 2) { minx = Math.min(minx, a[k]); maxx = Math.max(maxx, a[k]); minz = Math.min(minz, a[k + 1]); maxz = Math.max(maxz, a[k + 1]); }
    for (const poly of polys) for (const ring of poly) for (const c of ring) { lon += c[0]; lat += c[1]; n++; }
    if (!n || maxx < 0 || minx > W * MPP || maxz < 0 || minz > H * MPP) return;
    buildings.push({rings, minx, maxx, minz, maxz, roof: ground(lon / n, lat / n) + Math.max(height, 2.5), loose});
  },
  street(lines, half) { for (const line of lines) streets.push({line, half}); },
  water(polys, deep) { const n = water.length; flat(water, polys); if (deep) for (let i = n; i < water.length; i++) rivers.add(water[i]); },   // deep: a river or canal
  green(polys) { flat(green, polys); },
  beach(polys) { flat(sand, polys); },
  coast(lines, from) { shores.push(...lines); seeds.push(...from); }   // a shoreline, and points out on the water it bounds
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
// ---- open water: everything the seeds can reach without crossing the shoreline
const sea = new Uint8Array(W * H);
if (shores.length) {
  const bank = new Uint8Array(W * H);
  for (const line of shores) for (let k = 0; k + 1 < line.length; k++) {
    const ax = px(line[k][0]) / MPP, az = pz(line[k][1]) / MPP, bx = px(line[k + 1][0]) / MPP, bz = pz(line[k + 1][1]) / MPP, n = Math.ceil(2 * Math.hypot(bx - ax, bz - az)) + 1;
    for (let s = 0; s <= n; s++) { const i = Math.floor(ax + (bx - ax) * s / n), j = Math.floor(az + (bz - az) * s / n); for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) if (i + u >= 0 && j + v >= 0 && i + u < W && j + v < H) bank[(j + v) * W + i + u] = 1; }
  }
  const queue = seeds.map(([lon, lat]) => Math.floor(pz(lat) / MPP) * W + Math.floor(px(lon) / MPP));
  for (const k of queue) sea[k] = 1;
  while (queue.length) {
    const k = queue.pop(), i = k % W;
    for (const o of [i ? -1 : 0, i < W - 1 ? 1 : 0, k >= W ? -W : 0, k < W * (H - 1) ? W : 0]) if (o && !sea[k + o] && !bank[k + o]) { sea[k + o] = 1; queue.push(k + o); }
  }
  let n = 0; for (let k = 0; k < W * H; k++) { n += sea[k]; if (sea[k] === 1) for (const o of [1, -1, W, -W]) if (bank[k + o] && !sea[k + o]) sea[k + o] = 2; }   // the half of the bank that is wet
  console.log('open water:', (100 * n / (W * H)).toFixed(1) + '% of the map');
}

// what a satellite took for a building out on the water or the sand was a boat or a tent
const adrift = b => { const i = Math.floor((b.minx + b.maxx) / 2 / MPP), j = Math.floor((b.minz + b.maxz) / 2 / MPP); return i >= 0 && j >= 0 && i < W && j < H && (sea[j * W + i] || strand[j * W + i]); };
const strand = new Uint8Array(W * H);
for (const rings of sand) fill(rings, k => { strand[k] = 1; });
const kept0 = buildings.filter(b => !(b.loose && adrift(b)));
if (kept0.length < buildings.length) { console.log(buildings.length - kept0.length, 'boats and tents left out'); buildings.length = 0; for (const b of kept0) buildings.push(b); }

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
if (place.coast) for (let k = 0; k < W * H; k++) if (sea[k]) kerb[k] = 16;   // a harbour's great bridges are models, not the shader's stone arches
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
  const wet = new Uint8Array(W * H), leafy = new Uint8Array(W * H), deep = new Uint8Array(W * H);
  for (const rings of water) { const river = rivers.has(rings); fill(rings, k => { wet[k] = 1; if (river) deep[k] = 1; }); }
  for (let k = 0; k < W * H; k++) if (sea[k]) wet[k] = 1;
  if (place.coast) for (let k = 0; k < W * H; k++) if (owner[k] >= 0 && wall[k] > 1) wet[k] = 0;   // what is built on piers stands on them
  for (const rings of green) fill(rings, k => { leafy[k] = 1; });
  // distance in texels from each texel to the nearest one that is (or is not) water, by two sweeps
  const sweep = (inside, mask = wet) => {
    const d = new Float32Array(W * H);
    for (let k = 0; k < W * H; k++) d[k] = mask[k] === inside ? 0 : 1e9;
    const pass = (k, o, w) => { const v = d[k + o] + w; if (v < d[k]) d[k] = v; };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * W + i; if (i) pass(k, -1, 1); if (j) { pass(k, -W, 1); if (i) pass(k, -W - 1, 1.414); if (i < W - 1) pass(k, -W + 1, 1.414); } }
    for (let j = H - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) { const k = j * W + i; if (i < W - 1) pass(k, 1, 1); if (j < H - 1) { pass(k, W, 1); if (i < W - 1) pass(k, W + 1, 1.414); if (i) pass(k, W - 1, 1.414); } }
    return d;
  };
  for (const rings of sand) fill(rings, k => { deep[k] = 1; });   // (a coast has no sunken rivers, so beaches take their place)
  const toWater = sweep(1), toLand = sweep(0), toRiver = sweep(1, deep), HOLD = sand.length ? [3, 66] : [10, 16], LW = W / 2, LH = H / 2, land = Buffer.alloc(LW * LH * 3);
  for (let j = 0; j < LH; j++) for (let i = 0; i < LW; i++) {
    let sd = 0, cover = 0;
    for (const k of [2 * j * W + 2 * i, 2 * j * W + 2 * i + 1, (2 * j + 1) * W + 2 * i, (2 * j + 1) * W + 2 * i + 1]) { sd += (wet[k] ? .5 - toLand[k] : toWater[k] - .5) * MPP / 4; cover += leafy[k] / 4; }
    land[3 * (j * LW + i)] = Math.min(255, Math.max(0, Math.round(sd * 2) + 128));
    land[3 * (j * LW + i) + 1] = Math.round(cover * 255);
    land[3 * (j * LW + i) + 2] = Math.round(255 * Math.min(1, Math.max(0, 1 - (toRiver[2 * j * W + 2 * i] * MPP - HOLD[0]) / HOLD[1])));
  }
  fs.writeFileSync(path.join(OUT, 'land.rgb'), land);
  meta.land = 'land.png';
}
if (place.look) meta.look = place.look;
if (place.coast) meta.coast = 1;
for (const mark of ['tower', 'arch', 'church', 'glass']) if (place[mark]) meta[mark] = place[mark];
fs.writeFileSync(path.join(OUT, 'city.json'), JSON.stringify(meta));
console.log('indoors', (100 * indoor / (W * H)).toFixed(1) + '% of the map · tallest roof', tallest, 'm above the sea');
