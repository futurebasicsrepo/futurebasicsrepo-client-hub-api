# City Circuit: the racing game on the shop

A racing game for shoppers at `thefuturebasics.com/pages/race`. Win a race, get a discount code. The game is ours: its name, cars and
look are original, and the car names are made up (no car maker's model names, no racing series).

## What a shopper does

1. Opens the page on a film of the city they are up to (see "The home screen") and taps **Race**. The first city is Philadelphia; each city won opens the next:
   Philadelphia, San Francisco, Las Vegas, Paris, Tokyo, Hong Kong, London.
2. Races five rivals for one lap of a circuit laid on that city's real streets, past its landmarks (see "The cities" below). It is
   driven with two thumbs. The left thumb has a stick that starts wherever the thumb lands on the left half of the screen, and **the stick
   turns the car**: pushed right over, it turns as hard as the tyres hold at that speed, so a corner taken too fast runs wide. The right
   thumb has Gas and Brake, and can roll from one to the other without lifting, or slide down to ease off. Off the gas the car rolls and slows. On a
   keyboard: arrows or WASD, space to brake, C for the camera. A controller works too: the left stick and the two triggers. It plays upright or with the phone on its side.
   Two settings in the home screen's settings sheet, kept on the device: **Steering** (Manual to begin with; Assisted makes the car follow the road while
   the stick picks its line across it) and **Braking aid** (on to begin with: the car slows itself for a corner it would not make).
   Facing back down the road for more than a couple of seconds puts the car back on it, pointing the right way.
   The **Cam** button in a race changes the view: close behind the car (to begin with), further back and higher, or from the nose.
3. Starts last. A rival ahead moves over to cover the shopper's line while they close in, then holds: close up (the slipstream helps),
   pull out, pass. A car is solid, so sitting behind one goes at its speed. With assisted steering, a driver who holds the gas and never steers finishes fourth to sixth; with manual steering, a car nobody steers spends the race on the wall.
4. Finishes on the podium (first to third): that is a win. The city's car unlocks (Philadelphia's is a quad, Tokyo's a twin-turbo
   coupe, and so on) and can be raced anywhere.
5. First win: a **10% code**. All seven cities: a **20% code**. Each once per customer, for one order, for 30 days, usable only by
   that customer.

A shopper who is not signed in can still race. Their win is kept in their browser as a signed receipt, the finish screen asks them to
sign in, and the receipt is handed in when they come back signed in. Signing in always ends on the shop's page of the game: the link is
built as `/customer_authentication/login?return_to=…`, the only one of Shopify's sign-in addresses that comes back (the theme's
`routes.account_login_url` ends on the customer's profile). A browser keeps each
site's wins apart, so from the hub's page the receipts go along in the address (`signInLink`, `carried` in `game.js`).

## The home screen

One full-screen page per city, and one for each skate run (`src/race/home.js`). Swipe between them, tap a tick, or use the arrows. The game
opens at the next city to win. The name at the top left goes back to the shop, whose main menu lists the page as **Arcade**.

- **Behind each page is a film shot in the game**: about four seconds, upright or sideways to suit the screen, with its first frame as a
  still underneath. A phone that is saving data or power, and anyone who has asked for less motion, sees the still. The same film stays up
  while that city is built, with a line saying what is being made.
  **Once a run begins the film is taken off the page.** It fades, and is then removed (`.fbr-reel.gone`) and its video let go; it comes back
  with the menu. While it is up it cannot be touched (`pointer-events: none`), and no picture in the game offers the browser's own menu
  (`-webkit-touch-callout: none`). Left on the page unseen, its still lay under the controls, and a long press on Gas in Chrome on an
  iPhone found it and opened "Save image".
- **One button** says what happens next: Race, Race again, Skate, or "Win Las Vegas first" for a locked city, which goes to the city to win.
- **Race and Skate** at the top stay in the city being looked at: from San Francisco, Skate opens San Francisco's run. From a city with no run
  it opens the one skated last. Every skate page has the cities there are to skate side by side, and a race page whose city has a run has a
  **Skate San Francisco** button. (The tab used to open the first run, Philadelphia's, whatever the city.)
- **The ticks** are the seven cities (red once won) and the skate runs. Under them is one line about the code: what a win is worth, "Sign in
  to claim your 10% off", or the code itself.
- **Cup** is the championship's page ("The championship", below), the last one along, over the film of the city it goes to next.
- **Garage** is a room of its own ("The garage", below).
- **Settings** is a sheet: steering, braking aid, damage, vibration, weather and radio. **Sound** has its own button.

The films and the garage's pictures are in `src/race/film`, made by `node scripts/race/film.mjs --base <a running hub>` (`--only tokyo-up`
for one, `--only car-` for the cars, `--quick` to look at the shots first). It steps the game's clock a frame at a time at the top level of
detail, so they look better than a phone draws live. Shoot a city again when its buildings, light or cars change enough to show. The hub
sends them in byte ranges, which an iPhone needs before it will play a video.

## The championship

The Seven City Cup (`src/race/cup.js`): the seven cities in order, one race each, against the same five drivers, with a table after every race.

- **The rivals** are Ines Marlo, Kofi Brandt, Yuki Sand, Dario Finch and Petra Vale, all made up, each in the colours of one of the grid's teams
  (`LIVERIES` in `cars.js`) whatever they are driving. Each holds so much of the line's speed (`pace`), has better and worse days, and is at their
  best in one city. They have the same names in a race outside the cup: the big screens use them, the nearest car ahead carries its driver's name
  (`tag`), and the message line says who has been passed.
- **Points**: 25, 18, 15, 12, 10 and 8. Level on points, more wins is ahead, then more seconds, and so on, then whoever was ahead last time out.
- **The grid**: the player starts last in the first race. After that it is the table turned over: the leader starts last, and whoever is last starts
  first. A driver who is having a bad season gets a hand, and one who is winning has to do it again.
- **A round counts at the line**, wherever the player finishes. Leaving a race part way leaves the round to be raced. No city is locked in the cup.
- **The end**: a final table and the steps. Winning it puts gold among the paints in the garage. The next season is a little quicker, up to the fourth.
- **The discounts are not touched by it.** A podium in the cup is a podium: it unlocks the car, counts as that city's win and earns what any win earns.
  The cup itself earns no code. It is kept on the device (`prog.cup`, `prog.titles`); the hub is not told of it.

To see how a season goes without drawing it, the test in `test/race.test.js` builds grids and tables from the same file the game uses.

## The cities

Each circuit is a loop of real streets chosen to pass places the city is known for. The street the car is on shows at the top of the
screen (in Tokyo and Hong Kong in both scripts), a landmark is named as the car comes up to it, its name hangs over it in the picture,
and it is marked on the small map.

| City | The lap | What it passes |
|---|---|---|
| Philadelphia, 4.6 km, by day | JFK Boulevard, Benjamin Franklin Parkway, Spring Garden Street, Broad Street | City Hall, LOVE Park, the Cathedral Basilica, Logan Circle, the Franklin Institute, the Museum of Art and its steps |
| San Francisco, 6.0 km, by day | The Embarcadero, Jefferson, Taylor, Columbus Avenue, Montgomery, California, Market | the Ferry Building, Pier 39, Fisherman's Wharf, Washington Square, the Transamerica Pyramid; Coit Tower, Alcatraz and both bridges on the skyline |
| Las Vegas, 5.3 km, by night | Las Vegas Boulevard (the Strip), Sands Avenue, Koval Lane, Harmon Avenue | the Fountains of Bellagio, the Eiffel Tower at Paris Las Vegas, Caesars Palace, the Flamingo, the Venetian, the High Roller, the Sphere |
| Paris, 6.7 km, late afternoon | Champs-Élysées, Avenue Kléber, Trocadéro, Pont d'Iéna, the quays, Pont Alexandre III, Cours la Reine | Place de la Concorde, the Arc de Triomphe, the Trocadéro, the Eiffel Tower, Pont Alexandre III, the Grand Palais |
| Tokyo, 4.5 km, by night | Harumi-dori, Chuo-dori, Tokyo Station, Marunouchi, Hibiya-dori | the Wako clock at Ginza 4-chome, Nihonbashi, Tokyo Station, the Imperial Palace moat; Tokyo Tower and the Skytree on the skyline |
| Hong Kong, 3.2 km, at dusk | Lung Wo Road, Harcourt Road, Queensway, Des Voeux Road Central, Pedder Street, Connaught Road | Two IFC, the Observation Wheel, Tamar, the Lippo Centre, the Bank of China Tower, the HSBC Building; the Peak and Kowloon behind |
| London, 5.0 km, overcast | Westminster Bridge, York Road, Waterloo Bridge, Strand, The Mall, Birdcage Walk | Big Ben, the London Eye, Somerset House, Nelson's Column, Admiralty Arch, The Mall (in its red tarmac), Buckingham Palace, Westminster Abbey |

Every city has its own light and colour (`theme` in `scripts/race/cities.mjs`): brick and limestone in Philadelphia, pastel houses and
palms in San Francisco, neon at night in Las Vegas and Tokyo, cream stone and slate roofs in Paris, glass towers against a sunset in
Hong Kong, Portland stone in London. Water and parks are drawn where they are.

A landmark is a simple model in its own colours at its real coordinates (`src/race/city.js`). It is not a copy of a building's design or
of any artwork. Nothing ordinary is built between a landmark and the road, so it can be seen coming.

On a Google map none of this scenery is drawn, because the map has the real city. The street names and the landmark call-outs stay.

## How it looks

The race is drawn with three.js (the copy the Lab uses, served by the hub at `/race/vendor/three/`), in `src/race/look.js`:

- **Light**: a sky per city (sun height and colour, clouds, stars at night), sun shadows (below), and reflections of that
  sky on paint, glass and water. At night the road is wet, so it mirrors lamps and signs; lamps throw pools of light and cars carry
  headlights and tail lights.
- **Shadows** come from three.js's `SunLight`: two pictures side by side, a sharp one of the ground nearest the camera (about 2 cm to a point on
  the board) and a wider one out to 90 m on the board, 140 m in a race. Each reaches 260 m further back towards the sun, so a tower out of
  sight still throws its shadow. If that light does not load, one plain picture round the car does. It costs about a sixth more draws.
- **Contact shade** (`NOOK`, `SOFT` in `look.js`): the shade things give each other where they are close, worked out from the depth of the picture at
  half its size and then averaged over exactly the tile its looks are turned in. It used to be done at full size with nothing to smooth it,
  which left a fine woven pattern on skin, cloth, paint and brick. Full sun mostly washes it out, as it does in the street.
- **Effects**: glow round bright things, a blur toward the edges at speed, a darker corner to the picture, tyre smoke under hard
  braking, dust off the kerb's edge, sparks off the wall.
- **A photographed sky** (`photoSky`; `PHOTO_FRAG` in `look.js`): a real sky with its clouds, turned so its sun stands where the city's sun does. The
  picture is the upper half of the world only, 3,072 points round, and is kept that sharp on a phone. It goes into the haze at the horizon, under a grey
  sky higher up, and in fog nearly all of it does (`mist`). The sun, which a picture can only show as white, is given back its light.
- **What paint, glass and cloth reflect** is that sky over a street: a ring of building fronts, bright on the side the sun is on and lit at dusk, and
  the road (`street` in `look.js`). It is drawn once, when a run is loaded.
- **The road**: photographed race-track asphalt with the relief of its stones, concrete pavers each side, lane lines, kerbs in the
  city's colours, barriers with boards and a catch fence. A line of arrows shows the way round and where to slow (green, amber, red). What stands
  beside the road is in "Beside the track", below.
  The sky, asphalt and pavers are from Poly Haven (CC0), fetched once by `node scripts/race/build-real.mjs <city> --surfaces` into
  `src/race/real/`. Until they arrive, and if they do not, the drawn sky and road are used.
- **Cars** (`src/race/cars.js`): smooth bodies with glossy paint, dark glass, tyres on rims that turn and steer, brake lights, and a
  body that leans and dips. An open-wheel racer, a quad with its rider, twelve road cars and two motorcycles (below). The racer has a four-element front
  wing, sidepods, floor and diffuser, a halo, a driver whose hands turn the wheel, and a livery painted on its flanks (`LIVERIES`: six
  teams, all made up). When the player drives it, the whole grid is open-wheel cars; in a city's car the rivals are the other cities'
  cars. A car's parts are fused into one mesh per material, so a car is about 40 draws instead of 150.
- **Buildings** (`src/race/city.js`): street fronts by city (stone with tall windows, brick with sashes, boarded houses, glass,
  concrete), shopfronts along the pavement, flat or mansard roofs, windows lit at night.
- **Camera**: four views from the Cam button: chase, the driver's seat ("From the driver's seat", below), far and hood. The HUD shows a
  rev bar and the gear, and the engine note climbs through seven gears.

### Beside the track

`src/race/trackside.js` puts up what a race has round it. It is all beside a race only; a skate run has none of it but the people.

- **The people** (`fans`): the ten of the street, photographed from every side standing, clapping, cheering, waving and filming (`real/fans.ktx2`, or
  `fans.webp`; made by `scripts/race/skater/fans.mjs` from the `walk-` models, so make it again after changing one). Each is two triangles turned to
  the camera, showing the side of them it would see, and their clothes are dyed in the city's colours. They change what they are doing every few
  seconds, and those the player is passing jump. The same picture draws the people further off in a skate run, as the person `crowd.js` puts there
  close by. Over four thousand cost about what the 2,600 plain figures before them did.
- **The grandstand**: eleven rows with stairs, rails, seats in the city's colours and a roof on trusses, nine places in ten taken. `standSpot` in
  `look.js` finds where it goes.
- **The gantry** over the start carries five pairs of lights that come on and go out with the race's own (`lights`). A second one stands halfway round.
- **Screens** (up to three) show the course, the cars on it and the order, drawn again two or three times a second while the player is near.
- **Marshals**, one about every 380 m, each with a flag and a light panel (`flag`): green for the start, yellow for six seconds after the player hits
  something hard, the chequer when the first car is home. That is also when paper goes up at the line (`party`).
- **Boards at 150, 100 and 50 m** before each corner a car must brake hard for (`brakes`, read from the same speeds the guide arrows use).
- **Tyres** stacked against the wall on the outside of the nine slowest corners (`tyres`). They are 72 cm deep and a car meets them before the wall.
  Hitting them costs 60% of what the wall does.
- **Cameras** on towers at the slowest corners, which turn to follow the player; **banners** and **flags** where the crowd is; and **rubber** where the
  cars brake and where they leave the grid.

