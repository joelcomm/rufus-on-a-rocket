// Earth: the real planet in place of the invented world. Heights come from the open Terrain Tiles
// elevation set (Mapzen, hosted on AWS Open Data), streamed in as the flight nears them. Everything
// else the shader paints with (climate, forests, farms, towns) is worked out from height, slope and
// latitude, so the land has the right shape but not the real land cover. The planet is a miniature:
// one metre of the game is MINI real metres in every direction, which keeps slopes true, fits the
// highest ranges under the flight ceiling and makes a continent crossable in an evening.
// Some places are the exception (mini: 1 in places.js): San Francisco, Paris, New York and Rio are flown at full size, with
// every building and street where the survey puts it (tools/bake-city.js bakes the surveys into the maps in sf/, paris/, nyc/ and rio/).
// It offers the same interface as world.js; index.html loads one or the other.
const World = (() => {
  const params = new URLSearchParams(location.search);
  const R = 6378137, CIRC = 2 * Math.PI * R, RAD = Math.PI / 180;
  const SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(ix, iz, s) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(s + 7, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 8) / 16777216;
  }
  function noise(x, z, s) {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, z, s) => (2 * noise(x, z, s) - 1 + .5 * (2 * noise(x * 2.03 + 17.7, z * 2.03 - 9.3, s + 101) - 1)) / 1.5;   // about -1..1

  // Where a flight can begin, and what is there to see, is listed in places.js.
  const PLACES = Places.all;
  const place = params.has('lat') && params.has('lon')
    ? {name: 'Earth', lat: clamp(Number(params.get('lat')) || 0, -78, 78), lon: Number(params.get('lon')) || 0, heading: Number(params.get('heading')) || 0}
    : PLACES[Places.here];
  const MINI = place.mini || 5, ZOOM = MINI === 1 ? 11 : 9, ACROSS = 2 ** ZOOM, N = 256 * ACROSS;

  // The map is flat (Web Mercator), scaled so that distances are right at the latitude the flight began.
  // x runs east and z south, both from the starting point: the engine looks along +z with +x on its left,
  // so south has to be +z for east to come out on the right of a rider heading north.
  const K = Math.cos(place.lat * RAD), U = MINI / K;                     // Mercator metres per game metre
  const northing = lat => R * Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));
  const MY0 = northing(place.lat), S = U / CIRC * N;                     // tile pixels per game metre
  const PX0 = (place.lon / 360 + .5) * N, PY0 = (.5 - MY0 / CIRC) * N;
  const latitude = z => (2 * Math.atan(Math.exp((MY0 - z * U) / R)) - Math.PI / 2) / RAD;
  const longitude = x => ((place.lon + x * U / R / RAD + 180) % 360 + 360) % 360 - 180;
  const spot = (lat, lon) => ({x: ((lon - place.lon + 540) % 360 - 180) * RAD * R / U, z: (MY0 - northing(lat)) / U});

  // ---- elevation tiles: 256 × 256 heights each, fetched once and kept
  const tiles = new Map(), loading = new Map();
  const pad = Object.assign(document.createElement('canvas'), {width: 256, height: 256}).getContext('2d', {willReadFrequently: true});
  let stamp = 0, lastId = -1, lastTile = null;
  function load(tx, ty) {
    const id = ty * ACROSS + tx;
    if (tiles.has(id) || loading.has(id)) return loading.get(id);
    const job = fetch(SOURCE + ZOOM + '/' + tx + '/' + ty + '.png')
      .then(r => r.ok ? r.blob() : Promise.reject(new Error('tile ' + r.status)))
      .then(blob => createImageBitmap(blob, {colorSpaceConversion: 'none', premultiplyAlpha: 'none'}))
      .then(image => {
        pad.globalCompositeOperation = 'copy'; pad.drawImage(image, 0, 0); image.close();
        const d = pad.getImageData(0, 0, 256, 256).data, h = new Int16Array(65536);
        for (let i = 0, k = 0; i < 65536; i++, k += 4) h[i] = d[k] * 256 + d[k + 1] - 32768;   // metres above sea level
        if (tiles.size > 240) tiles.delete(tiles.keys().next().value);                          // the oldest goes
        tiles.set(id, h); loading.delete(id); stamp++; lastId = -1;
      })
      .catch(() => { setTimeout(() => loading.delete(id), 8000); });                             // offline or missing: try again later
    loading.set(id, job);
    return job;
  }
  // Where the elevation set is known to be wrong (flaw: a box of its pixels), the land is drawn across from the good heights round the edge.
  const flaw = place.flaw;
  function pixel(ix, iy) {
    if (flaw && ix >= flaw[0] && iy >= flaw[1] && ix <= flaw[2] && iy <= flaw[3]) {
      const [x0, y0, x1, y1] = flaw, u = (ix - x0 + 1) / (x1 - x0 + 2), v = (iy - y0 + 1) / (y1 - y0 + 2);
      return .5 * (pixel(x0 - 1, iy) * (1 - u) + pixel(x1 + 1, iy) * u + pixel(ix, y0 - 1) * (1 - v) + pixel(ix, y1 + 1) * v);
    }
    const tx = ((ix >> 8) % ACROSS + ACROSS) % ACROSS, ty = clamp(iy >> 8, 0, ACROSS - 1), id = ty * ACROSS + tx;
    if (id !== lastId) {
      const t = tiles.get(id);
      if (!t) { load(tx, ty); return NaN; }
      lastId = id; lastTile = t;
    }
    return lastTile[((iy & 255) << 8) | (ix & 255)];
  }
  // Real height in metres at a point of the game's map; NaN where the tile has not arrived.
  function height(x, z) {
    const px = PX0 + x * S - .5, py = PY0 + z * S - .5, ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
    const a = pixel(ix, iy), b = pixel(ix + 1, iy), c = pixel(ix, iy + 1), d = pixel(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  // The same, rounded off: each height is a weighted blend of the nine pixels around it, so slopes turn
  // gradually instead of creasing along the pixel grid.
  function smooth(x, z) {
    const px = PX0 + x * S - .5, py = PY0 + z * S - .5, ix = Math.round(px), iy = Math.round(py), tx = px - ix, ty = py - iy;
    const wx = [.5 * (.5 - tx) * (.5 - tx), .75 - tx * tx, .5 * (.5 + tx) * (.5 + tx)], wy = [.5 * (.5 - ty) * (.5 - ty), .75 - ty * ty, .5 * (.5 + ty) * (.5 + ty)];
    let sum = 0;
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) sum += wx[i] * wy[j] * pixel(ix + i - 1, iy + j - 1);
    return sum;
  }
  // Fetches every tile within reach metres of a point.
  function gather(x, z, reach) {
    const jobs = [], x0 = Math.floor((PX0 + (x - reach) * S) / 256), x1 = Math.floor((PX0 + (x + reach) * S) / 256);
    const y0 = Math.floor((PY0 + (z - reach) * S) / 256), y1 = Math.floor((PY0 + (z + reach) * S) / 256);
    for (let ty = Math.max(y0, 0); ty <= Math.min(y1, ACROSS - 1); ty++) for (let tx = x0; tx <= x1; tx++) jobs.push(load((tx % ACROSS + ACROSS) % ACROSS, ty));
    return Promise.all(jobs);
  }

  // ---- what is known beyond height: the great dry regions and some cities (radius in game metres)
  const DRY = [[14, 33, -17, 60], [33, 48, 45, 110], [23, 42, -116, -102], [-30, -17, -72, -68], [-31, -19, 115, 145], [-30, -18, 12, 26], [-50, -38, -72, -65]];   // south, north, west, east
  const dryness = (lat, lon) => { let d = 0; for (const [s, n, w, e] of DRY) d = Math.max(d, sstep(-3, 2, Math.min(lat - s, n - lat)) * sstep(-3, 2, Math.min(lon - w, e - lon))); return d; };
  const CITIES = [[46.204, 6.143, 1100], [47.377, 8.542, 1200], [45.464, 9.19, 1600], [45.07, 7.687, 1300], [46.948, 7.447, 800], [45.764, 4.836, 1300], [47.269, 11.404, 700], [48.137, 11.575, 1500],
    [45.188, 5.724, 800], [36.17, -115.14, 1400], [33.45, -112.07, 1600], [35.2, -111.65, 500], [34.05, -118.24, 1700], [37.775, -122.42, 1100], [37.8, -122.27, 900], [37.34, -121.89, 1300],
    [36.74, -119.79, 1000], [21.31, -157.86, 900], [19.72, -155.08, 450], [35.68, 139.69, 1700], [35.44, 139.64, 1300], [34.98, 138.38, 800], [35.1, 138.86, 500], [-22.91, -43.2, 1500],
    [-22.88, -43.1, 800], [-23.55, -46.63, 1700], [60.39, 5.32, 700], [59.91, 10.75, 1000], [47.61, -122.33, 1300], [49.28, -123.12, 1200], [39.74, -104.99, 1400], [40.71, -74, 1700],
    [51.51, -.13, 1700], [48.86, 2.35, 1700], [41.9, 12.5, 1400], [-33.92, 18.42, 1100], [-33.87, 151.21, 1500]].map(([lat, lon, r]) => ({...spot(lat, lon), r: MINI === 1 ? 2.5 * r : r}));
  // Villages stand at scattered sites on level ground, as in the invented world.
  const sites = new Map();
  function village(ix, iz) {
    const key = ix * 65536 + iz;
    let found = sites.get(key);
    if (found === undefined) {
      found = null;
      if (hash(ix, iz, 401) < .34) {
        const x = (ix + .2 + .6 * hash(ix, iz, 402)) * 2600, z = (iz + .2 + .6 * hash(ix, iz, 403)) * 2600, h = height(x, z);
        if (h !== h) return null;                                           // not known yet: ask again
        const d = 200, tilt = Math.hypot(height(x + d, z) - height(x - d, z), height(x, z + d) - height(x, z - d)) / (2 * d * MINI);
        if (h > 1 && h < 2400 && tilt < .07) found = {x, z, r: 320 + 330 * hash(ix, iz, 404)};
      }
      if (sites.size > 20000) sites.clear();
      sites.set(key, found);
    }
    return found;
  }
  function settled(x, z) {
    let u = 0;
    for (const c of CITIES) {
      const dx = x - c.x, dz = z - c.z;
      if (Math.abs(dx) < 2 * c.r && Math.abs(dz) < 2 * c.r) { const d = Math.hypot(dx, dz) / c.r; u = Math.max(u, .38 * sstep(1.7, 1.05, d) + .62 * sstep(1, .15, d)); }
    }
    const cx = Math.floor(x / 2600), cz = Math.floor(z / 2600);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const v = village(cx + i, cz + j);
      if (v) u = Math.max(u, .58 * sstep(1, .25, Math.hypot(x - v.x, z - v.z) / v.r));
    }
    // round a surveyed city its suburbs go on, thinning out over 16 km
    if (city && place.metro) {
      const dx = Math.max(city.x - x, x - city.x - cover.w / cover.per, 0), dz = Math.max(city.z - z, z - city.z - cover.h / cover.per, 0), d = Math.hypot(dx, dz);
      if (d < 16000) { const v = fbm(x / 2600, z / 2600, 311); u = Math.max(u, (place.metro + .16 * v + .2 * sstep(.35, .7, v)) * sstep(16000, 7000, d) * sstep(-.75, -.5, v + .6 * sstep(9000, 3000, d))); }
    }
    return u;
  }

  // ---- a surveyed city: its real walls, roofs and streets go to the shader as two pictures; the coarse
  // one is also read here, for where the buildings stand and how much open ground lies between them.
  let city = null, cover = null;
  const picture = src => fetch(src).then(r => r.ok ? r.blob() : Promise.reject(new Error(src))).then(b => createImageBitmap(b, {colorSpaceConversion: 'none', premultiplyAlpha: 'none'}));
  const surveyed = !place.city ? Promise.resolve() : fetch(place.city + '/city.json').then(r => r.json()).then(async m => {
    const [map, top, land] = await Promise.all([picture(place.city + '/' + m.map), picture(place.city + '/' + m.top), m.land ? picture(place.city + '/' + m.land) : null]);
    const perMetre = MINI * m.scale / K / m.metres, sw = spot(m.south, m.west);          // the pictures' scale is true at their own latitude
    const corner = {x: sw.x, z: sw.z - m.height / perMetre};                             // their first row is the northern edge
    const bytes = image => { const c = Object.assign(document.createElement('canvas'), {width: image.width, height: image.height}).getContext('2d'); c.drawImage(image, 0, 0); return c.getImageData(0, 0, image.width, image.height).data; };
    cover = {w: top.width, h: top.height, data: bytes(top), per: perMetre / 4, green: land && {w: land.width, h: land.height, data: bytes(land), per: perMetre / 2}};
    names.city = m.name;
    const mark = at => at && spot(at[1], at[0]);   // where a monument stands that the shader builds itself
    city = {x: corner.x, z: corner.z, perMetre, map, top, land, look: m.look || 0, coast: m.coast || 0, tower: mark(m.tower), arch: mark(m.arch), church: mark(m.church), glass: mark(m.glass)};
    stamp++;
  }).catch(() => {});
  // For the things in the sky: the tallest roof within 128 m of a point (above the sea), and whether it is over mapped water.
  const cellAt = (x, z, m) => { const i = Math.floor((x - city.x) * m.per), j = Math.floor((z - city.z) * m.per); return i < 0 || j < 0 || i >= m.w || j >= m.h ? -1 : (j * m.w + i) * 4; };
  const tall = (x, z) => { if (!city) return 0; const k = cellAt(x, z, cover); return k < 0 ? 0 : 2 * cover.data[k + 2]; };
  const wet = (x, z) => { if (!city || !cover.green) return false; const k = cellAt(x, z, cover.green); return k >= 0 && cover.green.data[k] < 122; };
  // Inside the survey nothing is invented: no formula town, farms or dunes, and level ground under the streets.
  // Trees fill the open ground (parks densely, back gardens thinly).
  function survey(x, z, o, land) {
    const u = (x - city.x) * cover.per, v = (z - city.z) * cover.per;      // in the coarse picture's 16 m cells
    if (u < -15 || v < -15 || u > cover.w + 15 || v > cover.h + 15) return;
    let open = 0, built = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const cx = Math.floor(u) + i, cz = Math.floor(v) + j;
      if (cx < 0 || cz < 0 || cx >= cover.w || cz >= cover.h) { open += .4; continue; }
      const k = (cz * cover.w + cx) * 4;
      open += cover.data[k + 1] / 255; built = Math.max(built, cover.data[k + 2]);
    }
    o.urban = o.farm = o.meadow = o.desert = 0;
    o.forest = land * (.1 + .75 * sstep(.5, .95, open / 25) * sstep(3, 9, o.h));
    const g = cover.green;
    if (g) {                                                               // where the survey maps the trees, they stand only there (the shader keeps them to the mapped ground)
      let leafy = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const cx = Math.floor((x - city.x) * g.per) + 2 * i, cz = Math.floor((z - city.z) * g.per) + 2 * j;
        if (cx >= 0 && cz >= 0 && cx < g.w && cz < g.h) leafy += g.data[(cz * g.w + cx) * 4 + 1] / 255;
      }
      o.forest = land * .9 * sstep(0, .08, leafy / 25);
    }
    if (city.coast && !(u < 0 || v < 0 || u > cover.w || v > cover.h)) o.elev = Math.max(o.elev, 2.6);   // the shader cuts the harbour out of the land by the survey's own shoreline
    o.T = Math.min(o.T, .655);                                             // few palms
    o.rug = land ? 0 : .003;
    o.city = built > 0;
  }

  // Everything the shader needs at one point (the fields are those of world.js).
  function sample(x, z, o = {}) {
    const lat = latitude(z), d = 1.2 / S;
    let h = smooth(x, z), slope = 0;
    o.known = h === h;
    if (!o.known) h = -400;
    else { const run = Math.hypot(height(x + d, z) - height(x - d, z), height(x, z + d) - height(x, z - d)); if (run === run) slope = run / (2 * d * MINI); }
    const land = h > .5 ? 1 : 0, X = x / 650, Z = z / 650, polar = Math.abs(lat);
    // Temperature falls from a sea-level value set by latitude to the value at which the shader lays snow at
    // exactly the height of the real snow line here (the shader's own snow line climbs with temperature).
    const sea = 27 - .42 * Math.max(polar - 10, 0) - .5 * Math.max(polar - 55, 0), snowAt = place.snow || (sea + 4.5) / .0055;   // °C at sea level · metres
    const warm = clamp((sea + 14.5) / 40, 0, .95), sn = clamp((snowAt / MINI + 400) / 1900, .02, .98);
    const frost = .14 + .46 * (.5 - Math.sin(Math.asin(1 - 2 * sn) / 3));
    const T = warm > frost + .02 && snowAt > 300 ? warm - (warm - frost) * Math.max(h, 0) / snowAt : Math.min(warm, frost - .02) - .0001 * Math.max(h, 0);
    const dry = dryness(lat, longitude(x));
    o.h = h; o.lat = lat; o.frozen = T < frost; o.slope = slope; o.isl = 0; o.hills = .03;
    o.s = clamp(h / 500, -.4, 1.2);
    o.T = clamp(T + .015 * fbm(X / 30, Z / 30, 23), 0, 1);
    o.W = clamp((polar < 12 ? .8 : .58) * (1 - .72 * dry) + .16 * fbm(X / 24 - 3.1, Z / 24 + 8.4, 37) + .12 * sstep(.15, .5, slope), 0, 1);
    o.mtn = Math.max(sstep(.16, .5, slope), .5 * sstep(1800, 3200, h)) * land;
    const level = 1 - sstep(.05, .16, slope);
    o.urban = settled(x, z) * land * (1 - sstep(.1, .28, slope));
    o.river = 600; o.bed = 0;                                             // rivers and lakes are not in the height data
    o.desert = place.rocky ? 0 : sstep(.3, .45, o.T) * sstep(.25, .7, dry) * land;
    o.meadow = sstep(.02, .26, fbm(X / 15 + 7, Z / 15, 61)) * sstep(.26, .36, o.T) * sstep(.74, .62, o.T) * sstep(.26, .4, o.W) * land * (1 - sstep(.12, .35, slope));
    o.farm = land * level * (1 - sstep(.1, .5, o.desert)) * sstep(.34, .42, o.T) * sstep(-.14, .12, fbm(X / 10, Z / 10 + 3, 67)) * (1 - o.meadow) * (1 - sstep(.3, .6, o.urban)) * (place.wild ? 0 : 1);
    let forest = sstep(.4, .62, o.W + .3 * fbm(X / 4.5, Z / 4.5, 71) + .25 * sstep(.06, .3, slope)) * (1 - .93 * o.farm) * (1 - .92 * o.meadow);
    forest = Math.max(forest, .05 + .06 * o.meadow) * (1 - sstep(.15, .55, o.desert)) * land * (1 - sstep(.25, .5, o.urban)) * sstep(.02, .08, o.T - frost) * (1 - sstep(.75, 1.1, slope));   // none above the tree line or on cliffs
    o.forest = Math.max(forest, .3 * sstep(.08, .2, o.urban) * (1 - .7 * sstep(.45, .7, o.urban)));
    o.lush = clamp(.12 + .62 * o.W - .4 * o.desert + .88 * o.meadow, 0, 1);
    o.rug = land ? (.014 + .22 * sstep(.12, .55, slope)) * (1 - .8 * sstep(.05, .3, o.urban)) * (1 - .5 * o.farm) : .003;   // fine relief below what the tiles resolve
    o.elev = land ? Math.max(h / MINI, .6, 2.8 * sstep(.03, .12, o.urban)) : Math.min(h / MINI, -5);   // towns stand clear of the tide
    o.city = false;
    if (city) survey(x, z, o, land);
    return o;
  }

  const scratch = {};
  function bake(job, size, texel, bufA, bufB, bufC, budget) {
    const start = performance.now();
    if (!job.row) gather(job.cx, job.cz, size * texel * .5 + 8000);        // ask now for the country beyond this map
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
    desert: 'Desert', winter: 'Snowfields', countryside: 'Countryside', meadow: 'Meadows', forest: 'Forest',
    coast: 'Coast', grassland: 'Open Country'
  };
  function biome(o) {
    if (o.h <= .5) return 'ocean';
    if (o.urban > .68 || o.city) return 'city';
    if (o.urban > .25) return 'town';
    if (o.mtn > .35) return o.frozen ? 'peaks' : 'mountains';
    if (o.desert > .5) return 'desert';
    if (o.T < .2) return 'winter';
    if (o.farm > .5) return 'countryside';
    if (o.meadow > .5) return 'meadow';
    if (o.forest > .5) return 'forest';
    if (o.h < 25) return 'coast';
    return 'grassland';
  }
  // Nearest place of a given kind within the country already loaded.
  function find(key, x = 0, z = 0) {
    const o = {};
    for (let ring = 0; ring < 34; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dz] of ring ? [[i, -ring], [i, ring], [-ring, i], [ring, i]] : [[0, 0]]) {
      const px = x + dx * 600, pz = z + dz * 600;
      if (sample(px, pz, o).known && biome(o) === key) return {x: px, z: pz};
    }
    return null;
  }

  // ---- the page: where the flight is, where else it could go, and whose data this is
  const start = {x: 0, z: 0, heading: Math.PI - place.heading, alt: 150};   // the game's heading turns from +z, which is south
  const ready = Promise.race([Promise.all([gather(0, 0, 24000), surveyed]), new Promise(done => setTimeout(done, 9000))]).then(() => {
    const h = height(0, 0);
    start.alt = (h === h ? Math.max(h, 0) / MINI : 0) + 170;
  });
  const header = document.querySelector('header');
  if (header) {
    document.title = 'Rufus on a Rocket · ' + place.name;
    header.querySelector('strong').textContent = 'RUFUS ON A ROCKET';
    const where = document.createElement('small');
    where.id = 'where';
    document.querySelector('footer div').prepend(where);
    const credit = document.createElement('small');
    credit.className = 'credit';
    credit.innerHTML = (place.credit ? place.name + ' at full size · ' + place.credit : MINI === 1 ? 'the land at full size' : 'the planet at 1:' + MINI) + ' · elevation: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles</a> (Mapzen, AWS Open Data)';
    document.querySelector('footer p').append(document.createElement('br'), credit);
    setInterval(() => {
      const f = window.RocketPup && RocketPup.fly;
      if (!f) return;
      const lat = latitude(f.z), lon = longitude(f.x);
      where.textContent = Math.abs(lat).toFixed(2) + '°' + (lat < 0 ? 'S' : 'N') + ' ' + Math.abs(lon).toFixed(2) + '°' + (lon < 0 ? 'W' : 'E') + ' · ';
    }, 500);
  }

  return {sample, bake, biome, names, find, start, ready, atlas: 512, texel: 80, mini: MINI, latitude, longitude, spot, height, tall, wet, get stamp() { return stamp; }, get city() { return city; }};
})();
