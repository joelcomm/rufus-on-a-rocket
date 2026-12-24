# Rufus, the model

Rufus, a black yorkie poo, and his rocket, exported from Rufus on a Rocket for use in other projects.

![Rufus on his rocket](preview.jpg)

| File | Triangles | Size | Use it for |
| --- | --- | --- | --- |
| `rufus.glb` | about 268,000 | 7.8 MB | close-ups, renders, Blender |
| `rufus-light.glb` | about 65,000 | 2.1 MB | games and web pages |

Both are glTF 2.0 binaries with the same parts, materials and clips. Everything is inside the one file.

Live copies:

- https://joelcomm.github.io/rufus-on-a-rocket/rufus/rufus.glb
- https://joelcomm.github.io/rufus-on-a-rocket/rufus/rufus-light.glb

## Size and direction

Metres, +Y up, +Z forward (the rocket's nose), +X his left. The origin is the middle of the rocket's body. The rocket is about 3.5 m long.

## Parts

```
Rufus on a Rocket
  Rufus
    Body, Collar
    Tail            turns at its root
    Head            turns at the neck
      Ear.L, Ear.R  turn where they join the skull
      Eyelid.L, Eyelid.R
      Jaw           turns at its hinge
        Tongue
  Rocket
```

- For Rufus alone, hide or delete `Rocket`. He is posed sitting with his paws out to the handlebar.
- There is no skeleton. The parts above move as rigid pieces, and his legs do not move, so a walk needs rigging.
- Some loaders drop the dot from names: three.js gives `EarL`, not `Ear.L`.

## Clips

- `Ride` (6.28 s, loops): panting, ears in the wind, wagging, blinking
- `Boost` (6.28 s, loops): ears streaming, tongue right out, tail twice as fast
- `Howl` (3.2 s, plays once): head back, mouth open

At rest, with no clip playing, his tongue is out.

## What he looks like

Colors as the game has them, in linear light (0 to 1):

| Part | Color | Notes |
| --- | --- | --- |
| Coat | .020 .019 .020 | black, flecked with silver |
| Ears | .022 .020 .021 | shaggier than the body |
| Beard and muzzle | .170 .165 .160 | grey |
| Brows | .050 .048 .047 | dark grey |
| Bib | .740 .730 .700 | white, throat to chest |
| Eyes | .011 .006 .004 | large, dark, glossy |
| Tongue | .800 .300 .360 | |
| Collar | red, white and blue | stars on blue fields between red and white stripes |
| Rocket | .800 .800 .780 and .600 .035 .030 | white with red nose, band and fins, chrome rings |

The coat and collar take their color from a small picture inside the file. Everything else is a plain material color you can change.

## How it differs from the game

The game does not use triangles for Rufus. It draws him from formulas in [`pup.js`](../pup.js), and his fur is drawn by [`shader.js`](../shader.js). In these files the shape, pose and movement come from the same formulas, but:

- the coat is sculpted relief, without the game's soft hair edge, sheen or ripples in the wind
- the silver flecks are toned down, because the triangles are too coarse for the game's fine hairs
- the exhaust flame, sparks and smoke are not included

## Making it again

```
node tools/export-pup.js rufus/rufus.glb
node tools/export-pup.js rufus/rufus-light.glb .015
```

The last number is the size of the coat's triangles in metres. It needs Node and nothing else.