Nothing is put where another part of the course or a building is (`room`), and `keep` tells `city.js` to grow no tree and stand no lamp there.

**The look stays; only sharpness gives.** A run is built at a level (`LEVELS` in `look.js`) and keeps it: its light, shadows, glow and
blur never go part-way through. If frames come too slowly for a few seconds the picture eases a step in sharpness (`STEPS`, about a seventh
each, three at most). Only a device that cannot hold twenty-odd frames a second even then loses a level, and never the last one.
`localStorage['fbrace.quality']` (0 to 3) pins a level for testing. Level 0 is for testing and pinned use only.

**Low Power Mode is not a slow phone.** An iPhone in Low Power Mode gives a web page thirty frames a second at most. The menu counts how often
frames come with little to draw (`pulse` in `game.js`), and in a run, before the first step down, the game holds the picture for seven frames
and counts again. If frames come no faster with nothing to draw, thirty a second is taken as full speed. (Before this, every phone in Low Power
Mode fell to the lowest level in about fifteen seconds: no shadows, three quarters of a point to a pixel, and a stutter at each step.)

The loading screen waits up to five seconds for the trees, wall surfaces and street objects, so they do not appear mid-race.

The cars, the weather and the shapes of the buildings are modelled in code; their surfaces, the trees and the street objects are scans. The next step up in realism for the cities is
Google's photorealistic 3D tiles, which needs a Maps key.

### The garage

Sixteen vehicles. The racer and the Kessel 6 are there from the start; a podium in a city gives the car with that city's colours, and first
place there gives one more (`first` in `CARS`, `src/race/game.js`). The list is walked in the order of `FLEET`.

| Won by first place in | Vehicle | What it is |
|---|---|---|
| (from the start) | Kessel 6 | a small coupe with its engine behind the back axle |
| Philadelphia | Ironbridge GT | an American endurance car with number plates |
| San Francisco | Blacktop Twin | a long low motorcycle with two big cylinders |
| Las Vegas | Boulevard XL | a full-size luxury SUV |
| Paris | Volata V8 | a mid-engined berlinetta |
| Tokyo | Hairpin 1000 | a faired superbike |
| Hong Kong | Spigolo 12 | a V12 wedge |
| London | Highfield | a tall quiet four-by-four |

**They are our own designs.** What is taken from a kind of car people love is what makes it that kind: where the engine sits, how long the
bonnet is, how the roof falls, how high it stands. The lines, faces, tails, lamps, names and badges are ours. There is no share of a real car
that is safe to copy, so none is copied, and no maker is named anywhere in the game: a test looks for the names.

- **The showroom** (`src/race/garage.js`) is the same model that is raced, on a polished floor under long lights. A finger turns it; **Sit
  inside** puts the player in its seat, where a finger looks about. The paint is kept with the player's progress and is what they race in. Until
  the 3D has come down, or where there is none, the car's photograph stands in.
- **Bodies**: `src/race/stable.js` (six cars, added with `FBRoad.more`) and `src/race/bikes.js` (two motorcycles with their riders, which lean
  into a corner about the line where the tyres touch the road).
- **The grid is the player's own class** (`CLASS`): motorcycles race motorcycles, big cars big cars, repeats in other paint. Rivals are paced to the
  player's car, so every vehicle can win; the choice is how it drives.

To add one: a line in `CARS` (`game.js`) and its id in `CARS` (`src/race.js`), a body, an engine in `ENGINES` (`sound.js`), a cabin in `CABINS`
(`cabin.js`), and `node scripts/race/film.mjs --only =car-<id>` for its photograph. The tests say what is missing.

### From the driver's seat

`src/race/cabin.js` builds the inside of the player's own vehicle and bolts it to the body, so it dives and rolls with it. The view is from where the
driver's eyes are, and the model's own roof, helmet and arms are put away while it is on. The HUD's speed is hidden: the car's own clocks say it.

- **The racer's wheel** is its dashboard: a screen (gear, speed, place, lap time, gap ahead, tyres, energy, pedals), fifteen shift lights, buttons,
  thumb wheels, three rotary switches, paddles, and the driver's gloves on it.
- **Road cars** each have their own dash, wheel, trim and set of clocks (`CABINS`, `CLOCKS`). Where they drive on the left the driver sits on the right.
- **Motorcycles and the quad** have their bars, a clock, gloved hands and mirrors, and the view leans with the machine.
- **The hands** (`src/race/hands.js`) are one modelled right hand and forearm with a joint in every finger, turned over for the left: bare with a
  shirt sleeve in a road car, in a stitched and padded glove in the race cars and on the bikes, in the machine's colours. No grip is drawn
  beforehand: `close` curls each finger joint by joint until it touches the bar it is given, and brings the thumb round to meet it, so the same
  hand fits a thin rim and a fat one (a test closes it round every size). The forearm bends at the wrist towards an elbow that stays put. They
  press as the wheel loads up, the first two fingers pull a paddle at each change of gear, and reach for the lever when a bike brakes. The model
  is `src/race/real/hand.glb` with its pictures `hand-*.webp` (440 KB in all, fetched with the garage and the race), from MakeHuman's CC0 body:
  `blender -b --python scripts/race/skater/hand.py -- <out>`, then `hand2.py -- <out> <skin picture>`, then dedup, prune, weld and quantize as
  for the skater. Until it has come, or on a weak device, the plain hands in `cabin.js` stand in.
- **Clocks** are drawn on a canvas twenty times a second (ten on a slow device) from what the car is doing. None is a picture.
- **Mirrors** share one small picture of the road behind, drawn every other frame (every sixth on a slow device) of only the road, the walls and the
  grid (`LAYER`). A mirror that is knocked off goes dark.
- A cabin's parts are merged by material, so it is about a hundred draws.

### Crashes and damage

`step` in `game.js` measures a knock by the speed it took up, square on to what was hit (`dv`, m/s). Along a wall that is a scrape; nose first it is a crash
that stops the car, throws it back and swings its tail. Two cars that touch share the speed and are pushed apart.

- **The wall stops the bodywork.** `reach` is how far a vehicle stands out from its middle toward the wall, from its size (`BODY`, metres ahead, behind and to
  the side, measured from the models) and the way it is turned, so a nose stops at the barrier and does not go through it. After a knock the car is carried
  round along the wall for half a second, so one crash is one crash. A new vehicle needs its line in `BODY`.

- **Damage** is kept for the front, rear, left and right, 0 to 1 (`run.dmg`). A wreck is a little slower, grips a little less and pulls to its bent side.
  It never puts a race out of reach, and every race starts with the car mended. The setting is Full, Looks only, or Off.
- **What is seen** is `src/race/crash.js`: the skin folds where it was hit, paint is scraped to metal, lamps go out, glass cracks, wings, splitters and mirrors
  hang and then come off, and pieces stay in the road. The windscreen cracks in the driver's view, and a bent nose steams, then smokes.
- **A hard knock** is shown for half a second in slow motion. The race's clock slows with it, so it costs no time. Not for a player who has asked for less motion.

### The driver and the board

`src/race/gear.js` makes the things seen closest up. Both are our own designs.

- **The helmet** (`lid`) is one shell with a chin bar, an eyeport with a rubber seal, a dark visor on two pivots with our wordmark along the top, vents and a lip at
  the back. The driver, both motorcycle riders and the quad rider (with a peak) wear it in their own colours. A mesh marked `userData.whole` keeps its painted picture
  when the car's parts are merged (`fuse` in `cars.js`).
- **The skateboard** (`board`) is a deck of seven plies: round at the nose and tail, bent up into a kick at each end, dished across, grip on top and the graphic under
  it, on trucks with bushings, bolts and round-edged wheels.
- **Clothes** (`loosen`) are eased a few millimetres off the body, so an elbow does not show through a sleeve.
- **Cloth** (`cloth`): creases are worked out on the clothes as they were cut, so they stay with them. They gather at the knees, hips, waist and
  shoulders and stack over the shoes, and are deeper the further the knee is bent (`set({ left, right })`, from `skate.js`). The legs and the tail of the tee
  hang looser than the body and flap with her speed (`wind`). It is done in the material and adds no pictures; past 22 m it is not drawn.

### What you feel

`src/race/feel.js` is the only thing that vibrates; everything goes through it, so the setting turns off all of it.

| Device | What it can do |
|---|---|
| Android phone | Real vibration: knocks by how hard they were, kerbs and slides as a rough road, a tick at each gear change |
| Game controller | The same, on its two motors |
| iPhone | Safari gives a web page no vibration. Up to iOS 26.4 a light tap can be had by flipping one of Apple's own switches; on later versions nothing is felt. A knock there is told by the camera, the flash at the edge of the screen and the sound |

### The road cars

Each city's car is its own design, built in `src/race/roadcars.js` from a few lines drawn along its length: the roof and bonnet, the
waist, how wide it is and where the glass starts. They are ours: none copies a real maker's car, lamps or badge, and none should.

- **The body** is one smooth skin stretched over those lines, with the wheel arches cut out of it and lined in black.
- **The paintwork** is drawn in metres onto five sheets (each side, top, front, back): panel gaps, glass, handles, lamps, grille, number
  plate, stripes and the logo. A second sheet says what is glass, what is lit and what is bare plastic.
- **The rest is modelled**: wheels with six kinds of spoke, discs and calipers, mirrors, splitter, skirts, diffuser, exhausts and wings.
- Your own car is about 36,000 triangles and a rival's about 14,000 (`plain`), from the same lines.

**The logo.** `src/race/wordmark.js` holds the outline of the Future Basics wordmark (`src/icons/wordmark-white.svg`). Anything in the game
that carries the name draws it with `FBWord.draw`: cars, barriers, bus shelters, the skate deck and finish banner. The skater's tee takes it from
the same file when it is made. Never type the name in a font there; a test looks for it.

### The sound

Nothing in the race is a recording: `src/race/sound.js` works it out in the browser.

- **An engine for every car** (`ENGINES`): one push of pressure for each cylinder that fires, a dozen turns of the engine as a loop, played as fast as
  it turns and driven into pipes that ring at their own pitch. A V8's cylinders push unevenly, which is its burble; a V12's run together. The
  gas opens it up, a gear change cuts it and cracks, letting go pops, the rally car's turbo sighs.
- **The nearest rival** has an engine too, on the side it is on, rising as it closes and falling as it goes.
- **The road:** wind, rain, tyres letting go, the wall. The skate run has wheels, the pop, the landing, steel on rails and stone.

### The radio

`src/race/radio.js`: four stations (Grand Prix, Roller Disco, Late Drive, Ragtime). It starts with the tap that starts a race, stops on the home screen, and
goes quiet with the sound button. The note under the street's name changes the station (or R on a keyboard); Settings has them all, and off.
**Every recording is in the public domain** and listed with its source in `src/race/radio/README.md`. Read the last paragraph there before adding
one: an old tune in a new recording is not free. Only the track being played is fetched.

### When the picture is too much for a device

- **Never more than 2.6 million points a frame** (`MOST` in `look.js`), however big the screen: a laptop's full screen at its full sharpness is
  five million.
- **Sharpness eases** after about four seconds of slow frames ("The look stays; only sharpness gives", above). The change is made before the next
  frame is drawn: resizing the canvas wipes it, and a wiped frame is seen as a black blink.
- **A browser can take the picture away** when the graphics chip is overloaded, short of memory, or given something it cannot take. A computer gives it back in a
  moment and the race carries on. A phone does not, so the run is built again there and then on a fresh canvas (`trouble` in `game.js`), up to three more times, each asking
  for less:
  1. a step more simply, and **watched**: before the lights everything is drawn one thing at a time into a corner, asking the chip after each whether it is still there
     (`probe` in `look.js`). If one thing is what stops it, it is known by name.
  2. without that thing, and everything drawn by the same shader (`kin`, `hide`). If it stopped at nothing in particular, **bare** instead: the lowest detail, no picture
     over 1,024, no smoothed edges, no trackside.
  3. bare, and without whatever was found.
  What worked is kept on that device for a week (`fbrace.lighter`: level, bare, skip). After the fourth loss the player is told to close the tab, and under the buttons is
  what the run was doing each time the picture went and the name of the graphics chip. The same words go to the hub's failure log (source `arcade`), so a shader a phone
  cannot take is found from one player's bad evening.
- **A browser can close the whole page** when the phone is short of memory. The game reopens where the player was (`closed`, `reopen` in `game.js`). The first time
  nothing is lowered: a softer picture frees very little memory, so it would cost the look and not fix the cause. If the page is closed again within a day, that kind
  of run loads a step lighter, then one more (`fbrace.lighter-race`, `fbrace.lighter-skate`, kept for a day).
- **A phone holds one copy of a drawn picture, not two.** A phone counts the copy on its graphics chip and the copy in the page it was sent from. Once the chip has a
  picture the game drew itself and it has stood unchanged for 12 seconds, the page's copy is let go (`lean` in `look.js`): about 70 MB in a free skate and 35 MB in
  a race, with nothing changed on screen. Pictures shared between runs (`userData.kept`) and ones redrawn in play (`userData.live`: cabin gauges, the cracked
  windscreen, the gantry screens) are left alone. **A new canvas picture that is redrawn after it is first shown must be marked `userData.live`.** If one is missed,
  it loses one redraw and `FBLook.leaned.missed` counts it. Pictures loaded from files keep both copies for now, because the next run uses them again.
- **File pictures too, when they live for one run.** A picture loaded from a file (`pictures.js`) that only this run uses keeps its smallest sizes in the page (64 dots,
  a few kilobytes) once the chip has the whole of it: about 22 MB more in a free skate. If the chip loses its copy, it is sent from the small one, which is never black,
  and the whole picture is fetched again from the browser's own store and takes its place. **A module that keeps a picture or a model for later runs must load it with
  `{ lasting: true }`** (street furniture, the grandstand crowd, the crew): the next run draws on a new canvas and has to send it again, so its page copy stays.
