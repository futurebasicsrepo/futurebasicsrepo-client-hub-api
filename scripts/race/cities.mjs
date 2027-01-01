// The seven cities of City Circuit: where each circuit turns, and what stands beside it.
//
// corners   the junctions the loop turns at, [lat, lng]; build-circuits.mjs asks a street router for the road between each pair
// theme     the city's light and colour: sky (top, horizon), ground, the colours its ordinary buildings come in, how tall they run,
//           whether it is raced at night (lit windows, neon), what lines its streets (trees, palms, flags) and on which streets
// water     the bay, harbour or river: { poly: [[lat, lng]…] } or a river as { line: [[lat, lng]…], w: metres }
// parks     green ground: [[lat, lng]…]
// landmarks real places at their real coordinates. kind picks the model in src/race/city.js; h, w, d are metres; rot is the compass
//           bearing its front faces; far: seen on the skyline, not driven past (no call-out); call: how near the car is when it is named
//
// Coordinates are from public maps. A landmark is drawn as a simple model in its own colours, not a copy of any artwork.
const C = { stone: 0xd9d2c0, cream: 0xe8dcc4, brick: 0xa8523a, glass: 0x9fb8c9, slate: 0x5b6470, white: 0xf4f1ea, gold: 0xd4af37, copper: 0x6fae9a, red: 0xc1121f };

