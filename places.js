// Where Rufus can fly, and what stands there. Read by index.html (the menu), earth.js (the map) and sights.js (the
// landmarks and the postcards).
//   lat, lon, heading: where the flight begins (heading: radians clockwise from north) · mini: real metres to the game's metre
//   city: the folder of a surveyed city · credit: whose survey it is
//   sites: the models that stand there (props.js). at: [lat, lon] · to: a second point, for a bridge that runs that way ·
//     yaw: radians clockwise from north, for anything else · size · y: height above the sea, if not on the ground
//   flaw: a box of bad readings in the elevation set, in its own pixels at zoom 11
//   metro: how built up the country round a surveyed city is (0 to 1)
//     raze: it takes the place of the surveyed buildings there
//   glade: [lat, lon, metres]: ground kept clear for a whole group of them · wild: no farms · rocky: bare rock, not dunes · snow: where it starts, in real metres · clear: few clouds, so the peak shows
//   cards: the postcards. site and how: 'through' its gate, 'over' its deck, 'near' (within m metres, under up metres);
//     mark: one of the monuments the world shader builds (MARKS in game.js); or test, a name in sights.js
const Places = (() => {
  const all = {
    invented: {name: 'Invented world', group: '', cards: [
      {id: 'lighthouse', title: 'The lighthouse', hint: 'Fly close round a lighthouse on the coast', site: 'lighthouse', how: 'near', m: 90, up: 60},
      {id: 'castle', title: 'The castle on the hill', hint: 'Buzz the towers of a castle in the open country', site: 'castle', how: 'near', m: 120, up: 110},
      {id: 'pagoda', title: 'The forest pagoda', hint: 'Find the pagoda in the deep woods', site: 'pagoda', how: 'near', m: 90, up: 75},
      {id: 'torii', title: 'The gate in the sea', hint: 'Fly through the red gate standing in the shallows', site: 'torii', how: 'through'},
      {id: 'stones', title: 'The standing stones', hint: 'Fly low through the stone circle in the meadows', site: 'stones', how: 'through'},
      {id: 'redarch', title: 'The red arch', hint: 'Fly under the great arch in the desert', site: 'redarch', how: 'through'},
      {id: 'icearch', title: 'The ice arch', hint: 'Fly under the frozen arch in the snow', site: 'icearch', how: 'through'},
      {id: 'pyramids', title: 'The lost pyramids', hint: 'Pass close by the pyramids in the sands', site: 'pyramids', how: 'near', m: 190, up: 150},
      {id: 'windmill', title: 'The old windmill', hint: 'Say hello to a windmill among the fields', site: 'windmill', how: 'near', m: 70, up: 50},
      {id: 'statue', title: 'The Good Boy monument', hint: 'Some town has put up a very large golden dog', site: 'statue', how: 'near', m: 100, up: 90},
      {id: 'balloon', title: 'Balloon morning', hint: 'Pass close by a hot-air balloon', test: 'balloon'},
      {id: 'blimp', title: 'The blimp', hint: 'Catch up with the blimp', test: 'blimp'},
      {id: 'flock', title: 'Birds of a feather', hint: 'Fly through a flock of birds', test: 'flock'},
      {id: 'clouds', title: 'Above the clouds', hint: 'Climb until the clouds are below you', test: 'clouds'},
      {id: 'storm', title: 'Singing in the rain', hint: 'Fly into a thunderstorm, when one comes', test: 'storm'},
      {id: 'treats', title: 'Who\'s a good boy?', hint: 'Eat every treat on a trail', test: 'treats'}]},

    sf: {name: 'San Francisco', group: 'Cities at full size', lat: 37.8085, lon: -122.4560, heading: 4.94, mini: 1, city: 'sf', metro: .4,
      credit: 'buildings and streets: <a href="https://data.sf.gov/" target="_blank" rel="noopener">DataSF</a> (City and County of San Francisco)',
      sites: {golden: {model: 'golden', at: [37.81406, -122.47768], to: [37.82540, -122.47930], y: 0}, bay: {model: 'bay', at: [37.7902, -122.3853], to: [37.7953, -122.3804], y: 0}, bay2: {model: 'bay', at: [37.80039, -122.37557], to: [37.80546, -122.37072], y: 0},
        coit: {model: 'coit', at: [37.80238, -122.40582]}, palace: {model: 'palace', at: [37.80290, -122.44840], yaw: 1.2, raze: true}, alcatraz: {model: 'lighthouse', at: [37.82620, -122.42215], size: .75}},
      cards: [{id: 'golden', title: 'Under the Golden Gate', hint: 'Fly between the towers, beneath the deck', site: 'golden', how: 'through'}, {id: 'goldenover', title: 'Over the Golden Gate', hint: 'Fly over the deck, between the cables', site: 'golden', how: 'over'},
        {id: 'baybridge', title: 'The Bay Bridge', hint: 'Fly under the Bay Bridge', site: ['bay', 'bay2'], how: 'through'}, {id: 'alcatraz', title: 'Alcatraz', hint: 'Fly close round the lighthouse on the Rock', site: 'alcatraz', how: 'near', m: 110, up: 80},
        {id: 'coit', title: 'Coit Tower', hint: 'Round the tower on Telegraph Hill', site: 'coit', how: 'near', m: 90, up: 90}, {id: 'palace', title: 'Palace of Fine Arts', hint: 'Low past the dome by the Marina', site: 'palace', how: 'near', m: 90, up: 80}]},

    paris: {name: 'Paris', group: 'Cities at full size', lat: 48.8530, lon: 2.2760, heading: 1.15, mini: 1, city: 'paris', metro: .46,
      credit: 'buildings, streets, water and trees: <a href="https://geoservices.ign.fr/bdtopo" target="_blank" rel="noopener">BD TOPO®</a> (IGN)', sites: {},
      cards: [{id: 'eiffel', title: 'Under the Eiffel Tower', hint: 'Fly between its legs', mark: 'tower', how: 'through'}, {id: 'etoile', title: 'The Arc de Triomphe', hint: 'Fly through the arch, down the Champs-Élysées', mark: 'arch', how: 'through'},
        {id: 'louvre', title: 'The Louvre', hint: 'Skim the glass pyramid', mark: 'glass', how: 'near', m: 45, up: 45}, {id: 'notredame', title: 'Notre-Dame', hint: 'Pass close by the towers', mark: 'church', how: 'near', m: 110, up: 115},
        {id: 'seine', title: 'Down the Seine', hint: 'Follow the river, low over the water', test: 'river'}]},

    nyc: {name: 'New York', group: 'Cities at full size', lat: 40.6925, lon: -74.0265, heading: .42, mini: 1, city: 'nyc', metro: .5,
      credit: 'buildings, streets, water and parks: <a href="https://opendata.cityofnewyork.us/" target="_blank" rel="noopener">NYC Open Data</a>; New Jersey and the shoreline: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL)',
      sites: {empire: {model: 'empire', at: [40.74844, -73.98566], yaw: 2.077}, chrysler: {model: 'chrysler', at: [40.75162, -73.97553], yaw: .506}, freedom: {model: 'freedom', at: [40.71300, -74.01337], yaw: .3}, liberty: {model: 'liberty', at: [40.68925, -74.04454], yaw: 2.4},
        brooklyn: {model: 'brooklyn', at: [40.70760, -73.99865], to: [40.70438, -73.99458], y: 0}, manhattan: {model: 'manhattan', at: [40.70905, -73.99160], to: [40.70540, -73.98956], y: 0},
        williamsburg: {model: 'williamsburg', at: [40.71478, -73.97545], to: [40.71290, -73.96930], y: 0}, queensboro: {model: 'cantilever', at: [40.75870, -73.95865], to: [40.75410, -73.94822], y: 0}},
      cards: [{id: 'liberty', title: 'The Statue of Liberty', hint: 'Fly close round her', site: 'liberty', how: 'near', m: 120, up: 120}, {id: 'brooklyn', title: 'Under the Brooklyn Bridge', hint: 'Fly beneath the deck', site: 'brooklyn', how: 'through'},
        {id: 'empire', title: 'The Empire State Building', hint: 'Round the top of it, near the mast', site: 'empire', how: 'near', m: 120, low: 270, up: 470}, {id: 'chrysler', title: 'The Chrysler Building', hint: 'Pass its steel crown', site: 'chrysler', how: 'near', m: 110, low: 200, up: 350},
        {id: 'freedom', title: 'One World Trade Center', hint: 'Circle its upper floors', site: 'freedom', how: 'near', m: 130, low: 250, up: 560}, {id: 'eastriver', title: 'The East River bridges', hint: 'Fly under the Manhattan or the Williamsburg Bridge', site: ['manhattan', 'williamsburg'], how: 'through'},
        {id: 'queensboro', title: 'The 59th Street Bridge', hint: 'Fly under the Queensboro', site: 'queensboro', how: 'through'}]},

    rio: {name: 'Rio de Janeiro', group: 'Cities at full size', lat: -22.9860, lon: -43.1800, heading: .3, mini: 1, city: 'rio', metro: .42, flaw: [199166, 296568, 199180, 296580],
      credit: 'streets, coast and buildings: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, with outlines from <a href="https://github.com/microsoft/GlobalMLBuildingFootprints" target="_blank" rel="noopener">Microsoft</a> (ODbL); many heights estimated',
      sites: {redeemer: {model: 'redeemer', at: [-22.95180, -43.21240], yaw: 1.571, size: 1.35}, sugarloaf: {model: 'sugarloaf', at: [-22.94930, -43.15460], y: 0}},
      cards: [{id: 'redeemer', title: 'Christ the Redeemer', hint: 'Fly round him, on top of Corcovado', site: 'redeemer', how: 'near', m: 110, up: 90}, {id: 'sugarloaf', title: 'Sugarloaf Mountain', hint: 'Circle the great rock at the mouth of the bay', site: 'sugarloaf', how: 'near', m: 260, up: 470}, {id: 'rioblimp', title: 'Copacabana by blimp', hint: 'Catch up with the blimp', test: 'blimp'}]},

    giza: {name: 'Giza', group: 'The real Earth', lat: 29.9930, lon: 31.1480, heading: 3.9, mini: 1, glade: [29.9752, 31.1335, 760],
      sites: {khufu: {model: 'pyramid', at: [29.97917, 31.13422], size: 1.175, clear: 240}, khafre: {model: 'pyramid', at: [29.97604, 31.13080], size: 1.1}, menkaure: {model: 'pyramid', at: [29.97253, 31.12826], size: .55}, sphinx: {model: 'sphinx', at: [29.97527, 31.13760], yaw: 1.571}},
      cards: [{id: 'khufu', title: 'The Great Pyramid', hint: 'Pass close by the biggest of the three', site: 'khufu', how: 'near', m: 190, up: 170}, {id: 'sphinx', title: 'The Sphinx', hint: 'Low past the Sphinx, nose to nose', site: 'sphinx', how: 'near', m: 80, up: 50}, {id: 'gizaballoon', title: 'Balloons over the desert', hint: 'Pass close by a hot-air balloon', test: 'balloon'}]},
    fuji: {name: 'Mount Fuji', group: 'The real Earth', lat: 35.20, lon: 138.58, heading: .65, snow: 1800, clear: true, sites: {chureito: {model: 'pagoda', at: [35.2560, 138.6400], size: 1.1, yaw: .4}, torii: {model: 'torii', at: [35.2200, 138.6010], yaw: .65}, summit: {model: 'torii', at: [35.3660, 138.7300], size: .6, yaw: .9}},
      cards: [{id: 'fujigate', title: 'The gate to the mountain', hint: 'Fly through the red gate on the way in', site: 'torii', how: 'through'}, {id: 'fujipagoda', title: 'Fuji and the pagoda', hint: 'Pass the pagoda at the mountain\'s foot', site: 'chureito', how: 'near', m: 100, up: 90}, {id: 'fujitop', title: 'The top of Fuji', hint: 'Fly to the gate on the summit', site: 'summit', how: 'near', m: 130, up: 100}]},
    alps: {name: 'The Alps', group: 'The real Earth', lat: 46.05, lon: 7.76, heading: 3.4, sites: {chapel: {model: 'castle', at: [46.0230, 7.7480], size: .6, yaw: .6}},
      cards: [{id: 'alpcastle', title: 'The castle over Zermatt', hint: 'Buzz the castle in the valley', site: 'chapel', how: 'near', m: 110, up: 90}, {id: 'matterhorn', title: 'The Matterhorn', hint: 'Reach the peak itself', test: 'matterhorn'}]},
    fjords: {name: 'Norwegian Fjords', group: 'The real Earth', lat: 61.05, lon: 5.20, heading: 1.0, sites: {ship: {model: 'longship', at: [61.0840, 5.3000], y: 0, yaw: 1.4, size: 1.3}, stave: {model: 'church', at: [61.0950, 5.3400], yaw: 1.2, size: 1.2}},
      cards: [{id: 'longship', title: 'The longship', hint: 'Low past the ship on the fjord', site: 'ship', how: 'near', m: 80, up: 50}, {id: 'stave', title: 'The stave church', hint: 'Find the old timber church above the water', site: 'stave', how: 'near', m: 100, up: 80}]},
    canyon: {name: 'Grand Canyon', group: 'The real Earth', lat: 36.012, lon: -112.12, heading: .15, rocky: true, wild: true, sites: {tower: {model: 'watchtower', at: [36.0440, -111.8262], size: 1.1}, rock: {model: 'arch', at: [36.0480, -112.1120], tintA: [.55, .24, .12], yaw: .15, size: .9}},
      cards: [{id: 'canyonarch', title: 'The arch on the rim', hint: 'Fly under the arch, out over the canyon', site: 'rock', how: 'through'}, {id: 'watchtower', title: 'The desert watchtower', hint: 'East along the rim to the old stone tower', site: 'tower', how: 'near', m: 90, up: 60}]},
    hawaii: {name: 'Hawaii', group: 'The real Earth', lat: 19.75, lon: -154.92, heading: 4.8, sites: {light: {model: 'lighthouse', at: [19.7410, -155.0878], size: .9}}, cards: [{id: 'hilo', title: 'The Hilo light', hint: 'Round the lighthouse on the shore', site: 'light', how: 'near', m: 100, up: 70}, {id: 'maunakea', title: 'Mauna Kea', hint: 'Climb to the top of the big volcano', test: 'maunakea'}]},
    yosemite: {name: 'Yosemite', group: 'The real Earth', lat: 37.7120, lon: -119.6900, heading: 1.2, wild: true, sites: {}, cards: [{id: 'halfdome', title: 'Half Dome', hint: 'Fly up the valley to the great split dome', test: 'halfdome'}, {id: 'valleyflock', title: 'Valley birds', hint: 'Fly through a flock of birds', test: 'flock'}]}
  };
  const params = new URLSearchParams(location.search), here = params.get('world') !== 'earth' ? 'invented' : params.has('lat') && params.has('lon') ? 'earth' : all[params.get('at')] && all[params.get('at')].lat !== undefined ? params.get('at') : 'alps';
  const link = key => key === 'invented' ? './' : '?world=earth&at=' + key;
  // The menu: a button in the header that opens the list of places.
  function menu() {
    const nav = document.createElement('nav'); let group = null, html = '';
    for (const [key, p] of Object.entries(all)) { if (p.group !== group) { group = p.group; html += group ? '<h3>' + group + '</h3>' : ''; } html += `<a href="${link(key)}"${key === here ? ' aria-current="true"' : ''}>${p.name}</a>`; }
    nav.innerHTML = `<details><summary>${all[here] ? all[here].name : 'Earth'}</summary><div>${html}</div></details>`;
    document.querySelector('header strong').after(nav);
    const box = nav.firstChild; addEventListener('pointerdown', e => { if (!nav.contains(e.target)) box.open = false; });
    box.addEventListener('keydown', e => { if (e.code === 'Escape') { box.open = false; box.firstChild.focus(); } e.stopPropagation(); });
  }
  return {all, here, link, menu};
})();