- **Streaming: only what is near is drawn and held on the graphics chip** (`stream.js`, made in `look.js`). Every mesh is weighed by how large it is on the screen.
  - One smaller than 4 pixels in radius is not drawn. It comes back before it is large enough to be seen arrive, and is let go 15% farther out than it came in. Nothing
    within 90 m is left out, a light or a lit sign counts as larger, and anything over 40 m in radius is always drawn. A larger or sharper screen draws farther.
  - When everything that uses a shape or a file picture has been far for ten seconds, it leaves the chip. It goes back when it is come to, 3 MB a frame at most.
  - Before the lights only what is near the start is sent to the chip (`look.follow` before `shown` says where that is).
  - The game's own `visible` is not touched: a far thing is taken off every layer and put back on the ones it had. Sprites, points, the sky, `userData.always` and
    instanced things the game moves about are left alone.
  - On a phone there is a budget (220 MB of streamed shapes and pictures). Over it the draw distance is drawn in, by half at most. No city reaches it today.
  - **New places should be built on arriving**: `look.stream.zone({ name, at: [x, y], reach, make })`, where `make()` returns `{ add: [objects], drop() }`. The place is
    built when the player is within `reach` and taken apart 25% farther out, so what a city gains costs nothing until it is reached. Nothing uses this yet: today's
    places are built whole with the city, and only what they hold on the chip comes and goes.
  - **A lighter form for what is small.** A thing can name a lighter stand-in (`userData.far`, itself marked `userData.standIn`). It is drawn whole while it is at
    least 90 pixels tall (23 m away on a phone), and the stand-in is drawn in its place while it is smaller. Every detailed figure has one (`lightOf` in
    `player.js`): the same shapes with every 5 cm of them drawn as one point, a fifth of the triangles, on the same bones and in the same clothes.
  - **A figure is left out where it cannot be seen.** Each is 33,000 triangles and used to be drawn three times a frame wherever it stood (the view and both of the
    sun's pictures). `make` in `player.js` now gives the renderer a ball round the whole figure, so it is left out of the view when it is out of sight and out of the
    sun's pictures when it is beyond them.
  - **A whole parked car's shadow is cast by its light skin** (`parked.js`): the same outline in a twentieth of the triangles.
  - Anything added to the scene after the run has begun is taken in hand within a few seconds: people arrive late.
  - `fbrace.stream` set to `false` in the browser's storage turns it off, to compare. `FBLook.streamed` has the counts.
  On an emulated phone at the start of a run, on against off: Philadelphia skate 662 of 1,887 meshes not drawn, 19% fewer draws, 58 MB less on the chip. San Francisco
  skate 327 of 1,063, 37 MB less. A race 371 of 1,686, 11 MB less. The number of triangles in a frame hardly changes (2.3 million in the Philadelphia skate, 3.7 million
  in San Francisco): those are near and large, and need simpler far-off versions of people, cars and trees, which is the next thing to do for speed.
- **It is counted.** The game tells the hub when a run begins, reaches the lights, loses the picture, gets it back, is refused or comes back after the page was closed
  (`tally` in `game.js`, `POST /v1/public/race/health`). The hub keeps a count for the day by city, race or skate, and kind of device (`race_health`), and nothing about who. Staff
  see the share under Sites & health → Insights, "The Arcade on people's devices". A player who blocks the call, or a browser that dies for good, is not counted.
- **What a run holds is let go of as it is left.** The pictures it draws for itself (number plates, liveries, signs) stay with the browser until it sweeps
  up, and on a phone they count: one race after another went from 76 MB to 103. They are emptied in `dispose` (`look.js`); a picture drawn on to a canvas that is not
  a material's own map is registered with `FBLook.mine`, and one kept for the next run is marked `userData.kept`. A race left now keeps about 3 MB.
- **It is sent a little at a time.** `send` (`look.js`) passes the pictures to the graphics chip about 14 MB at a go while the loading screen is up, rather than all of
  them with the first frame. In a race on a phone the rivals' liveries and the parked cars are drawn at half size or less, and the shadows are a little smaller.
- **A phone short of memory closes the whole page** and loads it afresh, with nothing said. The player who chose a city was then back on the home
  screen at the next city to win. So the run being played is noted (`fbrace.playing`), and the note is crossed out when the run is left or the
  page goes out of sight. A page that loads and finds a note opens on that run, says so, and asks less of the device for that kind of run for a
  week (`reopen` in `game.js`).
- **A skate run holds more than a race** (its people, their skins, the street's furniture). On a phone (`hand` in `look.js`) no picture in it is
  larger than 1,536 (but the sky) and the people she passes wear 512 skins (`smaller` in `player.js`). It is drawn as sharp as a race, with the same edges and
  shadows: that costs little now that only one of the two pictures the passes hand to and fro has smooth edges and depth. San Francisco holds
  about 410 MB on the graphics chip (560 before any of this) and a race about 390. Measure again before adding to a skate run.
- **One bad point** (infinite, or not a number) would be spread over the whole screen by the glow, so the shutter pass leaves such points out.

### The weather

Every race draws its own weather (`FBStorm.pick`): clear 30, golden hour 22, overcast 14, dusk 14, rain at night 11, rain by day 9, out of
100. It is never the same twice running, and never rain after rain, so about one race in five is wet. The **Weather** setting on the home
screen fixes it (`localStorage['fbrace.sky']`: `random`, or one of `clear`, `golden`, `overcast`, `dusk`, `rain`, `storm`). The start says
which it is. `FBStorm.dress(kind, theme, way)` keeps the city's colours and changes the sun, the sky, the exposure and the haze (`air`).
Four skies are photographs (Poly Haven, CC0): day, golden, grey and dusk.

A skate run for the prize is always in its golden hour. **The free city** has weather of its own each visit (`FBStorm.outing`, `roam`): golden hour 30,
clear 26, dusk 20, overcast 14 and rain 8, never the same twice running; San Francisco has fog (18) instead of overcast. The **Weather** setting fixes
that too. At dusk the windows and street lamps are lit all over the city, and the light follows the ground up its hills (`highMap` in `storm.js`). In
the rain the road shows the light at the end of the street and each lamp as a streak, worked out in the road's own shader: a slope has no one
reflection, so there is no second view of the city as there is in a race (`film`).

### Rain

`src/race/storm.js` draws the two wet ones, and the lamplight at dusk:

- **The city's light.** Every street lamp and lit shopfront is painted once into one picture of the ground. Each surface, raindrop and
  puff of spray reads the light where it stands from that picture, so 180 lamps cost what one does (by day the lamps are out and the sky lights the rain). Only the followed car's headlights
  are a real lamp.
- **The wet road.** The street is drawn a second time from under the road and laid into the tarmac: sharp in the puddles, drawn out into
  long streaks where the water is a film. Drops ring the puddles near the car.
- **Rain and spray.** Streaks lean with the camera's speed and catch the lamps. Tyres lift plumes, lit red by the car's rain light.

Rain takes the same share of grip and braking from every car (`inRain`), so a wet race is slower but no less fair.

### The film

`look.js` finishes each frame as a camera would. The **shutter** pass works out where each point was a moment ago from its distance and
the camera's movement, and smears it that far; the player's car is marked (an alpha of 0) and stays sharp, so anything see-through drawn
over it must leave the picture's alpha alone. The last pass adds colour, darker corners, grain, and drops on the lens in the cockpit and
hood views.

### The broadcast

`src/race/tv.js` keeps the last 75 seconds of the race (`tape`) and films it (`director`): two shots along the grid before the lights,
and after the flag a replay from a kerbside post, alongside, ahead of the nose, behind the wing, above, and from the car. It plays behind
the result; **Watch replay** clears the panel away and a tap brings it back. Every camera is kept over the road and its pavements.

### Driving

The car is driven through `pedals`, `cornering` and `step` in `game.js`. Nothing in it is a switch.

- **The pedals squeeze in** over about a quarter of a second and come off faster. On a phone, a pedal is all the way down where the thumb lands; sliding the
  thumb down eases it off to a quarter. The ring round the button shows how far down it is. A controller's triggers are read as they are.
- **Seven gears.** The engine pulls hardest two thirds of the way up each one and lets go for a moment at a change. Off the gas it holds the car
  back, more in a low gear.
- **The stick turns the wheel, the wheel loads the tyres, the tyres turn the car.** Each takes a moment, longer at speed. Let go and it straightens.
  Under about 45 km/h the turning circle says how tight it can turn, not the grip.
- **The tyres share their grip.** Hard braking leaves less for the corner. Weight on the front (braking) helps the car turn in; power pushes it wide, and out of a
  slow corner it swings the tail.
- **You feel it:** the body dips, squats and leans, the camera hangs back on the gas, closes up on the brake and tilts into a corner.
- It is the same drive at any frame rate (`ease`), and the rivals and the fairness tests are unchanged.

### Sliding

The car's body turns further than the way it is going (`run.slip`): a little in any hard turn, more under braking and in the rain. It
swings like a weight on a spring, so throwing the stick over brings the tail across. A big slide costs speed. The path the car takes is
still set by its grip, so the steering is no harder than before.

## The fronts

`src/race/fronts.js` draws every wall of a city with one shader, in metres, as one mesh. Its windows, shops and ornament are drawn, not
pictures, so a front is as sharp at 3 m as at 300; only the surface of the wall itself is a photograph. In each bay and floor there is a window set back into the wall: its frame, sill and lintel, the shadow the sun throws into
it, and a room behind the glass that shifts as the car goes by. At street level there are shops with a name over the window (plain words
for what is sold, no real business). `KINDS` is the list of building types: brick, stone, Haussmann with iron balconies, stucco,
Victorian boards, tiled blocks with air-conditioners, office piers, ribbon windows, glass, and a slate mansard. Each has its own bay,
floor, window and colours. A building's own number deals out blinds, curtains and lit windows.

Near the road the fronts also get cornices, awnings, hanging signs and (in cities whose theme says `escapes`) fire escapes. A landmark
model's plain walls are faced the same way (`FACE` in `city.js`). A window smaller than a pixel fades to the front's average colour.

**All seven cities use their real buildings.** `node scripts/race/build-real.mjs <city>` makes `src/race/real/<city>.json` from
OpenStreetMap. `BUILT` in that script says what each city builds with, for buildings whose tags do not say. The aerial ground photograph
is of the United States only; elsewhere the ground is drawn as worn paving.

**Nothing stands in the road.** As a city is built, each landmark's lower 4.6 m is measured against the course. One that reaches into it
is moved straight back until it does not, and an arch the course runs through gets an opening as wide as the road. `stats.blocked` lists
any that still reach in; `test/race.test.js` builds every city and fails if there is one.

## A city from its real buildings (Philadelphia)

Philadelphia is drawn from the real city, not made-up blocks. `node scripts/race/build-real.mjs philadelphia` fetches, once, and writes `src/race/real/`:

- **Buildings** (`philadelphia.json`): every building within about 320 m of the course, and the tall ones further off for the skyline, with its
  true outline and height from OpenStreetMap (about 2,200, most with a measured height; the towers come in their stepped parts). The race road
  is wider than some of the streets it runs on, so the part of a building that would stand in it is cut away along the road's edge. A
  building that stood right across the road is left as its two halves, one each side. The road, its verge and its barriers are the one
  place no building may stand: `test/race.test.js` walks every point of the course and fails if one does.
- **The camera** stays over the road (`overRoad` in `game.js`). At a corner the chase camera would otherwise swing out past the kerb and
  into the building on the corner; the same test checks that it never ends up inside one.
- **Where the photograph lies:** the map service keeps a picture's dots square in degrees, so it covers more ground north to south than was asked for.
  `build-real.mjs` works out what it really covers and writes that down. A test compares the box with the picture's shape.
- **The ground** (`philadelphia-ground.jpg`, and a small one for slower phones): an aerial photograph from USGS NAIP, which is public domain,
  laid exactly under the course. The city's sun is set to the same side as the shadows in the photograph.
- **Building fronts** (`front-*.jpg`): nine photographed fronts (brick, stone, limestone, offices, glass) from ambientCG and Poly Haven, which
  are CC0. A building's front is chosen from what it is and how tall it is, and repeated in whole windows and whole floors. Museums, churches,
  courts and other civic buildings wear limestone.
- **Roofs**: where OpenStreetMap gives a pointed roof or a spire, the building gets one, so the towers end the way the real ones do.
- **Named buildings** (`named` in the file): the buildings a Philadelphian would name, from the hand list `known` in `scripts/race/cities.mjs`
  (the Masonic Temple, the Academy of the Fine Arts, the Inquirer Building, the Free Library, the Rodin Museum, Rodeph Shalom and others).
  The game calls each one out as the car passes. A landmark with its own model is always called first.

### The great buildings

Philadelphia's landmarks have models of their own in `city.js` (the `kind` of each landmark in `cities.mjs`), built to the real buildings:

- **City Hall** (`phlcityhall`): a hollow square of tall arched windows under slate mansards with dormers, a pavilion at each corner and in
  the middle of each side with its archway, and the tower: stone to the clocks, pale metal above, the founder in bronze on top.
- **Cathedral Basilica** (`basilica`): brownstone, four giant columns under a pediment, the green copper dome on its drum, a gold cross.
- **The Franklin Institute** (`institute`): tall windows between pilasters, wide steps up to six columns and a pediment.
- **Philadelphia Museum of Art** (`artmuseum`): golden stone under blue-green tile, eight columns across the middle, a wing each side
  ending in a temple front, and the steps (the crowd stands on them, so `people` in `places.js` uses the same `treads`).
- **Swann Fountain** (`swann`) and **LOVE Park** (`lovepark`): basins of reflecting water, a geyser, bronze figures throwing arcs of water;
  the park's paving stops short of the road, and its sculpture stays a plain red block (the real one is an artist's work).

Their stone is drawn in code once per colour (`ashlar`, `bays`). A landmark's `clear` is the radius of real buildings its model replaces.
`run.eye = [x, y, z, lookX, lookY, lookZ, fov]` on the race in progress looks from anywhere (the landmark pictures use it).

### The places

Every city is dressed by hand where it is best known. Two have the file `src/race/places.js`, because the ground itself has to change there. `city.js` asks it how high the ground is, where
not to plant or build, and what to put up.

- **Philadelphia, the Museum of Art.** The museum stands 11 m up on its hill, over seventy-two steps in four flights with a landing after each of the
  first three (`treads`). At the top is the forecourt with its pool; at the foot, a boxer in bronze that people stop for. The oval in front has the
  mounted monument and two fountains. No tree is planted by chance between the road and the steps. After dark the museum is floodlit.
- **San Francisco, the Embarcadero.** The bay is a surface of water wherever the aerial photograph shows water, and everywhere past its edge. Ten
  numbered piers stand in it, each a long shed behind an arched front, with the Ferry Building, Pier 39's boardwalk, six old streetcars on two
  tracks on the city's side, sailing boats, two ferries, a marina and gulls. The road has palms on the water's side, and no street trees, so the bay can be seen.
  Telegraph Hill has its houses and trees.
- **Both hills wear the ground's own photograph**, so the real paths and lawns run up them (`drape` in `city.js`).
- Every model is our own drawing. The streetcars' colours and the statues are made up for the game.

The other five are in `src/race/europe.js` and `src/race/nights.js`, built from pieces they share (`src/race/bits.js`: bridges, quays, boats, buses,
trams, taxis, lamps, jets of water, screens, footbridges, and the town behind the first row of buildings):

- **Paris** (`europe.js`): the palace and gardens of the Trocadéro with their water cannons, the Eiffel Tower in its real curve, the Arc, the
  Concorde's obelisk and fountains, the gilded columns of the Pont Alexandre III, the Seine with its quays, barges and sightseeing boats, and
  poster columns, news kiosks and café tables down the Champs-Élysées.
- **London** (`europe.js`): the Thames and its bridges, the Houses of Parliament, Trafalgar Square with its lions, flags down the Mall, the memorial
  and the palace behind their railings, buses, cabs, telephone and letter boxes.
- **Las Vegas** (`nights.js`): marquees and footbridges on the Strip, fountains that rise and fall in turn, the great lit ball, a Roman forecourt, a
  canal with gondolas, the welcome board, and mountains behind. The mountains (`FBBits.ridge`) stand in the day's air like everything
  else: on a clear or dull day a fifth of their own colour is left at that distance (`keep`; the nearer hills keep more), and rain, fog
  or a wet night takes nearly all of it (`FBBits.ridgeAir`). They were once drawn in their own dark colour whatever the weather, which on
  an overcast day was a black shape behind pale buildings.
- **Tokyo** (`nights.js`): the red-brick station and its square, the palace moat under its stone walls, the expressway standing in the river, the
  clock at Ginza, hoardings on the roofs, vending machines, lanterns and taxis.
- **Hong Kong** (`nights.js`): the harbour with its ferries, a junk and the piers, trams, red taxis, signs hung over the pavement, footbridges, and
  beams of light from the towers.

**The ground, the water and the trees** of these five come from `scripts/race/build-ground.mjs`, which reads OpenStreetMap and adds to the city's
file: the real shores (`water`), the lawns (`lawns`), the city's own trees where they stand (`trees`: x, y in decimetres, height in metres or 0 where
the map does not say, 1 for a needle tree) and a picture of the ground. Paris's picture is an aerial photograph (IGN BD ORTHO, open licence, credited
on the home screen). Las Vegas keeps its USGS photograph. The other three are painted from the map, because no aerial photograph with a clear licence
to copy was found for them. A tree with no height gets the city's usual one (`grown` in its theme); `sea` is the colour of its water.

