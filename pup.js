// The rider: Rufus, a black yorkie poo astride a rocket, built from Merlin solids and modelled on a real
// dog: black coat flecked with silver, grey beard and brows, white bib, long wavy drop ears, big
// dark eyes and a stars-and-stripes collar.
// Metres. +Z is the nose of the rocket, +Y is up and +X is the dog's left.
// Quoted numbers are live GLSL: ears, tail and tongue move with the shader clock, harder under boost;
// blink, lick, wag and mood (a dive, a howl, a bark, a glance) are set by the game (see expression() in game.js).
function rocketPup() {
  const {group, blend, cut, hide, place, sphere, box, cylinder, torus, ellipsoid, capsule} = Merlin;
  const WHITE = 0, RED = 1, STEEL = 2, CHROME = 3, FUR = 4, BEARD = 5, EYE = 6, NOSE = 7, TONGUE = 8, COLLAR = 9, GOLD = 10, LEATHER = 11,
    FLAME = 12, EAR = 13, BROW = 14, BIB = 15, GLINT = 16, TAG = 17, LID = 18, MOUTH = 19;
  // fur: shagginess of the coat; silver: how many grey hairs run through it; flag: the collar's ribbon.
  const materials = [
    {color: [.80, .80, .78], gloss: .85}, {color: [.60, .035, .03], gloss: .85}, {color: [.07, .07, .08], gloss: .55},
    {color: [.55, .56, .58], gloss: 1}, {color: [.02, .019, .02], fur: 1, silver: .3}, {color: [.17, .165, .16], fur: 1.7, silver: .9},
    {color: [.011, .006, .004], gloss: .3}, {color: [.012, .012, .012], gloss: .7}, {color: [.8, .3, .36], gloss: .45},
    {color: [.6, .03, .04], gloss: .25, flag: 1}, {color: [.85, .6, .15], gloss: .95}, {color: [.2, .09, .04], gloss: .3},
    {color: [1, .7, .35], glow: 5}, {color: [.022, .02, .021], fur: 1.5, silver: .4}, {color: [.05, .048, .047], fur: 1.3, silver: .7},
    {color: [.74, .73, .7], fur: 1.3}, {color: [1, 1, 1], glow: .35}, {color: [.015, .015, .017], gloss: .9}, {color: [.05, .045, .045], gloss: .1}, {color: [.07, .014, .018], gloss: .35}
  ];
  const alongZ = (shape, z) => place(shape, 0, 0, z, 0, 0, Math.PI / 2);
  const both = part => [part(1), part(-1)];

  // The leading edge of each fin is swept back by slicing off its outer front corner.
  const fin = place(cut(box([.02, .24, .30], RED, .004), place(box([.2, .3, .5], RED), 0, .192, .33, 0, 0, .876)), 0, .51, -.95);
  const rocket = group(
    alongZ(cylinder(.30, .95, WHITE), 0),
    place(ellipsoid([.30, .30, .95], RED), 0, 0, .95),
    place(sphere(.035, CHROME), 0, 0, 1.9),
    alongZ(cylinder(.303, .06, RED), .5),
    place(torus(.302, .018, CHROME), 0, 0, .95),
    place(torus(.302, .018, CHROME), 0, 0, -.95),
    place(ellipsoid([.30, .30, .42], WHITE), 0, 0, -.95),
    cut(alongZ(cylinder(.19, .14, STEEL), -1.38), alongZ(cylinder(.15, .2, STEEL), -1.42)),
    place(torus(.19, .03, CHROME), 0, 0, -1.52),
    place(sphere(.14, FLAME), 0, 0, -1.3),
    ...[0, 1, 2, 3].map(i => place(fin, 0, 0, 0, 0, Math.PI / 4 + i * Math.PI / 2)),
    place(ellipsoid([.2, .05, .3], LEATHER), 0, .31, -.14),
    capsule([0, .29, .5], [0, .47, .5], .024, CHROME),
    capsule([-.2, .47, .5], [.2, .47, .5], .02, CHROME),
    ...both(s => capsule([s * .1, .47, .5], [s * .2, .47, .5], .03, STEEL))
  );

  const tail = group(capsule([0, 0, 0], [0, .24, -.08], .045, FUR), place(sphere(.07, EAR), 0, .27, -.09));
  const body = blend(.06,
    place(ellipsoid([.17, .19, .27], FUR), 0, .60, -.10, 0, 0, -.35),
    place(sphere(.15, FUR), 0, .68, .10),
    place(sphere(.19, FUR), 0, .50, -.30),
    capsule([0, .74, .12], [0, .88, .2], .10, FUR),
    place(ellipsoid([.075, .12, .07], BIB), 0, .715, .235),                                   // white bib from throat to chest
    ...both(s => capsule([s * .15, .46, -.26], [s * .30, .22, -.02], .07, FUR)),
    ...both(s => place(sphere(.08, FUR), s * .33, .13, .06)),
    ...both(s => capsule([s * .11, .64, .14], [s * .14, .50, .46], .05, FUR)),
    ...both(s => place(sphere(.06, FUR), s * .14, .505, .48)),
    place(tail, 0, .60, -.46, 0, '(.45+.12*boost)*sin(wag)')
  );

  // The lower jaw hangs from a hinge at the back of the mouth. It drops open before the tongue comes
  // out and shuts after the tongue is back in, and it bobs as he pants. The tongue lies along it and
  // lolls over the front, further when boost has him excited (lick above 1).
  const jaw = group(
    place(ellipsoid([.07, .05, .07], BEARD), 0, -.045, .07),                                 // chin beard
    place(ellipsoid([.045, .01, .055], MOUTH), 0, -.003, .115),
    place(ellipsoid([.03, .009, .06], TONGUE), .005, .006, '.09+.075*smoothstep(.3,1.,lick)+.06*max(lick-1.,0.)', 0, 0,
      '.2+.55*smoothstep(.5,1.2,lick)+.1*min(lick,1.)*sin(clock*13.)+.1*boost*sin(clock*31.)')
  );

  // Drop ears: long wavy flaps hinged high on the skull, streaming back in the wind.
  const ear = blend(.04, place(ellipsoid([.04, .14, .09], EAR), 0, -.13, 0), place(sphere(.062, EAR), 0, -.25, -.01));
  const head = group(
    blend(.045,
      place(sphere(.185, FUR), 0, .98, .25),
      place(ellipsoid([.085, .075, .11], BEARD), 0, .93, .41),
      ...both(s => place(ellipsoid([.075, .05, .075], BEARD), s * .075, .9, .415, s * .5)),  // moustache flaring to each side
      ...both(s => place(ellipsoid([.052, .028, .036], BROW), s * .082, 1.068, .385, 0, s * .22)),
      place(sphere(.06, FUR), 0, 1.125, .23)
    ),
    place(ear, .17, 1.075, .2, 0, '.6+.12*sin(clock*11.)+boost*(.18+.16*sin(clock*23.))', '-.7-.22*sin(clock*13.+1.)-boost*(.3+.16*sin(clock*27.+1.))-.62*mood.x-.5*mood.y'),
    place(ear, -.17, 1.075, .2, 0, '-.6-.12*sin(clock*12.+2.)-boost*(.18+.16*sin(clock*25.+2.))', '-.7-.22*sin(clock*14.)-boost*(.3+.16*sin(clock*29.))-.62*mood.x-.5*mood.y'),
    ...both(s => place(sphere(.04, EYE), s * .086, .997, .397)),
    ...both(s => place(sphere(.0432, LID), s * .086, '.997+.042*(1.-blink)', '.4-.037*(1.-blink)')),             // eyelids: tucked under the brow, down over the eye for a blink
    place(ellipsoid([.042, .033, .03], NOSE), 0, .948, .522),
    place(ellipsoid([.05, .012, .055], MOUTH), 0, .893, .44),                                 // the roof of the mouth, hidden until the jaw drops
    place(ellipsoid([.042, .028, .045], MOUTH), 0, .874, .41),                                // the back of the mouth
    place(jaw, 0, .895, .33, 0, 0, '.46*smoothstep(0.,.5,lick)+.06*min(lick,1.)*sin(clock*9.)+.62*max(mood.z,.7*mood.y)')
  );
  const collar = group(
    place(torus(.112, .022, COLLAR), 0, .80, .155, 0, 0, -1.17),
    place(box([.02, .024, .004], TAG, .004), .014, .742, .272, 0, .2),
    place(ellipsoid([.014, .018, .005], GOLD), -.016, .738, .278, 0, -.25)
  );

  // The head turns on the neck: towards whatever he is looking at, and up to the sky for a howl.
  const neck = [0, .9, .2], poise = place(place(head, ...neck.map(v => -v)), ...neck, 'mood.w*.95', 'mood.w*-.18', '-.75*mood.y+.1*mood.x-.12*mood.z');

  // In first person the camera sits where the head is, so the head steps aside.
  return {materials, root: group(rocket, body, collar, hide(poise, 'fpv'))};
}