export const CITIES = [
  { id: 'philadelphia', name: 'Philadelphia', country: 'USA',
    corners: [[39.95372, -75.16555], [39.95805, -75.17075], [39.96395, -75.17890], [39.96272, -75.17320], [39.96235, -75.16250], [39.95560, -75.16330]],
    theme: { sky: [0x4f9fe8, 0xdff1ff], escapes: 1, tanks: 1, ground: 0xd9d6cc, pal: [0xa8523a, 0xc9b79c, 0x8a9aa8, 0x6d4c41, 0xb9643f, 0xd8d2c4], tall: [14, 90], kerb: [0xc1121f, 0xffffff], tree: 0x4c8c4a, trees: 'Parkway|Spring Garden', flags: 'Parkway', fronts: ['brick', 'brick', 'stone', 'glass'], sun: [136, 47], photoSky: 'day', crowd: 'Parkway|Broad|Kennedy', murals: 9, carts: ['CHEESESTEAKS', 'SOFT PRETZELS', 'WATER ICE', 'HOAGIES', 'ROAST PORK', 'COFFEE'],
      // what people wear to a race here: the town's teams' greens, reds, oranges and blues among the everyday
      wear: [0x004c54, 0xe81828, 0xf74902, 0x006bb6, 0xffffff, 0x1d1d22, 0x8a8f96, 0x2f5d8a, 0xd9d6cc, 0x004c54, 0xe81828, 0xf6c343] },
    // The street at each point of the course, where the router's own account of it was wrong: it called everything from Logan Circle to
    // Broad Street "Logan Circle". These are from asking which road each point is on. [first point, street] runs.
    // The skate run (src/race/skate.js): a stretch of the course, from one of its points to another, and the score that wins it. Here the
    // Parkway, from its foot by LOVE Park to the Art Museum's steps. The hub reads the target from circuits.json too (src/race-routes.js).
    skate: { from: 26, to: 204, target: 75000, name: 'the Parkway',
      // flights of steps to skate (roam.js): how far along, how far off the middle (left is plus), how many steps
      steps: [{ at: 250, off: -21, n: 5 }, { at: 470, off: 24, n: 4 }, { at: 610, off: -21, n: 6 }, { at: 790, off: -24, n: 5 }, { at: 980, off: -21, n: 7 }, { at: 1180, off: -22, n: 5 }, { at: 1370, off: 24, n: 4 }],
      // where she can hop off the board and play: metres along the run, which side (1 is her left), metres from the middle of the street to
      // the middle of the pitch, and who is there (src/race/pitch.js)
      spots: [{ kind: 'hoops', at: 385, side: -1, off: 22.5, name: 'Logan Circle court', who: 'Tasha', line: 'We play to five. Threes are two here. You in?' },
        { kind: 'soccer', at: 800, side: 1, off: 24, name: 'Parkway cage', who: 'Dre', line: 'You skate? We need one more. First to three.' },
        { kind: 'store', at: 530, side: 1, off: 18, name: 'Future Basics, Parkway', who: 'Ana', line: 'Welcome in. Everything on the wall is in the shop today.' },
        { kind: 'bar', at: 700, side: -1, off: 18, name: 'Parkway Taproom', who: 'Lou', voice: 'lou', keeper: 'lou', line: 'What can I get you?' }] },
    streets: [[0, 'John F. Kennedy Boulevard'], [7, 'North 16th Street'], [25, 'Benjamin Franklin Parkway'], [80, 'Logan Circle'], [100, 'Benjamin Franklin Parkway'], [203, 'Eakins Oval'], [225, 'Spring Garden Street'],
      [250, 'Pennsylvania Avenue'], [280, 'Hamilton Street'], [310, 'North 20th Street'], [325, 'Spring Garden Street'], [425, 'North Broad Street'], [555, 'John F. Kennedy Boulevard']],
    // the buildings Philadelphia is known by that the course passes, by their name on the map → the name the game calls out
    known: { 'Masonic Temple': 'Masonic Temple', 'Pennsylvania Academy of the Fine Arts': 'Academy of the Fine Arts', 'Arch Street United Methodist Church': 'Arch Street Methodist Church', 'Inquirer Building': 'The Inquirer Building',
      'Parkway Central Library': 'Free Library of Philadelphia', 'Barnes Foundation': 'The Barnes Foundation', 'Rodin Museum': 'Rodin Museum', 'Academy of Natural Sciences of Drexel University': 'Academy of Natural Sciences',
      'Comcast Center': 'Comcast Center', 'Three Logan Square': 'Three Logan Square', 'One Liberty Place': 'One Liberty Place', 'Penn Center Suburban Station': 'Suburban Station', 'Municipal Services Building': 'Municipal Services Building',
      'Family Court Building': 'Family Court Building', 'Philadelphia Pennsylvania Temple': 'Philadelphia Temple', 'Congregation Rodeph Shalom': 'Rodeph Shalom', 'Calder Gardens': 'Calder Gardens', 'The Packard': 'The Packard Building',
      'Centre Square I': 'Centre Square', 'Spring Garden Towers': 'Spring Garden Towers', 'Friends Select School': 'Friends Select School', 'Terminal Commerce Building': 'Terminal Commerce Building' },
    water: [{ line: [[39.9700, -75.1900], [39.9665, -75.1855], [39.9620, -75.1835], [39.9560, -75.1822], [39.9500, -75.1822]], w: 120 }],
    parks: [[[39.9587, -75.1718], [39.9587, -75.1698], [39.9573, -75.1698], [39.9573, -75.1718]], [[39.9648, -75.1805], [39.9640, -75.1775], [39.9626, -75.1780], [39.9634, -75.1810]], [[39.9547, -75.1663], [39.9547, -75.1650], [39.9537, -75.1650], [39.9537, -75.1663]], [[39.9690, -75.1850], [39.9665, -75.1820], [39.9650, -75.1832], [39.9672, -75.1868]]],
    landmarks: [
      { name: 'City Hall', at: [39.9524, -75.1636], kind: 'phlcityhall', w: 140, d: 140, h: 36, tower: 167, c: C.stone, c2: 0x6f7f8a, call: 330 },
      { name: 'LOVE Park', at: [39.9542, -75.1657], kind: 'lovepark', r: 14, jet: 12, sculpture: C.red },
      { name: 'Cathedral Basilica', at: [39.9574, -75.1688], kind: 'basilica', clear: 46, w: 42, d: 64, h: 26, dome: 20, c: 0x8a5d47, c2: C.copper, rot: 250 },
      { name: 'Swann Fountain, Logan Circle', at: [39.9580, -75.1708], kind: 'swann', r: 24, jet: 16 },
      { name: 'The Franklin Institute', at: [39.9582, -75.1731], kind: 'institute', clear: 66, w: 90, d: 60, h: 22, cols: 6, c: C.stone, rot: 90 },
      { name: 'Philadelphia Museum of Art', at: [39.9658, -75.1813], kind: 'artmuseum', clear: 130, w: 170, d: 80, h: 30, cols: 8, wings: 1, steps: 1, c: 0xe3c98f, c2: 0x4f8f8b, rot: 135, call: 420 },
      { name: 'Comcast Technology Center', at: [39.9550, -75.1705], kind: 'skyscraper', h: 342, w: 44, d: 40, c: 0x9fb6c8, cap: 'lantern', far: 1 },
      { name: 'Liberty Place', at: [39.9526, -75.1680], kind: 'skyscraper', h: 288, w: 42, d: 42, c: 0x4a6fa5, cap: 'spire', far: 1 },
    ] },
  { id: 'san-francisco', name: 'San Francisco', country: 'USA',
    corners: [[37.79660, -122.39470], [37.80105, -122.39885], [37.80665, -122.40560], [37.80835, -122.41010], [37.80805, -122.41570], [37.80395, -122.41495], [37.80055, -122.41020], [37.79790, -122.40640], [37.79555, -122.40335], [37.79325, -122.40290], [37.79375, -122.39690, 'car'], [37.79470, -122.39500, 'car']],
    theme: { sky: [0x5aa6e6, 0xf3ede2], escapes: 1, tanks: 1, ground: 0xdcd8cc, pal: [0xf2c6a0, 0xa7d0cd, 0xf7e3a1, 0xe59a8f, 0xffffff, 0xb5c7e3, 0xd9b8d6], tall: [10, 46], kerb: [0xc0362c, 0xffffff], tree: 0x5a9367, trees: 'Embarcadero|Columbus', palms: 'Embarcadero', crowd: 'Embarcadero', carts: ['SOURDOUGH', 'CRAB ROLLS', 'COFFEE', 'OYSTERS', 'GELATO', 'TAMALES'], fronts: ['boards', 'boards', 'stone', 'glass'], sun: [230, 36] },
    water: [{ poly: [[37.7890, -122.3885], [37.7950, -122.3922], [37.8008, -122.3972], [37.8068, -122.4040], [37.8092, -122.4098], [37.8096, -122.4300], [37.8400, -122.4900], [37.8400, -122.3500], [37.7890, -122.3500]] }],
    parks: [[[37.8013, -122.4107], [37.8013, -122.4093], [37.8003, -122.4093], [37.8003, -122.4107]], [[37.8034, -122.4068], [37.8034, -122.4048], [37.8014, -122.4048], [37.8014, -122.4068]]],
    landmarks: [
      { name: 'Ferry Building', at: [37.7955, -122.3934], kind: 'ferrybuilding', w: 200, d: 36, h: 17, tower: 75, c: 0xe9e4d8, c2: 0x7d8a8f, rot: 233, call: 330 },
      { name: 'Bay Bridge', at: [37.7880, -122.3880], to: [37.8100, -122.3640], kind: 'bridge', h: 150, c: 0xc3c9cf, far: 1 },
      { name: 'Coit Tower', at: [37.8024, -122.4058], kind: 'tower', h: 64, w: 12, sides: 20, taper: 0.9, cap: 'crown', c: C.white, hill: 70, call: 420 },
      { name: 'Pier 39', at: [37.80866, -122.41058], kind: 'pier', w: 60, d: 150, h: 11, c: 0xb9ccd6, c2: 0x2f5d8a, rot: 0, text: 'PIER 39' },
      { name: 'Alcatraz', at: [37.8267, -122.4230], kind: 'island', r: 190, h: 34, c: 0x8d8a78, far: 1 },
      { name: 'Golden Gate Bridge', at: [37.8105, -122.4772], to: [37.8275, -122.4796], kind: 'bridge', h: 227, c: 0xc0362c, far: 1 },
      { name: "Fisherman's Wharf", at: [37.8083, -122.4157], kind: 'sign', h: 14, w: 12, text: "FISHERMAN'S WHARF", c: 0x1d4e89, c2: 0xf6c343, ring: 1 },
      { name: 'Saints Peter and Paul, Washington Square', at: [37.8013, -122.4103], kind: 'church', w: 34, d: 60, h: 24, spires: 58, c: C.white, rot: 190 },
      { name: 'Transamerica Pyramid', at: [37.7952, -122.4028], kind: 'pyramid', h: 260, w: 53, c: 0xf2f0ea, call: 420 },
      { name: 'Salesforce Tower', at: [37.7897, -122.3969], kind: 'skyscraper', h: 326, w: 50, d: 50, c: 0xa9c4d6, cap: 'round', far: 1 },
      { name: 'Cable car', at: [37.8057, -122.4150], kind: 'cablecar', rot: 170, call: 0 },
    ] },
  { id: 'las-vegas', name: 'Las Vegas', country: 'USA',
    corners: [[36.11470, -115.17290], [36.12120, -115.17200], [36.12420, -115.17140], [36.12140, -115.16280], [36.11440, -115.16230], [36.10790, -115.16230], [36.10760, -115.17280]],
    theme: { night: 1, sky: [0x07051a, 0x4a1160], sea: 0x0a2a3c, ground: 0x1a1722, pal: [0x2a2440, 0x3a2a55, 0x1f2f4f, 0x402040, 0x2b3350], lit: 0xffd9a0, neon: [0xff2d95, 0x00e5ff, 0xffd23f, 0x7b2ff7, 0xff6b35], tall: [18, 130], kerb: [0xff2d95, 0x00e5ff], tree: 0x2f6f4a, palms: 'Las Vegas Boulevard|Strip', fronts: ['glass', 'panel', 'glass'] },
    water: [{ poly: [[36.1138, -115.1756], [36.1138, -115.17305], [36.1118, -115.17305], [36.1118, -115.1756]] }],
    parks: [],
    landmarks: [
      { name: 'Fountains of Bellagio', at: [36.1128, -115.1740], kind: 'fountain', r: 60, jet: 70, line: 1, rot: 90, lit: 0xcfe9ff, call: 300 },
      { name: 'Bellagio', at: [36.1128, -115.1768], kind: 'slab', h: 155, w: 240, d: 32, bend: 1, c: 0xe8dcc0, lit: 0xffd9a0, rot: 90, far: 1 },
      { name: 'Eiffel Tower at Paris Las Vegas', at: [36.1125, -115.1716], kind: 'lattice', h: 165, c: 0xcaa55a, lit: 0xffc94d, call: 300 },
      { name: 'Caesars Palace', at: [36.1163, -115.1752], kind: 'slab', h: 120, w: 150, d: 36, c: 0xf1ede4, lit: 0x38d6c9, rot: 90, columns: 1 },
      { name: 'Flamingo', at: [36.1163, -115.1705], kind: 'slab', h: 95, w: 120, d: 30, c: 0xff5fa2, lit: 0xff5fa2, rot: 270 },
      { name: 'High Roller', at: [36.1176, -115.1682], kind: 'wheel', r: 80, c: 0xffffff, lit: 0x7b2ff7, rot: 0, call: 420 },
      { name: 'The Venetian', at: [36.1215, -115.1702], kind: 'tower', h: 96, w: 15, sides: 4, taper: 1, cap: 'pyramid', c: 0xc98f6b, c2: 0x4d8f7a, clock: 0, lit: 0xffd9a0 },
      { name: 'Treasure Island', at: [36.1247, -115.1722], kind: 'slab', h: 120, w: 130, d: 34, c: 0xd98a63, lit: 0xffb347, rot: 90, far: 1 },
      { name: 'Sphere', at: [36.1208, -115.1617], kind: 'sphere', clear: 92, r: 56, call: 460 },
      { name: 'The Cosmopolitan', at: [36.1098, -115.1741], kind: 'skyscraper', h: 184, w: 60, d: 36, c: 0x3b4a6b, cap: 'flat', lit: 0x9ad0ff },
      { name: 'Luxor', at: [36.0955, -115.1761], kind: 'pyramid', h: 107, w: 180, c: 0x15151c, beam: 1, far: 1 },
      { name: 'The Strat', at: [36.1475, -115.1566], kind: 'tower', h: 350, w: 16, sides: 12, taper: 0.5, cap: 'pod', c: 0xcfd3da, lit: 0xff2d95, far: 1 },
    ] },
  { id: 'paris', name: 'Paris', country: 'France',
    corners: [[48.86605, 2.32045], [48.86930, 2.30900], [48.87330, 2.29700], [48.87330, 2.29370], [48.86790, 2.29030], [48.86320, 2.28790, 'car'], [48.86250, 2.29010, 'car'], [48.86135, 2.29190, 'walk'], [48.86095, 2.29035, 'walk'], [48.85945, 2.29240], [48.86170, 2.30200], [48.86290, 2.31300], [48.86495, 2.31390], [48.86500, 2.31900]],
    theme: { sky: [0x6aa3e0, 0xfbe3c6], grown: 11.5, sea: 0x3f5348, ground: 0xd8d2c2, pal: [0xe8dcc4, 0xdccfb4, 0xefe6d2, 0xe2d5ba], roof: 0x5b6470, tall: [20, 30], kerb: [0x1d4ed8, 0xffffff], tree: 0x5f9a55, trees: 'Champs|Reine|Albert|Orsay|Branly|Kléber', fronts: ['stone'], sun: [250, 20], sunColor: 0xffd9a8 },
    water: [{ line: [[48.8520, 2.2760], [48.8572, 2.2862], [48.8605, 2.2922], [48.8628, 2.2990], [48.8634, 2.3060], [48.8637, 2.3137], [48.8632, 2.3205], [48.8610, 2.3290]], w: 125 }],
    parks: [[[48.8668, 2.3130], [48.8684, 2.3190], [48.8670, 2.3198], [48.8660, 2.3150]], [[48.8598, 2.2937], [48.8562, 2.2985], [48.8548, 2.2962], [48.8585, 2.2915]], [[48.8626, 2.2880], [48.8615, 2.2902], [48.8603, 2.2888], [48.8614, 2.2866]], [[48.8618, 2.3115], [48.8618, 2.3145], [48.8580, 2.3142], [48.8580, 2.3112]]],
    landmarks: [
      { name: 'Place de la Concorde', at: [48.8656, 2.3212], kind: 'obelisk', clear: 60, h: 30, c: 0xd8b98a, c2: C.gold, fountains: 1, call: 300 },
      { name: 'Champs-Élysées', at: [48.8698, 2.3075], kind: 'none', call: 200 },
      { name: 'Arc de Triomphe', at: [48.8738, 2.2950], kind: 'arch', w: 45, d: 22, h: 50, c: 0xe7dcc3, rot: 117, call: 420 },
      { name: 'Trocadéro', at: [48.8621, 2.2883], kind: 'wings', w: 190, h: 26, c: C.cream, rot: 132 },
      { name: 'Eiffel Tower', at: [48.8584, 2.2945], kind: 'lattice', clear: 78, h: 330, c: 0x7b5a3c, call: 520 },
      { name: 'Les Invalides', at: [48.8550, 2.3125], kind: 'dome', w: 60, d: 60, h: 50, dome: 46, c: 0xe9dfc9, c2: C.gold, spire: 1, rot: 0, far: 1 },
      { name: 'Pont Alexandre III', at: [48.8639, 2.3136], kind: 'pont', w: 40, len: 150, c: 0xdfe3e2, c2: C.gold, rot: 0, call: 220 },
      { name: 'Grand Palais', at: [48.8661, 2.3125], kind: 'glasshall', w: 200, d: 80, h: 25, dome: 26, c: 0xe5dcc8, c2: 0x9fc7c4, rot: 90 },
      { name: 'Sacré-Cœur, Montmartre', at: [48.8867, 2.3431], kind: 'dome', w: 50, d: 80, h: 40, dome: 40, c: C.white, c2: C.white, hill: 100, far: 1 },
    ] },
  { id: 'tokyo', name: 'Tokyo', country: 'Japan',
    corners: [[35.67470, 139.76000], [35.67170, 139.76500], [35.67760, 139.76990], [35.68380, 139.77440], [35.68480, 139.76900], [35.68495, 139.76650], [35.68130, 139.76590], [35.68105, 139.76250]],
    names: { '晴海通り': 'Harumi-dori · 晴海通り', '銀座ガス灯通り': 'Ginza · 銀座', '中央通り': 'Chuo-dori · 中央通り', '東京駅(改札外)': 'Tokyo Station · 東京駅', '東京駅;M11出入口': 'Tokyo Station · 東京駅', '丸の内室町線': 'Marunouchi · 丸の内', '丸の内 2nd': 'Marunouchi · 丸の内', '日比谷通り': 'Hibiya-dori · 日比谷通り', '永代通り': 'Eitai-dori · 永代通り', '行幸通り': 'Gyoko-dori · 行幸通り', '外堀通り': 'Sotobori-dori · 外堀通り' },
    theme: { night: 1, sky: [0x050818, 0x26357a], grown: 8.5, sea: 0x0c1a1c, ground: 0x16181f, pal: [0x232733, 0x2b3142, 0x1d2430, 0x30323d, 0x26303f], lit: 0xfff1c9, neon: [0xff3b3b, 0x29c4ff, 0xfff275, 0xff7ad9, 0x6dffb0], tall: [22, 110], kerb: [0xff3b3b, 0xffffff], tree: 0x2f6f55, trees: 'Hibiya|Gyoko', fronts: ['panel', 'glass', 'glass'] },
    water: [{ line: [[35.6870, 139.7612], [35.6822, 139.7607], [35.6782, 139.7600], [35.6752, 139.7586]], w: 46 }],
    parks: [[[35.6868, 139.7545], [35.6868, 139.7602], [35.6760, 139.7590], [35.6760, 139.7530]], [[35.6752, 139.7540], [35.6752, 139.7582], [35.6716, 139.7578], [35.6716, 139.7540]]],
    landmarks: [
      { name: 'Ginza 4-chome, Wako clock', at: [35.6717, 139.7650], kind: 'tower', h: 46, w: 26, sides: 4, taper: 1, cap: 'clock', c: 0xcfc6b3, c2: 0x3d4b57, lit: 0xfff1c9, call: 240 },
      { name: 'Kabuki-za', at: [35.6695, 139.7679], kind: 'kabuki', w: 70, d: 40, h: 22, c: C.white, c2: 0x3d4b57, rot: 300, far: 1 },
      { name: 'Nihonbashi', at: [35.6840, 139.7745], kind: 'lanterns', n: 4, r: 16, c: 0x3d4b57, lit: 0xffe2a8 },
      { name: 'Tokyo Station', at: [35.6812, 139.7663], kind: 'station', w: 300, d: 30, h: 28, c: 0x9b3b2f, c2: 0x4a5560, rot: 285, lit: 0xffd9a0, call: 300 },
      { name: 'Imperial Palace', at: [35.6803, 139.7583], kind: 'castle', w: 60, d: 30, h: 12, c: C.white, c2: 0x3f5d55, rot: 100, call: 380 },
      { name: 'Tokyo International Forum', at: [35.6767, 139.7637], kind: 'glasshall', w: 190, d: 40, h: 58, dome: 0, c: 0x7fb7c9, c2: 0xbfe6f2, rot: 120, lit: 0xbfe6f2 },
      { name: 'Shinkansen', at: [35.6789, 139.7663], to: [35.6749, 139.7632], kind: 'train', c: C.white, c2: 0x1d4e89, call: 0 },
      { name: 'Tokyo Tower', at: [35.6586, 139.7454], kind: 'lattice', h: 333, c: 0xff5a1f, bands: 0xffffff, lit: 0xff7a2f, far: 1 },
      { name: 'Tokyo Skytree', at: [35.7101, 139.8107], kind: 'tower', h: 634, w: 34, sides: 12, taper: 0.25, cap: 'spire', c: 0xbfd4e6, lit: 0x7aa8ff, far: 1 },
    ] },
  { id: 'hong-kong', name: 'Hong Kong', country: 'Hong Kong',
    corners: [[22.28440, 114.15880], [22.28290, 114.16170], [22.28120, 114.16520], [22.27930, 114.16900], [22.27790, 114.16900], [22.27800, 114.16560], [22.27935, 114.16210], [22.28080, 114.15940], [22.28235, 114.15800], [22.28335, 114.15815]],
    theme: { night: 1, sky: [0x1a1250, 0xff9e6d], grown: 8.5, sea: 0x123038, ground: 0x1c2028, pal: [0x2a6f97, 0x468faf, 0x2c4a63, 0x014f86, 0x3a5a78, 0x51708c], lit: 0xffe9b8, neon: [0xff3b3b, 0x29c4ff, 0xfff275, 0x6dffb0, 0xff7ad9], tall: [50, 190], kerb: [0xd62828, 0xffffff], tree: 0x2e6b4c, fronts: ['glass', 'glass', 'panel'], sun: [262, 7], sunColor: 0xffa65c, sunPower: 1.4, fill: 1.1, exposure: 1.05 },
    water: [{ poly: [[22.2866, 114.1500], [22.2874, 114.1570], [22.2876, 114.1620], [22.2860, 114.1665], [22.2852, 114.1720], [22.2856, 114.1850], [22.2985, 114.1850], [22.2985, 114.1500]] }],
    parks: [[[22.2800, 114.1612], [22.2800, 114.1627], [22.2788, 114.1627], [22.2788, 114.1612]]],
    landmarks: [
      { name: 'Two IFC', at: [22.2855, 114.1588], kind: 'skyscraper', h: 412, w: 56, d: 56, c: 0x9fb8c9, cap: 'crown', lit: 0xfff1c9, call: 300 },
      { name: 'Star Ferry', at: [22.2880, 114.1612], kind: 'ferry', c: 0x1f6f4a, c2: C.white, rot: 80, call: 0 },
      { name: 'Hong Kong Observation Wheel', at: [22.2854, 114.1618], kind: 'wheel', r: 30, c: 0xffffff, lit: 0x29c4ff, rot: 100, call: 260 },
      { name: 'Legislative Council, Tamar', at: [22.2812, 114.1660], kind: 'slab', h: 60, w: 90, d: 30, c: 0xbfd0da, lit: 0xfff1c9, rot: 0, gate: 1 },
      { name: 'Lippo Centre', at: [22.2794, 114.1637], kind: 'skyscraper', h: 186, w: 36, d: 36, c: 0x5a7fa3, cap: 'bumps', twin: 44, lit: 0xfff1c9 },
      { name: 'Bank of China Tower', at: [22.2793, 114.1615], kind: 'boc', h: 367, w: 52, c: 0x7fa1b8, c2: C.white, lit: 0xdff3ff, call: 340 },
      { name: 'HSBC Building', at: [22.2803, 114.1594], kind: 'hsbc', h: 180, w: 55, d: 70, c: 0x8e959c, lit: 0xffd9a0, call: 260 },
      { name: 'Court of Final Appeal', at: [22.2809, 114.1601], kind: 'dome', w: 50, d: 40, h: 18, dome: 16, c: C.stone, c2: 0x7d8a8f, rot: 0, call: 0 },
      { name: 'Hong Kong tram', at: [22.2817, 114.1583], kind: 'tram', c: 0x1f6f4a, rot: 60, call: 0 },
      { name: 'Victoria Peak', at: [22.2712, 114.1500], kind: 'hill', r: 900, h: 520, c: 0x173d30, far: 1 },
      { name: 'Mount Cameron', at: [22.2690, 114.1680], kind: 'hill', r: 850, h: 420, c: 0x14362b, far: 1, quiet: 1 },
      { name: 'International Commerce Centre, Kowloon', at: [22.3034, 114.1602], kind: 'skyscraper', h: 484, w: 60, d: 60, c: 0x6f8fa8, cap: 'flat', lit: 0xfff1c9, far: 1 },
      { name: 'Kowloon skyline', at: [22.2975, 114.1720], kind: 'skyline', len: 2400, rot: 85, c: 0x25405c, lit: 0xffe9b8, far: 1, quiet: 1 },
    ] },
  { id: 'london', name: 'London', country: 'UK',
    corners: [[51.50085, -0.12640], [51.50085, -0.12200], [51.50105, -0.11700], [51.50330, -0.11560], [51.50505, -0.11395], [51.50860, -0.11700], [51.51115, -0.11955], [51.50930, -0.12300], [51.50745, -0.12745], [51.50665, -0.12890], [51.50460, -0.13400], [51.50215, -0.14010], [51.50105, -0.13930], [51.50110, -0.13450], [51.50090, -0.12950]],
    theme: { sky: [0x7f97ad, 0xe6eaee], grown: 14, sea: 0x4a4f42, ground: 0xd3d2ca, pal: [0xd9d3c3, 0xcfc8b6, 0x8d5b4c, 0xe2ddd0, 0xb9b2a0], roof: 0x5b6470, tall: [16, 34], kerb: [0xc1121f, 0xffffff], tree: 0x4f8a4c, trees: 'Mall|Birdcage|Embankment', tint: { Mall: 0x8c3b36 }, fronts: ['stone', 'stone', 'brick'], sun: [200, 52], sunPower: 1.7, fill: 1.25, clouds: 0.95, cloud: 0xdfe3e8 },
    water: [{ line: [[51.4900, -0.1238], [51.4975, -0.1228], [51.5009, -0.1218], [51.5045, -0.1203], [51.5086, -0.1170], [51.5098, -0.1100], [51.5095, -0.1000]], w: 235 }, { line: [[51.5040, -0.1310], [51.5030, -0.1350], [51.5022, -0.1385]], w: 34 }],
    parks: [[[51.5047, -0.1300], [51.5053, -0.1385], [51.5028, -0.1400], [51.5012, -0.1385], [51.5015, -0.1300]], [[51.5032, -0.1410], [51.5062, -0.1400], [51.5070, -0.1440], [51.5040, -0.1470]], [[51.5010, -0.1272], [51.5010, -0.1262], [51.5004, -0.1262], [51.5004, -0.1272]]],
    landmarks: [
      { name: 'Big Ben', at: [51.5007, -0.1246], kind: 'tower', h: 96, w: 12, sides: 4, taper: 1, cap: 'clock', c: 0xc9b27c, c2: 0x3d4b57, call: 320 },
      { name: 'Palace of Westminster', at: [51.4994, -0.1247], kind: 'parliament', clear: 165, w: 250, d: 46, h: 24, tower: 98, c: 0xc9b27c, c2: 0x5b6470, rot: 100, call: 0 },
      { name: 'Westminster Abbey', at: [51.4994, -0.1273], kind: 'church', w: 34, d: 110, h: 31, spires: 69, c: 0xd9d4c5, rot: 255, far: 1 },
      { name: 'Westminster Bridge', at: [51.5009, -0.1218], kind: 'none', call: 150 },
      { name: 'London Eye', at: [51.5033, -0.1196], kind: 'wheel', r: 60, c: 0xffffff, rot: 105, call: 330 },
      { name: 'County Hall', at: [51.5020, -0.1190], kind: 'temple', w: 200, d: 50, h: 26, cols: 10, c: C.stone, c2: 0x7a4a3a, rot: 285, call: 0 },
      { name: 'Waterloo Bridge', at: [51.5086, -0.1170], kind: 'none', call: 200 },
      { name: "St Paul's Cathedral", at: [51.5138, -0.0984], kind: 'dome', w: 60, d: 150, h: 34, dome: 40, drum: 30, c: C.stone, c2: 0x8fa3a8, rot: 75, far: 1 },
      { name: 'Somerset House', at: [51.5110, -0.1172], kind: 'temple', w: 180, d: 60, h: 24, cols: 8, dome: 8, c: C.stone, rot: 150, call: 220 },
      { name: 'Horse Guards Parade', at: [51.5047, -0.1286], kind: 'temple', w: 80, d: 30, h: 16, cols: 0, turret: 14, c: C.stone, rot: 270, call: 0 },
      { name: "Nelson's Column, Trafalgar Square", at: [51.5077, -0.1279], kind: 'column', h: 52, c: 0xb9b2a0, fountains: 1, call: 260 },
      { name: 'National Gallery', at: [51.5089, -0.1283], kind: 'temple', w: 140, d: 40, h: 20, cols: 8, dome: 9, c: C.stone, rot: 180, far: 1 },
      { name: 'Admiralty Arch', at: [51.5067, -0.1287], kind: 'arch', w: 56, d: 18, h: 26, openings: 3, c: C.stone, rot: 240, call: 200 },
      { name: 'The Mall', at: [51.5046, -0.1340], kind: 'none', call: 220 },
      { name: 'Victoria Memorial', at: [51.5019, -0.1406], kind: 'column', h: 25, c: C.white, c2: C.gold, wide: 1, call: 0 },
      { name: 'Buckingham Palace', at: [51.5014, -0.1419], kind: 'palace', w: 108, d: 50, h: 24, c: 0xd9d3c3, rot: 70, call: 380 },
      { name: 'Red bus', at: [51.5101, -0.1205], kind: 'bus', c: C.red, rot: 230, call: 0 },
      { name: 'The Shard', at: [51.5045, -0.0865], kind: 'pyramid', h: 310, w: 60, c: 0xa9c4d6, far: 1 },
    ] },
];