**Signs are in the city's own words**: the shops, the upright signs of the three night cities (`WORDS` in `fronts.js`) and the street plates at the
corners (`ways` in `city.js`), with the signal on a post where that country has it on a post.

`test/race.test.js` builds each of the five and fails if anything reaches the road, moving things included.

### The people and the street

Set in the city's `theme` in `cities.mjs`, drawn by `city.js`:

- **Crowds** (`crowd`, `wear`): about 1,100 people behind the fences, thickest round the landmarks and on the streets `crowd` names (the
  Parkway, Broad Street, JFK Boulevard), dressed in the town's team colours. Some jump as the cars pass. Visitors stand on the Art Museum steps.
- **Murals** (`murals`): Philadelphia is the city of murals, so long walls that face the course carry one. They are our own abstract
  paintings, drawn by the game, not copies of the real ones.
- **Food carts** (`carts`): carts and trucks by the landmarks with boards for cheesesteaks, soft pretzels, water ice, hoagies and roast pork.
- **Street names** (`streets`): Philadelphia lists its own, sampled from the road under each part of the course, so the name on screen
  changes where the street does.

- **Street corners** (`cross` in the city's file): every real street that crosses the course, from OpenStreetMap, with its name as the city's
  signs write it (N 17TH ST, VINE ST, RACE ST). The road gets a crosswalk each side of the junction, and each corner a signal on an arm over
  the road with the green street sign beside it. `build-real.mjs` takes a saved Overpass answer for the roads as a third argument.
- **Flags** (`flags`): the Parkway flies flags of the world, so the poles along it carry plain national flags that move in the wind.

- **The street grid** (`roads` in the city's file): every named street within 300 m of the course, with its width, from OpenStreetMap. The
  game lays each as asphalt between pavements, with a yellow line down the wide ones, over the photograph of the ground. Cars are parked
  at the kerb along each street that crosses the course, placed by that street's width (the fourth value of a `cross` entry).
- **Street lamps** stand down both sides by day as well as by night (lit only at night), except where a signal stands at a crossing.
- **Rooftops**: a flat roof sits a little below the top of its walls, which makes the parapet, and big roofs carry their plant.

### How the street is made to look real

- **Trees** (`src/race/street.js`) are photographs of real ones: two scanned trees pictured from eight sides, with their colour and with
  which way each leaf faces. A tree in the city is one upright card that turns to whoever looks and shows the two nearest pictures, blended;
  the sun lights it by its leaves' own directions, and it throws a tree's shadow. If the pictures do not arrive, the drawn trees are used.
- **Wall surfaces** are photographs too (`walls.jpg`): brick, plaster, weathered stone, cast concrete. `fronts.js` lays them in metres over
  the building's own colour, with their relief, and lays the weathered stone again very large so no repeat shows. Water streaks run down
  from cornices and sills, windows mirror the street opposite, and shops have shelves, counters and hanging lamps behind the glass. The
  plain parts of a stone landmark get the same surface (`weather`).
- **Wear** (`WEAR` in `look.js`) is worked out in the surface's own shader, so it never repeats: wheel tracks, repairs, sealed cracks and
  photographed ones, dust at the edges, chipped paint and kerbs, scuffs and rain marks on the barriers.
- **On the pavement**: benches, planters, hydrants, lantern posts (Paris, London, Philadelphia) and bus shelters, all behind the barriers.
  They are put away when too far off to be made out.
- **Shade and air** (quality 2 and 3): things darken where they come close to each other, and the air glows a little towards a low sun.
- **Windows** in a photographed front are found once, when the picture loads (the darkest part of it), and become glass that mirrors the
  sky; the picture's light and dark become a little relief, so brick and stone catch the sun. (Only where `fronts.js` did not load.)
- **Walls** darken where they meet the pavement, as less of the sky reaches them there.
- **The ground** photograph is a metre or two to the dot, so a fine grain is laid over it (stronger on grass) to stop it reading as a blur
  at the height of a car.

`window.fbrScenery` in the browser says what was placed (buildings, named, people, murals, carts, trees, flags, corners, streets, rooftops, parked, lamps).

The landmarks with their own models (City Hall, the Basilica, the Art Museum and the rest) keep their plots. A city without these files is drawn
as before. `circuits.json` marks a city that has them (`real: true`), set by `build-circuits.mjs --scenery` when the file exists.

This is the real shape of the city with photographed materials. It is not a photograph of the city: for that, Google's photorealistic 3D
tiles would be streamed along the course, which needs a Google Maps key with the Map Tiles API turned on.

## The skate run

A second way to play a city, beside the race: on a board, down a street, for points. There are two: Philadelphia's Parkway, from its foot by
LOVE Park to the Art Museum, and San Francisco's California Street, from Nob Hill down to Market Street. They are the last pages of the home
screen, and the Skate tab goes to them.

- **What the player does:** goes where they like. The skater rolls on their own and turns the way the stick points: down the street, over the
  kerb, across a square, between the parked cars, right round and back again. **The stick is the speed:** hands off is a gentle roll (about 9 mph), the
  further up the faster (to about 23 mph on the flat, more down a hill), and down slows and stops. How it feels to ride is below. Nobody steers for them,
  except in the moment after **Grind** is pressed. The city is real to them: buildings, trees, lamps, cars, hedges and trucks are gone round
  or hit; benches, planters, ledges, steps and handrails can be skated; people on the pavement are brushed past.
- **How it rides** (`move` in `roam.js`; the pose is `skate.js`, the camera and the sounds are in `game.js`):
  - **Pushing** is one stroke at a time: the speed comes while the foot is on the ground, then the board rolls and loses a little until the next. The
    leg moves in step with it (`me.stroke`).
  - **Turning** is leaning. The weight takes a moment to go over and to come back, longer at speed, and the board turns as far as the skater leans. One
    carve swung into the next, in time, adds speed, so a skater can keep going with no pushing (`pump`).
  - **Stopping** is a powerslide: the board is thrown across the way they are going (`me.slip`) and the wheels scrub. With the stick down and across it
    swings round, and let go of, the board bites and rolls off the new way.
  - **Popping:** the longer Ollie is held the higher, and let go within a fifth of a second of being right down, it is a perfect pop and goes about 28 cm
    higher. A ring round the button fills and lights at that moment. They hang a little at the top.
  - **Landing:** straight (either way round) costs nothing, and after a trick gives a little speed. Part way round is sketchy: it scrubs speed, and they
    fight for balance. Side on at speed is a fall. Landing down a hill turns some of the drop into speed.
  - **Too fast** (about 30 mph, on a hill) the board shakes; held up on the stick they tuck, and it shakes less.
  - **The camera** is on an arm with some give: it swings wide of a carve, looks into it and tips with it, drops and widens with speed, and dips on a
    landing.
- **How long:** two minutes, which a combo or a trick in the air may finish past. **Free skate** on the home screen has no clock: it ends with
  the ✕, and wins no code.
- **How far:** 75 m from the streets that are built (46 m in San Francisco), where they are turned gently back.
- **The controls** (`src/race/pads.js`): the stick under the left thumb and, under the right, a button for each kind of trick, laid out like a
  controller's four, with Manual at the shoulder. Each button says what it would do at that moment, and Grind lights up when there is an edge in
  reach.
  - **Ollie** (bottom): held longer, higher.
  - **Flip** (left): one press is the whole trick, off the ground or off a rail. Pressed again early in a flip, the bigger one.
  - **Grab** (right): one press pops and grabs; it pays for as long as it is held, and is let go in time for the ground by itself.
  - **Grind** (top): finds the nearest edge ahead, steers to it, pops at the right moment and comes down on it. Held at a slant to a wall, it
    is a wallride.
  - **Manual:** held, and balanced with the stick left and right, like a grind.
  - **Which one:** the thumb slid off the button in a direction, or the stick left, right or down as the button is pressed (the same direction means
    the same trick either way). Up on the stick is only speed, so the tricks listed as up are slid for (Q on a keyboard, the right stick on a
    controller). In the air the stick held over turns the skater.
  - **A game controller** does the same with its four face buttons; its shoulders turn in the air and its triggers are Manual. **Keys:** arrows or
    WASD, Space, J flip, L grab, I grind, M manual, Z and C to turn in the air, E to hop off, R for the radio.
  - A quick tap is never lost and a button never stays held: a press is remembered until the next frame reads it, and what is held is checked
    against the fingers really on the screen.
- **The tricks** (`FLIPS`, `GRABS`, `GRINDS` in `skate.js`):
  - **Flips, 11:** none a kickflip, left a heelflip, right a pop shove-it, down a varial flip, up a 360 flip; the corners are the harder ones
    (up-left a laser flip, up-right a 360 shove-it, down-left a varial heelflip, down-right a hardflip); twice, a double kickflip, a double
    heelflip or a 360 shove-it.
  - **Grabs, 5:** none an Indy, left a Melon, right a Stalefish, up a Nosegrab, down a Tailgrab.
  - **Grinds, 8:** none a 50-50, right a nosegrind, left a 5-0, up crooked, down a smith; come at from the side the board goes across it: a
    boardslide, a noseslide, a tailslide. The harder ones pay more by the metre, and Grind pressed again changes to another.
  - **And:** manuals and nose manuals by the metre, turns in the air from 180°, steps by how many, wallrides, and gaps (a bench, a crate, a
    hydrant, a car).
  - A grind or a manual lasts as long as the balance mark is kept in the middle with the stick.
- **The rules** (`src/race/roam.js`, no browser in it): `world` is a place to skate, made of edges, boxes, posts, walls and flights of steps;
  `city` makes one from a course, the real buildings (`real/<city>.json`), and what `city.js` and `skate.js` say they have put down (`solids`:
  whatever is added to a street has to be added there too, or it can be skated through). `step` is one moment, the same at 15 frames a second as
  at 120; `auto` is a player the tests and nobody else use. Boxed into a corner for most of a second, the skater is put back where there was room.
- **What is raised is ridden at its height.** A landmark is a model, so its paving, steps and bases are measured from the model itself when the street
  is built (`FBRoam.survey`): flat parts up to head height are ground, anything standing on them is solid. A fountain's rim can be ground all
  the way round, and its water is a splash.
- **The steps:** `skate.steps` in `cities.mjs`: metres along, metres off the middle, how many. A bank up, a paved square, the steps, a stone
  cheek with steel edges on each side and a handrail down the middle. A test keeps them clear of buildings, the road and the courts.
- **The ledges and the ramps** (`src/race/park.js`): ledges of granite, poured concrete or plywood with steel edges; round, square and
  yellow rails on bolted feet; plywood kickers with a steel lip, their frames showing at the back; crates and cones. Hydrants and benches
  are the scans the pavements use. Which one stands where follows from its place, so a run always looks the same. Each is modelled at the size
  the rules give it (a test measures them), and a grind on a ledge rides the steel of its nearer edge.
- **Scoring:** tricks done one after another are a combo. Each adds its points and one to the multiplier (to ×12); the same trick again in
  a combo is worth three quarters as much each time. The combo is banked (points × multiplier) after 1.9 s of plain rolling, and a manual
  keeps it going between one thing and the next. A bail (a flip not finished, something hit square on, the balance lost) keeps the plain points and
  loses the multiplier.
- **Winning:** a run that banks the city's target (75,000 on the Parkway, 60,000 on California Street) is a win. It earns the same first-win code as a race podium; it
  is not one of the seven cities for the 20% code. Bronze is half the target, gold twice it.
- **Where it is:** `src/race/roam.js` is the rules; `src/race/skate.js` lays the course (`plan`), holds the tricks, and is the picture (the
  skater, a figure of jointed limbs that eases from one stance to the next, the board, and the things on the road). `game.js` starts a
  run (`startSkate`) and draws its screen. The run itself is set in `scripts/race/cities.mjs` (`skate: { from, to, target, name, steps, spots }`) and
  carried in `circuits.json`. A street that is not on a race circuit has a course of its own (`RUNS` in `cities.mjs`, `runs` in
  `circuits.json`); a win there is kept under the city it is in.
- **How they hold themselves** (`pose` in `skate.js`): over **into** a turn, folded at the knees over the toes one way and sat back on the heels the other,
  with the head round first, then the shoulders, then the hips and the board. A hand is asked for from its own shoulder (how far out, in front and up), each
  moment mixes its own shape in, and the hands follow on springs, so they swing after the body and never jump.
- **Coming down from a spin** the turn is over: in the last quarter second they square up if they are nearly straight, and whatever is left is only the board slipping,
  which the wheels pull straight in under half a second. After a half turn they land riding backwards and swing round smoothly.
- **The screen** is kept clear (the end of `game.css`): one thin line at the top (score, radio, phone, close), a small map under it on the right, and on the
  left one column that says one thing at a time: the combo and the trick, or the job in hand, or a message, or where they are as it changes, which fades after
  three seconds. Nothing sits over the middle, the speed is shown only in a car, and the buttons can be seen through until they are pressed.
- **The skater:** a real figure, not a drawing: `src/race/real/skater.glb` is a person with a skeleton, skin, a black tee with our
  wordmark, olive trousers, off-white trainers and a mustard beanie, built from MakeHuman's free (CC0) body and clothes by the scripts in
  `scripts/race/skater` (its README has the steps). The game fetches it while the street is being built (`FBSkate.model`, read by
  three.js's own GLTF reader, which the hub serves beside the rest of three.js) and wears it (`skater.wear`). Nothing is animated by
  hand: each moment the game asks for where the hips, neck, feet and hands should be, and the thigh, shin and arm bones are turned to
  reach them, the spine leans and opens down the road, and the head looks where the board is going. Pushing, they turn to face down
  the road and the pushing foot points the way they are going. In a fall they are laid on the road on their side, and whatever of them
  is lowest rests on it, so no part goes under the ground. Until the model arrives, or if it
  cannot be fetched, the jointed figure of plain shapes skates instead. The model is about 870 KB and 29,000 triangles.
- **How it looks:** a skate run is an open street, not a race track: `FBLook.road(..., { open: true })` leaves out the barriers, the catch
  fence and the start line and lays plain stone kerbs. A run for the prize is skated in a golden hour: a low sun behind and to one side of the way she is
  going (`sky-gold.jpg`, a second photographed sky, fetched by `build-real.mjs --surfaces`), with the picture a little warmer and deeper
  (the theme's `grade`: saturation, contrast, tint, vignette). `skate.js` dresses the street: planters of flowers by the kerb, a hedge at the
  back of the pavement, café tables under umbrellas, and pigeons on the road that go up as the board comes. On a rail the camera drops and
  swings out to the side, and a big trick or a grind starting slows the world for a beat.
- **What the hub checks** (`checkSkate` in `src/race.js`): the ticket is a skate ticket for that city, the time is no shorter than the
  street is long and no longer than since it started, and the score is no more than a run can average. A win is kept in `race_wins` under
  `skate-<city>`, so it sits beside the race wins. The score itself stays on the device.

### Falling

What was hit, how high it is and how fast decide how she comes off (`src/race/falls.js`, no browser in it): nine ways, each a few poses and when
they are reached, which `skate.js` eases between while the board goes its own way.

| | When |
|---|---|
| Over the top | something low (a car, a bench, a hydrant) with ground beyond it: over it and down on the far side |
| Splat | a wall, or something low with a wall right behind it |
| Wrapped a pole | a lamp, a tree, a signal |
| Rail check, Slipped out, Rolled it out | the balance lost on a grind or a manual; a landing gone wrong at an ordinary speed |
| Ragdoll | a bad landing at speed |
| Ran it out | a manual or a landing lost at a slow roll |
| Splash | a fountain |

- After a moment any trick button gets her straight up; otherwise she takes her time (0.8 to 2.5 s).
- Each new one is called out ("New crash · 3 of 9") and kept on the device; the run that finds the ninth gets 10,000 points once.
- The tests ride into each thing, and check that every fall ends on her feet, that no pose jumps, and that nobody lands inside anything.

### Hopping off

Beside each run there are places where locals are playing, and she can get off the board and join in:

| | Soccer cage | Hoops court | Taproom | Store |
|---|---|---|---|---|
| Philadelphia | the Parkway between 20th and 21st | by Logan Circle | the Parkway Taproom | Future Basics, Parkway |
| San Francisco | Huntington Park, at the top of Nob Hill | California Street, among the banks | Old St Mary’s Taproom | Future Basics, California Street |

A pin and a beam of light mark each. Within about 17 m of it a **Hop off** button is offered (E on a keyboard, up on a controller's cross). Pressed in the
middle of a trick, it waits for the wheels to be down. The run waits where it was, clock included, and what the game was worth is added to
the score, once for each place in a run: **Play again** on the result is for the fun of it. Leaving early (the ✕) goes back to the board with nothing.

In both games:

- **The third button** (Shift, M or I on a keyboard) is ringed by the wind there is left. It is a sprint; with the ball and somebody close it is
  a move past them. A move costs wind, and one used over and over is read.
- **Matches won in a row** make the next side better, in four steps, and a win worth 1,000 more each step. Losing starts it again. It is kept on the device.
- **A goal, a dunk or the winning basket is shown again**, slower and from close by; a tap skips it. People from the street come over to watch.
- **The result** has both sides' numbers.

- **Where they are set:** `skate.spots` in `scripts/race/cities.mjs`: what is played, metres along the run, which side, how far from the
  middle of the street, who is there and what they say. The city keeps its trees, people, lamps and flags out of them (`FBPitch.holds`). On a
  hill they are level, on a concrete base.
- **The people** are the city's own (`story.js`), playing as themselves: the one whose place it is plays beside the player, and the others
  (with their own faces, hair, builds and heights) fill the other places, the other side first. Two against two that is everybody; in the cage
  the last place, the other side's goal, is the skater's own figure in other clothes (`cast6` in `pitch.js`, `who` in `court.js`; `game.js`
  hands each place everybody the city has). They are already loaded for the run, so it costs no more memory. Each side's kit is the outfit's
  one picture dyed. Every move is worked out as it happens, like the skating (`src/race/player.js`).
- **Adding a game:** a rules file with no browser in it (`newMatch`, `step`, `worth`), a picture with the same face as `pitch.js` and
  `court.js` (`build` → `people`, `idle`, `match`; `size`, `name`, `tell`), and a line in `KINDS` in `startSkate` in `game.js`.

**Soccer** (`soccer.js`, `pitch.js`)

- **The match:** three against three, first to three goals. After two and a half minutes the side ahead wins; level, the next goal does.
  The player keeps the skater throughout. The ball comes back off the boards, so there are no throw-ins.
- **Controls:** the same stick and two buttons. With the ball, hold **Shoot** for power and let go (the stick picks the corner), or
  **Pass** to whoever the stick points at. Without it, **Tackle** slides in, and **Call** asks a teammate for the ball. The stick follows the
  screen: on an upright phone the player attacks up the screen, on a wide one from left to right. A ring shows who a pass would go to.
- **More to do:** **Turn** takes the ball past a man; Shoot held as a pass arrives strikes it first time.
- **In goal:** whoever is minding a goal goes for a shot a moment before it reaches them: out to one side it is a dive, their whole length
  with both hands to the ball, down on their side and up again; for a high one they go up as well as across; straight at them they set
  themselves and take it. It is only how they look (`going` in `soccer.js` notes where the ball will pass and how high, `FBPitch.dive` poses
  them): what is saved is decided exactly as before, so the match is no different for it.
- **What it is worth:** 1,000 points a goal and 5,000 for winning.
- **How hard it is:** the side that is behind tries a little harder. A test plays whole matches: two automatic sides win about half each,
  a player who stands still nearly always loses, and one who runs at goal and shoots for the corners nearly always wins.

**Hoops** (`hoops.js`, `court.js`)

- **The game:** two against two at one basket, first to five. One point from inside the arc, two from behind it. After the other side's miss
  or a steal the ball is taken back behind the arc before it counts. Whoever was scored on gets the ball. Fourteen seconds to shoot.
- **Shooting:** hold **Shoot** to jump and let go at the top, when the dial beside the player's head is in its green part. A shot let go
  there with nobody close goes in; one let go early or late mostly does not, and a hand in the way makes it harder. Close to the rim it is a
  layup, with no timing to it, or a dunk with a run at it.
- **More to do:** the third button is a crossover, which can leave a defender on the floor; hold Shoot under the rim as a pass comes for an
  alley-oop; send the ball to a team-mate under the rim for theirs. Three baskets in a row and the player is on fire until a miss.
- **Without the ball:** **Block** jumps (also for a rebound), **Steal** reaches in, and either button asks a teammate for the ball. The
  camera stands behind the play, so up on the stick is always towards the basket.
- **What it is worth:** 700 a point and 4,500 for winning.
- The tests play whole games: even sides win about half each, standing still loses, and shots go in as their timing says.

### The taproom

An open-fronted brick bar on each run (`src/race/bar.js`; `kind: 'bar'` in `skate.spots`). Go in like a match, and order; the run waits.

- **A beer** is poured, slid along the counter and drunk. For 45 s the board wanders a little and balance is harder, more so after the second and third.
- **A root beer** is all sugar: 15% faster for 45 s. **Water** steadies her again.
- **ID:** the first beer of each visit is asked for some ID. The skater takes a card out and holds it up, the bartender reads it and nods, and then pours
  (`match().card`). The card is made up: a plain card that says Identification and no state or office, with a picture from the game (`real/bar-id.jpg`).
  The board on the wall says beer is 21 and over. After three beers in a run it is water. None of this is a real age check: the game does not know how
  old a player is.
- **The room:** scanned brick, oak and mahogany from Poly Haven (CC0; `bar-brick`, `bar-wood`, `bar-floor`), bottles with labels on lit shelves, a mirror,
  a brass tower with four taps, stools, candles and four pendant lamps. The room is lit for itself in its own materials (`lit` in `bar.js`), so the
  street pays nothing for those lamps.
- **The pour:** the glass is held tilted under the tap and stood up as it fills; the beer in it has a level, a head and bubbles. The bartender's hand is
  put on the handle by how far it misses by, and the other is round the glass. The camera cuts from the tap to the glass, along the counter, to her drinking.
- **Lou** (Philadelphia) and **Rosa** (San Francisco) speak every line; the words are in `scripts/race/voices/crowd-lines.json` under `bar-lou` and
  `bar-rosa`. "Anything going on?" gets a tip about the street.
- What is left of either drink is counted down under the speed.
- The glass is where the hand is: `player.js` works out where the lips are and brings the glass and the arm to them (`act: 'sip'`).

### The store

A Future Basics shop on each run (`src/race/store.js`; `kind: 'store'` in `skate.spots`). Go in like a match; the run waits.

- **The room** is made of five things and no more: limewashed walls, a floor poured in one colour (`FLOOR`), brushed steel, Douglas fir and
  black lacquer. The pictures hang from a steel rail in a long recess lined in steel, on the back wall and the left one. The counter is a
  length of steel with round ends and a fir top, in front of a fir-lined wall. On the floor are two lacquer blocks with folded things on
  them, a fir block with the Journal, two stones to sit on, and a rail of clothes in the window. Small round lights are let into the
  ceiling, and one wide one (`OCULUS`) is over the case. The look takes its cues from Madhappy's shops (a poured coloured floor, a recessed
  rail, glossy rounded blocks, fir and steel, a round skylight); the colours are Future Basics' own.
- **Coming in**, the whole room is seen from the door for a moment (`ARRIVE`), the case under its light in the middle, before the camera
  goes to the first picture.
- **The case** in the middle of the floor is for the one thing that is only sold in the game: a steel block with a red line round the top
  and glass over it, and what is in it turns slowly. `view.feature(drop)` puts something in it; until then it reads **Soon**. **The case**
  in the panel takes her to it. It holds the newest drop; what that is, and how it is bought, is "The drops" below.
- **Try it on.** A hat, a top or trousers (`FBStore.worn`) can be tried on: she goes to the tall glass, is seen as the glass sees her, and
  is made again wearing it in the thing's own colour (`FBStore.tone` reads it from the middle of the product's picture, ignoring the
  background). ‹ and › then try the next thing on. Back at the wall, or on leaving, she is in her own clothes again.
- **A line about each thing** is shown under its sizes: the first sentence of the shop's own description (`blurb`), cut to two lines.

- **What is on the wall is what the real shop sells today.** As a run opens the game reads the shop's own public list of products
  (`<shop>/products.json`, which any browser may read) and hangs up to nine of them: the picture, name, price and sizes. Nothing is kept in
  the game, so a new product or a price change shows on the next visit with no work. Sold-out things hang last and cannot be put in the bag.
  Memberships, services, gift cards and anything marked for a client are left out (`NOT` in `store.js`), and drafts are never in that list.
  If the list has not come when she walks in, it is asked for again at the door and the wall fills when it arrives.
- **The bag.** ‹ and › go along the wall, and the camera turns to each picture. Pick a size and **Add to bag**. The bag is kept on the device
  (`fbrace.bag`), so it is still there on the next visit.
- **Check out** opens the shop's real checkout in a new tab with those things in the cart (`FBStore.checkout`: the shop's own cart link,
  `/cart/<variant>:<how many>,…`). The best code the player has won in the game is put on the link, so it comes off at the checkout.
  The order is marked `From: City Circuit` so it can be told apart in the shop's orders. Paying happens in the shop, never in the game.
- **What hangs** is the shop's **Games collection** (handle `games`; the theme section's "Collection sold in the game" or `RACE_COLLECTION`
  on the hub changes it). It is read from the shop's public list, `/collections/games/products.json`. While that collection is empty or
  missing, the store hangs everything the shop sells, so the wall is never bare. In front of the collection hang the drops.
- **The drops** are what is sold in the game and not, or not yet, on the website. Anyone signed in to the shop can buy one of each.
  - *In the shop* a drop is an ordinary product that is **active** and carries a tag: `game-only` for a thing only ever sold in the game,
    `game-early` for one sold in the game before the website has it (`RACE_DROP_TAG`, `RACE_EARLY_TAG` rename them). While it is a drop
    it is **not published to the Online Store**, so it is not on the website, in search or in `products.json`. To release an early
    product to the website, publish it to the Online Store and take the tag off. Stock is the shop's own count.
    Up to six hang at once, the most recently changed first; the first is the one in the case. `RACE_DROP=off` on the hub hides them all.
  - *The hub* asks the shop for them at most once a minute (`POST /v1/public/race/drop` → `{ drops, drop, signedIn, mine }`): each one's
    kind, name, first sentence, picture, price, sizes and how many are left. The game asks as a run opens and again at the case.
    On the wall a drop's card says ONLY IN THE GAME or EARLY IN THE GAME; in the panel it says so with its price and how many are left.
  - *Buying.* **Get it** asks the hub for a checkout (`POST /v1/public/race/drop/checkout { customer, product, variant }`). The hub makes a
    Shopify draft order for one of that size, for that customer only, and hands back its payment link, which opens in a new tab. The
    unit is held for 30 minutes (`DROP_HOLD_MIN`); paying is the shop's own checkout, with shipping and tax as for any order. The order
    is tagged `city-circuit-drop`. Signed out, the button is **Sign in to get it**. A drop never goes in the bag.
  - *One each.* A player has one checkout per drop at a time (`race_drop_claims`). Asking again hands back the same link; picking another
    size, or coming back after the hold has lapsed, deletes the old draft order and makes a new one. Once the draft is paid the hub says
    "You have yours" and makes no more. A sold-out size cannot be picked, and the hub asks the shop afresh before every checkout.
  - The rules are in `src/race.js` (`dropOf`, `dropsOf`, `dropOrder`, `dropHeld`) and `test/race-drop.test.js`, where the shop is stood in
    for. No drop has been bought for real: the first real purchase should be a test one.
- **Paying in the game** (`src/race/pay.js`). Under the sizes are Shopify's own wallet buttons (Shop Pay, Apple Pay, Google Pay: whichever
  the shop takes and the device has), for the size that is picked. A tap opens the wallet over the game; the shop takes the money and
  makes the order. They come from Shopify's Checkout Kit for the web (`<shopify-accelerated-checkout-buttons>`, loaded from Shopify's CDN
  the first time the store is entered). When a wallet is picked the game asks the shop's Storefront API for a cart of one of that size,
  marked `From: City Circuit`, with the player's best code on it.
  - *What it needs.* The theme section's "Storefront API public token" (the public token of the shop's Headless channel or of a custom
    app), and every product that is to be paid for this way published to that token's sales channel. A drop is published to that channel
    and not to the Online Store. Without a token, or where the device has no wallet, there are no buttons and everything else works as
    before. The hub's own `/race` page never shows them.
  - *Drops.* The wallet buttons are offered for a drop only to a player who is signed in and has not had theirs. A wallet purchase holds
    nothing while it is paid and is not recorded as that player's one: one each is only certain through **Get it**.
  - *Apple Pay, from the theme's own button, comes first.* On the shop's page the City Circuit section also renders, out of sight, a
    product form with Shopify's own payment button (`{{ form | payment_button }}`, the buy-now button of any product page) for each
    thing in the Games collection that is in stock. The game (`FBPay.forms`) moves the form for the thing that is picked into its
    panel, sets the picked size on it, and puts it back when she moves on. It needs no token and sells anything on the Online Store;
    a drop is not on the Online Store, so it has no form and falls to the Checkout Kit buttons (`FBPay.either`).
  - *Why only Apple Pay.* Shopify's button offers one wallet of its own choosing: Shop Pay on most visits, and a tap on Shop Pay
    leaves the game for Shop Pay's page. Apple Pay is the wallet that pays over the game (its sheet slides up; the page stays). So
    the game makes each button again to offer Apple Pay: the same element with the same settings, and the shop's own Apple Pay
    settings in its `recommended` attribute, which is what Shopify itself sends to a shopper whose usual wallet is Apple Pay. The
    settings are the `apple_pay` entry of the `wallet-configs` the shop's cart buttons carry. The section leaves those buttons in a
    `<template>` (nothing runs or shows there) for the game to read; where they are not there, the game reads them once off the
    page of the thing that is picked (`/products/<handle>`, where the theme draws its cart buttons). With no settings anywhere the
    button is left as Shopify made it. The game shows the row only while Shopify has really drawn an Apple Pay button
    (`shopify-apple-pay-button`) in the form, and the stylesheet hides every other wallet there, so a phone without Apple Pay
    sees no row at all and uses the bag.
  - *Not done in Liquid.* The section first tried to put the settings in the button itself (capturing
    `content_for_additional_checkout_buttons` and the payment button and splicing one into the other). On the live page the button
    came out unchanged, so that was dropped for the above, which was tried on the live page as it stands.
  - *Touches.* The play screen lets touches through to `<button>`s only (`.fbr-hud *{pointer-events:none}`), and Shopify's buttons
    are custom elements, so the pay row is let through by name (`.fbr-hud .fbr-pay *`) and the screen's own touch handling leaves a
    touch on it alone. Without that the button shows and does nothing.
  - *Codes.* A code the player has won is put on their visit through the shop's own `/discount/<code>` (Shopify's wallets read that).
  - *The Checkout Kit buttons* are still behind it for drops, but Shopify's CDN copy of the Kit (`v4`, 4.0.1 on 2 January 2027) does
    not carry the wallet-buttons component yet, so they stay away without an error.
  - *Tried* (2 January 2027, the live page as it stands on an emulated phone, with a stand-in for the phone's Apple Pay): the game
    read the settings off the product's page, made the button again, and Shopify's script drew "Buy with Apple Pay" in the panel;
    a tap started an Apple Pay session for Future Basics in US dollars and Shopify approved the shop for it, with the game still
    on the page. On a phone without Apple Pay the row stays down.
  - Not proven: a real Apple Pay sheet and a real payment, which need an iPhone; and where Shopify sends the shopper once Apple Pay
    has taken the money (its order page is likely). The Kit buttons have only been run against a stand-in.
- **Espresso** is on the house: she goes to the counter, drinks it, and is 15% faster for 60 s (`run.rush`, as a root beer in the taproom).

On foot she can walk in as well as skate up (see On foot). The shop is a solid building from outside, like the taproom.

### The adverts

What Future Basics puts up around the cities are campaigns, not pack shots (`src/race/ads.js`). Each has a line of its own, one of six layouts,
and somebody in the picture where there is one. Two kinds of thing are advertised, turn about:

- **What the shop sells today.** The adverts read the same public list as the store (`FBStore.catalog`), so a new product is on the posters
  the next time somebody plays, and a sold-out one comes down. Nothing the store leaves out is advertised (memberships, services, anything
  marked for a client). Every piece of clothing and every shoe on a poster is one of these: a real product, in its own photographs.
  - A product's **campaign** is in `CAMPAIGNS`, by its handle: the line (`head`), the layout (`look`), the colours, and which of the
    product's own photographs to use (`pick`: a piece of the file's name, or its place in the list). Where the shop has a photograph of it
    on somebody, that is the one picked (the hat, the Saturday Button Up, the Flyer Jacket). `focus` is the point kept when it is cropped.
  - A product with **no campaign yet** still gets a poster: the photograph whose file name says it is worn (`worn`, `on-model`, `model`,
    `lifestyle`) if there is one, a line by its kind (`LINES`), and a layout and colours by its turn. To give it a proper campaign, add its
    handle to `CAMPAIGNS`.
  - Moving pictures (GIFs) are never used.
- **Things made up for the game**, none of them clothing or shoes: a deck (PARKWAY 8.25), a helmet (CIRCUIT LID), a bicycle (CROSSTOWN)
  and a scooter (KERBSIDE 125). Each is the game's own model photographed with one of the game's own people carrying, holding or riding it
  (`node scripts/race/ads/shots.mjs` writes `src/race/real/ad-<shot>-on.webp`, cut out from its background, and `ad-<shot>.webp`, the
  thing alone, for the small strips). They have a name and a line and no price, as nobody can buy one.

The six layouts (`LOOKS`): `bleed` (the photograph is the poster, the line across its foot), `block` (the line on a block of colour, the
photograph under it, the price on a sticker), `stack` (three photographs of it), `stamp` (the photograph pinned askew under the line),
`frame` (the photograph framed, the line run up the side) and `cut` (somebody cut out in front of the thing's name said three times).

Where they are:

| Where | Shape | Made in |
|---|---|---|
| Bus shelters | tall | `shelters` in `src/race/street.js` |
| Panels on the pavement, a poster on each face, about every 180 m | tall | `panels` in `street.js`, placed by `city.js` |
| The side walls of the store | wide | `src/race/store.js` |
| Two of the six boards along a race | strip | `look.js` |

A city shows eight adverts (`MOST`), one after another from its own place in the list, so two cities do not show the same eight. Each is
one picture on the graphics chip, 320 px wide, shared by every place that shows it. A poster is drawn at once with what is known and again
as the shop's list and each photograph come; its picture is kept by the page until then (`userData.kept`, see look.js). If the shop cannot
be reached, the made-up things are all that is advertised. After dark a poster is lit from behind but shown no brighter than it is, so the
glow does not take the photograph.

### The story: the crew

Future Basics is putting a crew together. Each skate city has four locals; do three things for one and they join, and give the player
something of theirs to wear (a beanie or a tee, chosen on the Crew screen and worn on the board and off it).

| | Met on the street | Runs a game |
|---|---|---|
| Philadelphia | Nia (films everything), Sal (the pretzel cart) | Tasha (hoops), Dre (soccer) |
| San Francisco | June (photographs the hill), Wes (coffee) | Theo (hoops), Mari (soccer) |

- **Meeting them:** a yellow pin with a speech bubble. Near it, **Talk to …** is offered like Hop off. The run waits while the two stand face
  to face; a tap for each line, then the job and **I'm in** or **Not now**. The people who run the games ask as she hops off.
- **The jobs** (`steps` in `story.js`): a combo of a size, different flips, tricks in a row without a bail, metres of grind, a bag taken up
  the street in time, or something done in one match. The one in hand is shown on the right with how far along it is. What is counted in one
  run starts again with the next; a bag that is late is asked for again.
- **What they say** when it is done comes in as a message at the top of the screen.
- **The Crew screen** is the button beside Skate on the home screen: everybody, how far along things are, and what there is to wear.
- **What is kept** is with the rest of the progress on the device (`fbrace.progress`, `story` and `gear`). The hub does not know about it, and
  it earns no code: a win is still a run's score.
- **The rules** (`FBStory`) have no browser in them and a test plays them through. A test also checks that each bag can be delivered by
  pushing, with time to spare, and not by coasting.
- **The people** have bodies, faces, skin and hair of their own: `src/race/real/crew-<who>.glb`, made by `scripts/race/skater/crew.py`, about
  2.4 MB each and about 0.9 MB as sent (the hub packs them with gzip); only the four of the city being skated are fetched. If one does not come, the skater's figure stands in. Their pictures on the
  Crew screen are taken in the game (`film.mjs --only crew-`).
- **Adding somebody:** a line in `CAST`, their body in `crew.py` and `crew-textures.mjs`, and their picture.

### Missions

In a free skate the crew also ring up. Tonight Future Basics has a drop, and nothing is where it should be. Each city with a skate run has four missions,
one after another; each is a few stages, by car, on the board or on a court.

| Philadelphia | | San Francisco | |
|---|---|---|---|
| Samples (Nia) | fetch three boxes by car, unbroken, and take them to the museum end in time | Twelve coffees (Wes) | down Nob Hill in time without spilling them |
| Shotgun (Tasha) | pick Tasha up, get to the court in time, win a game of hoops | Over the edge (June) | put a car 14 metres through the air, then go and see the picture |
| The grey sedan (Sal) | catch a car and bump it until it stops, get the box back | Uphill (Mari) | pick Mari up at the bottom, get to the park in time, win a match |
| Last light (Nia) | beat Dre up the Parkway, then a combo for the camera | First to the bay (Theo) | beat Theo down the hill, then a combo |
| The drop run (Sal) | boxes to doors all over the city, until the time is up | The drop run (Wes) | the same |

- **The call:** about nine seconds into a free skate whoever is next rings. **Answer** starts it; left alone, they ring again later. The phone button under
  the map (T on a keyboard) lists all four: start, leave, or play one again for a quarter of the points.
- **On the street:** a ring of light is where to stop; the map and its arrows lead there, or to the nearest car if one is needed. What is asked is on
  the left, with the time, the count, how whole the boxes are, or how far ahead the other car is.
- **It goes wrong:** out of time, broken, got away or beaten. **Try again** starts from the last place that makes sense, not from the beginning.
- **What it earns:** points on the free skate, and something to wear from the last mission in each city (on the Crew screen). It earns no code. Only a
  timed run does, and there are no missions or cars in one.
- **The drop run** (`RUNS`) is there from the start, one in each city, and is never finished: pick a box up, take it to a door somewhere else in the city, pick
  up the next. Every box adds time, a little less of it than the last, and pays for the distance, the speed and how whole it arrives; on the board there is more
  time and it pays half as much again. When the time is up the points are kept, and the best run is on the phone's list. The doors are on any street of the
  city (`roamer`, from the net in `streets.js`), never inside anything and always with a way there.
- **The other cars** drive themselves (`auto` in `drive.js`), on the same tyres as the player's: they look along a few lines up the street and take the one
  with the most room. A raced car lifts when it is well ahead and pushes when it is behind; a chased one slows with every knock.
- **The rules** (`FBMissions`) have no browser in them. A test plays all eight to the end with a careful driver and checks that there is time to spare, and
  another checks every way to fail and try again. What stands in the street for them is `errand.js`.
- **What is kept** is on the device, with the rest of the progress (`missions`, and `gear` as `m:<mission>`).
- **Memory:** a second car, its driver and somebody waiting add about 25 to 35 MB of pictures, let go of when the mission is over and they are behind you.
- **Adding one:** a row in `LIST` in `missions.js`, then its lines spoken (`lines.mjs` and `voices.py`, below). A test fails while a line has no voice.

### Finding your way: the map in the corner

A round map in the corner of a skate run turns with the skater and shows who has something to ask, the soccer cage, the hoops court, and
where a bag is to go. Pressed (or N, or the button at the left of a controller), it opens the whole neighbourhood and the run waits: drag and
pinch it, or pick from the "Where to?" list. What is picked, or a job that has a place, is the destination: a line on both maps, white
arrows on the ground, and its name with an arrow and how far. It is drawn from the same OpenStreetMap streets and buildings as the city
(`src/race/chart.js`), so it needs no key. Somebody passed by, or a game that was left, is offered again after going 38 m away.

What is said to the skater never covers the score, the clock or the map. On a phone held upright, a message or a call has the column to the left of the
map, and the name of the street gives it the room.

### Pictures a phone can hold

A JPEG takes four bytes for every dot once it is on the graphics chip, whatever it weighed on the way: 31 MB for one city's ground. So on a phone
the ground was cut to 1,536 across and the people to 512. The ground, the trees, the people and the street's furniture now come as KTX2 (Basis
ETC1S), which the chip reads as it is, at an eighth of that (a quarter where there is transparency): 3.9 MB for the same ground at its full 2,560.
A skate run holds about 20 MB less than it did, with sharper pictures. `src/race/pictures.js` loads them with three.js's own loader and lets its
workers go when nothing has been asked for in 12 seconds.