// Streets with a course of their own, for the skate run only: a city whose race circuit has no stretch worth skating. `city` is the city it
// is in (a win is kept under that), and `hill` says it is laid on the real ground heights (scripts/race/build-hill.mjs).
// California Street, San Francisco: from Grace Cathedral over the top of Nob Hill, down the cable car line through Chinatown and the
// banks to Market Street, 80 metres down to 4. The loop is closed along Sacramento Street, a block to the north.
const SF = CITIES.find(c => c.id === 'san-francisco');
export const RUNS = [
  { id: 'california-street', city: 'san-francisco', name: 'San Francisco', country: 'USA', hill: true,
    // lanes: where across the road (metres, + to her left) things may stand: not on the uphill cable car track, where the cars come up to meet her
    skate: { from: 5, to: 180, target: 60000, name: 'California Street', steps: [{ at: 165, off: 18, n: 4 }, { at: 305, off: -22, n: 5 }, { at: 825, off: -21, n: 5 }, { at: 1335, off: -21, n: 6 }], lanes: [-5, -3.2, -1.4, 5], cars: { first: 330, every: 300, speed: 4.2, off: 1.75 },
      spots: [{ kind: 'soccer', at: 105, side: 1, off: 24, name: 'Huntington Park cage', who: 'Mari', line: 'Leave the board by the gate. We are one short, first to three.' },
        { kind: 'hoops', at: 970, side: 1, off: 22.5, name: 'California Street court', who: 'Theo', line: 'Lunch run, one short. First to five, take it back past the arc.' },
        { kind: 'store', at: 1330, side: 1, off: 18, name: 'Future Basics, California Street', who: 'Kai', line: 'Welcome in. Everything on the wall is in the shop today.' },
        { kind: 'bar', at: 685, side: -1, off: 18, name: 'Old St Mary’s Taproom', who: 'Rosa', voice: 'rosa', keeper: 'rosa', line: 'What’ll it be?' }],
      sun: [172, 27] }, // the street looks east: late in the day the sun stands over Nob Hill behind her and shines the length of it
    corners: [[37.79149, -122.41355], [37.79360, -122.39706], [37.79456, -122.39730], [37.79243, -122.41367]],
    // kerbside: an everyday street, with cars parked along it, trees in the pavement and people walking, where a race course has barriers
    theme: { ...SF.theme, trees: '', palms: '', kerbside: 'California', crowd: 'California' },
    water: SF.water, parks: [[[37.79240, -122.41225], [37.79250, -122.41130], [37.79195, -122.41118], [37.79184, -122.41213]], [[37.79283, -122.40585], [37.79290, -122.40530], [37.79215, -122.40515], [37.79208, -122.40570]]],
    known: { 'Grace Cathedral': 'Grace Cathedral', 'Fairmont San Francisco': 'Fairmont Hotel', 'Fairmont Hotel': 'Fairmont Hotel', 'InterContinental Mark Hopkins': 'Mark Hopkins', 'Mark Hopkins Hotel': 'Mark Hopkins', 'Pacific-Union Club': 'Pacific-Union Club', 'Old Saint Mary\'s Cathedral': 'Old St Mary\'s', 'Old St. Mary\'s Cathedral': 'Old St Mary\'s', '555 California Street': '555 California', 'Merchants Exchange Building': 'Merchants Exchange', 'Bank of California Building': 'Bank of California' },
    landmarks: [
      { name: 'Transamerica Pyramid', at: [37.7952, -122.4028], kind: 'pyramid', h: 260, w: 53, c: 0xf2f0ea, call: 0 },
      { name: 'Bay Bridge', at: [37.7880, -122.3880], to: [37.8100, -122.3640], kind: 'bridge', h: 150, c: 0xc3c9cf, far: 1 },
      { name: 'Ferry Building', at: [37.7955, -122.3934], kind: 'ferrybuilding', w: 200, d: 36, h: 17, tower: 75, c: 0xe9e4d8, c2: 0x7d8a8f, rot: 233, far: 1 },
      { name: 'Coit Tower', at: [37.8024, -122.4058], kind: 'tower', h: 64, w: 12, sides: 20, taper: 0.9, cap: 'crown', c: 0xf5f3ee, hill: 70, far: 1 },
      { name: 'Salesforce Tower', at: [37.7897, -122.3969], kind: 'skyscraper', h: 326, w: 50, d: 50, c: 0xa9c4d6, cap: 'round', far: 1 },
    ] },
];