- **Made by** `scripts/race/ktx/encode.mjs` (the commands are at its top). After making a ground, a tree sheet, a `walk-`, a `crew-`, the `fans` or
  `street.glb` again, run it for that one; the test compares sizes. It also mends the people's clothes: scraps of a badge that were not marked
  as cloth to be dyed.
- **Colours only.** Relief and shine lose too much this way and stay as they were. So do the skater's own pictures, which are drawn on.
- **If it does not come**, the JPEG or WebP beside it is used; a passer-by is left as the city's small figure. The hub's `/race` page allows
  `wasm-unsafe-eval` and workers from `blob:` for it.

### The people on the street of a skate run

The nearest 12 to 38 people (by how strong the device is) are real figures going about their day: walking, waiting, on the phone, talking.
Further off, the city's small figures stand in their places. `src/race/crowd.js` has two halves:

- **What they do** (`minds`, no browser in it, tested). They walk, wait, make calls, carry a coffee, and every few stand in pairs and take turns
  to talk. They look at the board as it nears and step, or jump, out of its way about a second before it arrives. Pauses are kept between
  remarks, so a street is not a chorus. Walkers keep to the pavement and round what stands on it.
  - **Ridden into**, it matters how hard and how squarely (`NUDGE` 2.4 m/s, `FLAT` 5.2): a nudge, hands up; a stagger; or knocked onto their
    back, a moment there, a hand to the head, and up again to say what they think. They go one way and the board the other (`roam.js`), and
    above 7.6 m/s she comes off it as well. A phone or a coffee is knocked out of the hand, bounces and stays there; the coffee spills. People
    nearby turn round, hands on their heads. The same person hit twice is crosser.
  - **They like good riding.** A trick of 450 points or a combo of 1,500 is clapped, cheered or filmed on a phone, and for a while after it
    those people (and about one in five of the others at any time) hold a palm out as she comes by. Riding within reach slaps it: 250
    points, one more on the combo, and the combo kept going (`run.gift`).
  - **When she falls**, the nearest person within 6.5 m comes over with a hand out; others wince.
- **How they look** (`create`): ten people (`src/race/real/walk-<who>.glb`, made by `scripts/race/skater/crowd.py` and `crowd-atlas.mjs`
  from MakeHuman's CC0 bodies and clothes, about 3,150 triangles and one picture each). The code that moves the players in the cage
  (`player.js`) is run once for each thing they do and kept as a strip of poses, which the graphics chip plays back, so a crowd costs about
  half a millisecond a frame. Where the right hand is in each pose is kept too, for the phone or the cup in it (`HELD`). A new move is a pose in
  `update` in `player.js` (or key poses in `STRUCK`) and a line in `CLIPS`. Some of each person's clothes take a colour, so no two that pass look the same.

### What people say

Everybody speaks out loud: the crew say every line of theirs, with lips and hands that go with it, and the people on the street shout, laugh
and chat from where they are standing, with the words over their heads. With the sound off the words are shown alone. The voices are made ahead
of time by an open voice model (Qwen3-TTS 1.7B, Apache 2.0), run on the machine that makes them, from the words in `src/race/story.js` and `scripts/race/voices/crowd-lines.json`:
`src/race/voices/<speaker>.mp3`, and `voices.json` with where each line starts, how long it is, and its words. `src/race/voice.js` plays them.
**After changing a line, make the voices again** (`scripts/race/voices/lines.mjs`, then the four steps at the top of `voices.py`; a test compares the words).

- **Who they are** is in `scripts/race/voices/cast.json`: a description of each person and how they talk, a line to try it on, and how high a voice they
  should have. Each is designed from that once (nobody real is copied), and says every line after that clip, so they sound like one person throughout.
- **Checked by ear and by number:** a voice pitched wrong for the person is designed again, and `voices.py check` listens to every line and has the ones
  that do not say their words said again. `pack` makes everybody equally loud.

### Faces

`src/race/face.js` gives a face its life: the skater, the crew, the bar keepers and, more simply, everybody on the street.

- **Eyes** are drawn in the shader: white with a wet edge, an iris with rays and a dark rim, a pupil, the lid's shadow and a glint. They look at somebody
  (`eyes`, a place in the world), dart a little as eyes do, and blink every few seconds.
- **The mouth** follows the voice: how far open from how loud it is, and wide or round from its sound (`shape()` in `voice.js`).
- **Moods** (`MOOD`): warm, wary, laugh, worry and more are mixes of the same few shapes: open, blink, smile, wide, round, up and down (the brows).
  The shapes are made on each head by `scripts/race/skater/head.py` and packed in the model.
- **Skin** lets some light through, reddest where it is thin, and has the pores and oil of skin instead of the shine of plastic.
- **Hair** is cut from MakeHuman's strand pictures with its edges cleaned (`hair.mjs`), and brows, lashes and stubble are painted into the face.
- **On the street** the same is done by one shader for the whole crowd (`passer`), so a face costs a passer-by nothing extra to draw.

### What grows by the kerb

`src/race/green.js`: hedges, cast stone tubs of flowers, and café tables with chairs under umbrellas. A hedge near the board is made of some
hundreds of sprigs of leaves over a dark core; further off it is the core alone with leaves pictured on it. The leaves and flowers are drawn in
the browser. LOVE Park has granite slabs in rings, a basin of stone blocks, and water with small waves crossing it (`granites`, `pool` in
`city.js`), and so do the other fountains.

### Hills

California Street falls 84 metres in 1.4 km, in blocks as steep as 20%. The files that build a city know nothing about hills: they build it flat,
and `src/race/hills.js` then sets it on the ground, once, before the first frame.

- **The ground** is the USGS survey of real heights (3D Elevation Program, public domain), saved as a grid by
  `node scripts/race/build-hill.mjs california-street` (run it after `build-real.mjs`, which finds the crossings). The survey is ten metres to
  the cell, too coarse for a road, so the street is laid from the surveyed height at each crossing: level across it, even between.
- **What lies on the ground** (asphalt, pavement, paint, rails) is cut finer and bent to it. **What stands on it** (trees, people, cars, ledges) is
  sheared to the slope, so its foot follows the hill and its uprights stay upright. **A building** goes up level, with a stone plinth down to the
  pavement on its low side. What arrives late (a scan) is set down as it comes in.
- **The skating:** the hill adds speed (about 7 m/s on the steepest block; holding the stick down brakes), things to skate stand further apart
  where it is steep, and over a crest the street drops away under a jump, so she is in the air a little longer.
- Something that moves by itself says `userData.hill = 'own'` and adds the ground's height as it goes.

### The cable cars

The line runs down the middle of California Street: two tracks with their slot, laid in the road, and cars climbing the left-hand one to meet the
skater (`src/race/cable.js`). Where each car is belongs to the rules (`movers` in `skate.js`), so skating into one is a bail like any other.
Nothing to skate is put on their track. The car is our own drawing: it carries no company's name or number.

### Parked cars

Every car at a kerb, on either run, is one of the game's own road cars with wheels and glass (`src/race/parked.js`). `city.js` decides where they stand,
and takes out any that would be through a tree or a lamp, in a place kept clear, or in another car.

In a free skate any of them can be got into.

### On foot

In a free skate (never in a run for the prize) she can step off the board anywhere and walk or run with it under her arm.

- **Off and on:** when she has slowed to a walk or stopped, a **Walk** button is offered where Hop off is (E on a keyboard, up on a controller's
  cross). On foot the same button says **Skate**, and puts her back on the board where she stands.
- **Which way and how fast:** the stick says which way, as the camera sees it: up is away from the camera, down is back towards it. A little is
  a stroll, further a walk (1.7 m/s), all the way a jog (3.9). **Run**, held down, is a sprint (6.3). **Jump** is a hop 0.8 m high, enough for a
  bench or a ledge. On a keyboard: the arrows or WASD, Shift to run, Space to jump.
- **What is in her way:** the same walls, boxes, posts and heights the board meets (`roam.js`). A kerb or a step up to 0.46 m is taken in her
  stride; anything higher is edged round, or hopped onto; off anything more than half a metre she drops. People are eased round, never walked
  through, and brushed past at a run they have something to say. Where the streets that are built stop, so does she.
- **The camera** sits over her shoulder and comes round behind her as she goes: most quickly when she goes across it, and not at all when she
  comes straight at it, so she can be walked towards it. Standing still, it stays where it is.
- **Everything else carries on:** the map, the missions, the calls, the people and the traffic all go by where she is. Beside a car the button
  says **Get in**, and she goes to its door from where she stands; getting out, she is on foot again. At a game, a taproom or somebody with
  something to say it says **Join in**, **Go in** or **Talk to**, and afterwards she is on foot where she was.
- **Where it is:** `src/race/foot.js`. Its first half is the rules, with no browser in them (`FBFoot.start`, `FBFoot.step`), so a test walks
  up kerbs, round posts, onto a bench and to the edge of the city. The second half is her own figure (`player.js`, carrying) and the camera.

### Getting in and out of cars

In a free skate (never in a run for the prize) every car at a kerb can be taken. Beside one, **Get in** is offered like Hop off (E on a keyboard, up on
a controller's cross). She walks round to the driver's door with the board on its side under her arm, opens it, puts the board on the other seat, gets
in and shuts the door. **Get out** does it backwards; asked for on the move, the car is braked to a stop first. The car stays where it is left.
Her head stays under the roof: she bends before she goes in at the door, and sat she leans back into the seat as far as the roof asks (`under`
in `ride.js`, applied to each moment of getting in from the bend on; `ROOF` is how far under the roof's middle line her neck is kept).

| | Touch | Keyboard | Controller |
|---|---|---|---|
| Steer | the stick | A and D, or the arrows | left stick |
| Gas, brake | the buttons; slide down to ease off | W and S | the triggers |
| Reverse | the same button: it says Reverse once the car has stopped, and lights up if the car is nose-on to something | S | left trigger |
| Hand brake | its button | Space | cross |
| View: behind, the driver's seat, further back | Cam | C | view button |

- **The rules** are in `src/race/drive.js`, with no browser in them. A car has a speed, a heading and a rate of turn; its tyres have only so much grip,
  shared between turning, braking and the gas, and the hand brake takes most of it from the back. Each axle has its own height, so a car goes up and
  down kerbs and steps, off a ramp, and over the crest of a hill into the air.
- **Hits:** a wall stops it and bends it, a parked car is shoved and turned, crates, cones, rails and hydrants go flying (a hydrant leaves a spout),
  and trees and lamps hold. The damage is the race's own (`crash.js`), and never leaves a car that will not move.
- **People** look out for a car further off than for a board. They jump clear or are shouldered aside; nobody is run over.
- **A real door:** a parked car is a light one until she reaches for it, when a whole one takes its place (`ride.js`). Its door is cut out of the body
  in the paint's own shader, with the seats, the dash and the lining behind it.
- **The board in her hand** is placed from the hand (`player.js`, `tuck`): on its side at her hip, wheels outwards, her fingers round its lower edge.
- **Never wedged:** whatever a car is driven into, holding Reverse brings it away again; a test drives into things all over both cities and backs out.
  If it still goes nowhere for two seconds it is put back where it last had room.
- **How far the city goes:** in a free skate, to the end of every real street in `src/race/real` and 44 m beside it (`roam.js`, `W.bound`): about 44 km of
  street in Philadelphia and 19 km in San Francisco. Where the streets that are built stop, red and white trestles close the road (`FBRoam.ends`,
  `FBStreet.closed`). A run for the prize keeps to its own street.
- **Finding the way there:** `streets.js` joins every street into one net, cut where they meet. The map shows the whole city, and its line and the arrows on
  the ground follow the streets from wherever she is.
- **Memory:** a car and its cabin add about 15 to 25 MB of pictures to a skate run, and are let go of when the next one is taken.

### Two wheels

One car in seven along the run's own street, and one in twenty-three in the streets off it, is not a car (`FBTwos.choose` in `src/race/twos.js`): a
bicycle, a scooter, a big twin motorcycle or a sport bike, standing in the same place at the kerb. They are borrowed the way cars are, with **Get on**
in place of Get in, and everything a car takes part in (the traffic, the missions, the patrol, the map) treats them as one.

| | Top speed | What it is |
|---|---|---|
| Bicycle | 11.5 m/s (26 mph) | Ours: a city bicycle with swept bars, mudguards and a rack. **Pedal** in place of Gas, and no engine to hear |
| Scooter | 22 m/s (49 mph) | Ours: a step-through with a leg shield and a round lamp |
| Motorcycle | 50 m/s | The garage's Blacktop Twin (`bikes.js`), stood at the kerb with nobody on it |
| Sport bike | 62 m/s | The garage's Hairpin 1000, the same way. There are fewest of these |

- **She is on it, not in it.** She walks round to its left, takes the bars, swings a leg over and sits (`FBTwos.moments`, eased by `ride.js`), with
  the board slung across her back: grip against her, wheels away from her, and far enough out that none of it is in her (`across` in
  `ride.js`). While she rides, her figure is part of what leans (`seat` in `ride.js`): hands on the bars, feet on the pegs or
  boards, and on the bicycle going round with the pedals (`FBTwos.riding`).
- **How it goes** is `drive.js`, with its own numbers (`two: true` in `KINDS`): it leans into a corner and turns inside a car, is paddled backwards at a
  walk and no faster, and hardly moves a car it runs into (`mass`). It takes no damage.
- **A hard knock has her off** (`spill`, in m/s: 5.5 on the bicycle, 9 on the motorcycles): the bike goes down where it is and she is on her feet beside
  it. Getting on again stands it up.
- **The views** are the two from outside; there is no driver's seat.
- **At the kerb** each kind is made once and fused into two pieces, a painted one and the rest (`FBTwos.stand`), so a street of them costs very little.
  The one she gets on is swapped for a whole one with wheels that turn, as a car is.

### The traffic

In a free skate the city's cars are going somewhere: saloons, hatchbacks, minis, taxis, our own delivery vans and a bus. A run for the prize has none.

- **The rules** are `src/race/traffic.js`, with no browser in them. Cars keep right, follow at a sensible distance, stop at red, turn off down the side
  streets and drive on through the whole city, on the net of streets from `streets.js`. Where two streets without lights meet, one goes at a time. The
  middle of the run's own street is left to the board.
- **Where they are:** up to 24 within 230 m of the player, 8 on the lowest graphics setting. Nearly half are kept on the street she is on, fewer during
  a race or a chase. They come and go out of sight.
- **The lights** work, on both faces and down the side streets: never green both ways, with a moment of red between. Green runs along the street at the
  speed the traffic goes. People wait at the kerb while a side street has the green.
- **Her, and what she drives:** they brake for her, sound the horn if kept waiting, and go round when there is room. A car she rolls in front of too
  late knocks her down and carries her with it. One she drives into is knocked like any other car, stands with its hazard lights on, and drives on if
  it still can. None of them can be got into.
- **How it looks** is `src/race/flow.js`: one instanced body for each kind, whole near by and light further off, with its lamps, brake lights and
  indicators, its glow at night, and the lights at the crossings.
- **Every other street** is laid with the same asphalt and paving as the run's own, with its wear, and is as wet in the rain (`laid` in `look.js`, `city.js`).
- **They are** furnished from the same net (`furnish` in `streets.js`): cars at the kerb, trees and lamps, the same every time. Philadelphia
  has about 3,700 more cars, 2,000 trees and 800 lamps; San Francisco 1,600, 900 and 360. Only what is near is drawn.
- **What it costs** against the city without it: about a tenth more to draw at the start of each run, up to a third more on the side streets, and no
  more memory to speak of. The rules take a third of a millisecond a frame on a desk computer.

### Trouble, and the patrol

In the free city, running into things at the wheel is noticed. Every car hit, hydrant flattened and person shouldered aside adds to the trouble, more the
harder it was; a brush adds little, a wall nothing, and it dies down after a few quiet seconds. Enough of it sends a patrol car.

- **The rules** are `src/race/heat.js`, with no browser in them. A car is sent from 85 to 210 m off, by road, out of sight if it can be. It drives itself on
  the same tyres as anybody's, along the net of streets, round what is in the way, and straight at her once nothing is between. A good deal more trouble
  brings a second (not on the two lower graphics levels).
- **Losing them:** out of sight of all of them for 7.5 seconds. They go to where they last saw her. It is worth 600 points or more, for how long it
  lasted. On foot or on the board she is harder to see, and a park has no road through it.
- **Pulled over:** stopped with one beside her for 2.2 seconds. A tenth of the score goes on the ticket, 2,500 at most.
- **Not during a mission,** where bumping a car may be the point; ringing somebody or starting one lets it go. While it is on, nobody calls and nothing on
  the pavement can be gone into. A run for the prize has none of it, and it earns only points.
- **How it looks and sounds** is `src/race/patrol.js`: the game's own saloon in white, with a bar of lights, a dark panel and PATROL. It belongs to no real
  force, and should stay that way. The siren is made in `sound.js` (`siren`). It shows red on the map, and over the map while it is on.
- **The car** is borrowed from a parked one more than 260 m away, and put back when it is out of sight again.

### An everyday street

A street with `kerbside` in its theme is dressed as one, in place of planters and hedges: a lane of parked cars and a raised kerb, trees in the
pavement, and people walking. The parked cars (`src/race/parked.js`) are the game's own road cars without stripes, wings or names, in the colours
people buy. Each stands there twice, as a light car for down the street and as the whole car when it is one of the dozen nearest the skater; a
slow device keeps them all light. `skate.sun` turns the light: California Street looks east, so the sun stands over Nob Hill behind her.

## How the hub keeps it honest

The game runs in the browser, so the hub trusts little of what it is told (`src/race.js`, `src/race-routes.js`).

| What | How |
|---|---|
| Who is playing | The shop's page signs the customer's id and the time with the race phrase (`hmac_sha256`). The hub holds the same phrase and takes no id without the signature. Good for two days. |
| That a race was run | `POST /v1/public/race/start` returns a signed ticket with the start time. `finish` hands it back. |
| The result | Refused when the ticket is not the hub's, is for another city, is older than two hours, was already handed in, or the time is shorter than the race can be driven or longer than the time since the start. |
| The reward | Made by the hub in Shopify, never by the browser: `discountCodeBasicCreate` for that one customer, `usageLimit: 1`, 30 days. One per tier per customer, under a lock so two finishes cannot make two codes. |

A determined person can still script a plausible finish. What they get is one 10% and one 20% code on their own account, the same as
playing. Calls are limited to 240 an hour per kind from one address.

## Telling the winner

- The code is on the finish screen and in the game's home screen from then on.
- The hub emails it to the address on the customer's Shopify account, with a link that applies it (`/discount/CODE`).
- The customer gets the tags `city-circuit` and `city-circuit-10` or `city-circuit-20`, and the metafields `city_circuit.code`,
  `.percent` and `.expires`. A Shopify Flow, Shopify Email or text (SMS) automation can send on those: the hub does not send texts
  itself, and a text needs the customer's SMS consent in Shopify.
- If Shopify refuses to make the code (the app lacks `write_discounts`, say), the win is still kept, the reason is returned, and the
  code is made the next time the shopper opens the game.

## Where things are

| Part | File |
|---|---|
| The game: the race, the HUD (no build step) | `src/race/game.js`, `src/race/game.css` |
| The home screen, the garage and the settings; its films | `src/race/home.js`; `src/race/film`, made by `scripts/race/film.mjs` |
| The picture: renderer, sky, light, effects, the road | `src/race/look.js` |
| The cars: the racer, the quad, and what all cars share | `src/race/cars.js` |
| The road cars, and the motorcycles | `src/race/roadcars.js`, `src/race/stable.js`, `src/race/bikes.js` |
| The garage; the view from the driver's seat | `src/race/garage.js`; `src/race/cabin.js` |
| Helmets and the skateboard | `src/race/gear.js` |
| Crashes, and what is felt | `src/race/crash.js`; `src/race/feel.js` |
| What the skate run is skated on: ledges, rails, ramps, crates, cones | `src/race/park.js` |
| The sounds: engines, road, board | `src/race/sound.js` |
| The radio, and its recordings with their sources | `src/race/radio.js`, `src/race/radio/` |
| The Future Basics logo, for anything drawn in the game | `src/race/wordmark.js` |
| Rain at night: light, wet road, rain, spray | `src/race/storm.js` |
| The grid shots and the replay | `src/race/tv.js` |
| The fronts of the buildings | `src/race/fronts.js` |
| Trees, lamps, and what stands on the pavements | `src/race/street.js` |
| The scans behind the trees, walls and street objects, and how they are made | `src/race/real`, `scripts/race/street/` |
| The skate run: how the board rides, its buttons, and its picture | `src/race/roam.js`, `src/race/pads.js`, `src/race/skate.js` |
| Hopping off: the people, then each game's rules and its picture | `src/race/player.js`; `src/race/soccer.js`, `src/race/pitch.js`; `src/race/hoops.js`, `src/race/court.js` |
| The crew: who they are and what they ask, and the talk on the street | `src/race/story.js`, `src/race/folk.js`; `src/race/real/crew-<who>.glb` |
| The map in the corner of a skate run | `src/race/chart.js` |
| The people on the street, and their models | `src/race/crowd.js`; `src/race/real/walk-<who>.glb`, made by `scripts/race/skater/crowd.py` and `crowd-atlas.mjs` |
| What everybody says | `src/race/voice.js`; `src/race/voices/`, made by `scripts/race/voices/` |
| Hedges, flowers and café tables | `src/race/green.js` |
| The ways to fall | `src/race/falls.js` |
| Faces: eyes, blinking, moods, skin | `src/race/face.js`; the shapes are made by `scripts/race/skater/head.py` |
| The taproom | `src/race/bar.js` |
| Two wheels at the kerb: the bicycle and scooter, who gets which, and her on them | `src/race/twos.js`; how they go is in `drive.js`, getting on and off in `ride.js` |
| The Future Basics store: the shop's live products, the bag, the link to the real checkout | `src/race/store.js` |
| The adverts: campaigns for the shop's live products and for the made-up things, the six layouts | `src/race/ads.js`; the made-up things' photographs: `scripts/race/ads/shots.mjs` |
| A street on its hill, and the heights it is laid on | `src/race/hills.js`; `src/race/real/<street>-hill.json`, made by `scripts/race/build-hill.mjs` |
| The cable car line | `src/race/cable.js` |
| The museum's hill and steps; the Embarcadero's bay, piers and streetcars | `src/race/places.js` |
| Paris and London; Las Vegas, Tokyo and Hong Kong; the pieces they share | `src/race/europe.js`; `src/race/nights.js`; `src/race/bits.js` |
| The ground, water, lawns and trees of those five | `src/race/real/<city>.json` and `<city>-ground.jpg`, made by `scripts/race/build-ground.mjs` |
| Cars parked along an everyday street | `src/race/parked.js` |
| Driving one of them: the rules; getting in and out, the views, the crashes | `src/race/drive.js`; `src/race/ride.js` |
| On foot: walking and running with the board in hand | `src/race/foot.js` |
| The net of streets, and what stands along them; the traffic: the rules, and how it looks | `src/race/streets.js`; `src/race/traffic.js`, `src/race/flow.js` |
| Trouble and the patrol: the rules; how it looks | `src/race/heat.js`; `src/race/patrol.js` |
| The missions: the rules; what stands in the street for them | `src/race/missions.js`; `src/race/errand.js` |
| The film (a 43-second trailer, wide and upright) | `scripts/race/trailer/` (`README.md` says how it is made) |
| The skater's model, and how it is built | `src/race/real/skater.glb`, `scripts/race/skater/` |
| The city round the road: sky, water, parks, buildings, landmarks | `src/race/city.js` (loaded by the game) |
| Circuits, street names and scenery (generated) | `src/race/circuits.json`, built by `node scripts/race/build-circuits.mjs` from the corners, landmarks and colours in `scripts/race/cities.mjs` and OpenStreetMap streets |
| How the game's files are sent, and kept by the browser and the CDN | `src/race-routes.js`; `docs/speed.md`, part 4 |
| The hub's own page of the game, for trying a build | `src/race.html` at `/race` (not listed by search engines) |
| Rules | `src/race.js` |
| Routes | `src/race-routes.js` |
| Tables | `race_players`, `race_wins`, `race_runs`, `race_rewards`, `race_health`, `race_drop_claims` |
| The shop's section and page template | `docs/race/theme/fb-race.liquid`, `page.race.json`, and `layout-race.liquid` (the theme's `layout/race.liquid`: full screen, no shop header, and the tile a shared link shows: `city-circuit-share.jpg`, kept in the shop's Files) (copies of what goes in the theme; the race phrase is filled in there only) |
| Checks | `test/race.test.js`, journey J348 |

The shop's page loads `game.js` and `game.css`; the game then loads `home.js` and a film from `/race/film`, and when a race starts `look.js`, `wordmark.js`, `roadcars.js`, `cars.js`, `city.js`, `storm.js`, `tv.js`, `fronts.js`, `street.js` (and for the skate run `skate.js` and `park.js`), `sound.js`, `circuits.json` and three.js, all from the hub. A new build of the game needs no theme change.

## The map

A Google Maps browser key (Maps JavaScript API) turns on one thing by itself, the fly-in. The city the race and the skate run are played
in is always the one the game builds.

- **The fly-in before a skate run.** Google's photographed 3D city (`Map3DElement`, the "maps3d" library) is put up as soon as the run is
  chosen, while the street is being built. When the street is ready the camera comes down the course from high over the middle of the run
  to well above the roofs behind its start, looking the way the board will go, and the picture gives way to the game and the lights. From
  the air that city is the real place; at street level it is too soft to skate in, which is why play stays on the built street. It is
  flown once a visit for each city, a tap on Skip ends it, and without a key, at night, or if the map does not arrive in about eight
  seconds the run just starts. The flight waits for the picture to be running smoothly before it sets off, so a phone still busy with
  the street does not show it as a few jerks. Cost: one 3D map load for each visit that starts a run.
- **The race on Google's map** (older, off unless asked for): with `mapRace` on as well, the race is drawn on Google's tilted vector map
  (`WebGLOverlayView`, needs a map ID) with the cars and the road on top, in place of the built city. Hub: `RACE_ON_GOOGLE_MAP=1`; the
  shop: the section's "Race on Google's map" setting. One map load per race.

The circuits are built ahead of time and shipped as a file, so nothing here makes routing calls.

The "Streets and buildings © OpenStreetMap contributors" credit on the home screen is required by OpenStreetMap's licence. Keep it.

## Settings

| Where | Name | What |
|---|---|---|
| Hub (Railway) | `RACE_CUSTOMER_SECRET` | The race phrase. Long and random. Without it nobody counts as signed in and no codes are made. |
| Hub | `RACE_SHOP_URL` | The shop's address for links in the email. Default `https://thefuturebasics.com`. |
| Hub | `RACE_EMAIL=off` | Stops the hub's email (when a Shopify automation sends it instead). |
| Hub | `RACE_DROP_TAG`, `RACE_EARLY_TAG` | The tags that mark a product only sold in the game, and one sold in the game first. Unset, `game-only` and `game-early`. |
| Hub | `RACE_DROP=off` | Hides every drop and stops their checkouts, whatever the shop says. |
| Hub | `RACE_COLLECTION` | The collection the in-game store hangs, for the hub's own `/race` page. Unset, `games`. |
| Hub | `GOOGLE_MAPS_BROWSER_KEY`, `GOOGLE_MAPS_MAP_ID`, `RACE_ON_GOOGLE_MAP` | Only for the hub's own `/race` page. With a key the page's rules also let Google's map in. |
| Theme section "City Circuit" | Hub address, Google Maps browser key, map ID, race phrase, collection sold in the game, Storefront API public token | The shop's page. The Maps key is a browser key: restrict it to the shop's address in Google Cloud. |

The hub's Shopify app needs `write_discounts`, `read_customers` and `write_customers`.

## Changing things

- **A reward**: `TIERS` and `CODE_DAYS` in `src/race.js`.
- **A circuit**: its corners in `scripts/race/cities.mjs`, then `node scripts/race/build-circuits.mjs <city>` (needs the network). The
  build prints the streets it found and any landmark further than 260 m from the road. A corner can name the router for the leg after
  it (`'car'` keeps off squares and footpaths, `'walk'` crosses them). Corners tighter than a 17 m radius are opened up by the build.
- **A landmark, a colour, water or a park**: `scripts/race/cities.mjs`, then `node scripts/race/build-circuits.mjs --scenery` (no
  network). A new kind of model goes in `KIND` in `src/race/city.js`.
- **How it drives**: `step` in `src/race/game.js`. `test/race.test.js` drives every city with no browser: a hands-off driver must get
  round on the road and miss the podium, and a driver who closes up and pulls out must reach it.
