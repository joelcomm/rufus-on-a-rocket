// Lengths are world units. Y points up, and the ocean surface is y=0.
function observatory() {
  const {group,place,box,cylinder,sphere,torus,cut}=Merlin;
  const materials=[
    {color:[.66,.46,.29]}, {color:[.20,.17,.16]}, {color:[.83,.52,.19]},
    {color:[.19,.40,.36]}, {color:[1,.54,.15],glow:2.6}, {color:[.61,.69,.64]}
  ];
  const platform=group(place(cylinder(4.5,.48,1),0,.19,0),
    place(cylinder(4.32,.12,2),0,.66,0),place(cylinder(4.27,.16,0),0,.91,0));
  // The arch is carved from a beveled block by joining a circular and square opening.
  const vault=cut(box([1.46,2.35,.35],0,.045),group(
    place(box([.82,1.6,.6],0),0,-1.57,0),place(sphere(.92,0),0,.02,0)));
  const bay=group(vault,place(box([1.54,.12,.45],2,.025),0,2.30,0),
    place(box([1.53,.12,.44],0,.04),0,2.50,0),
    place(box([.32,.09,.42],2,.02),-1.15,.03,0),
    place(box([.32,.09,.42],2,.02),1.15,.03,0),
    place(box([.16,.25,.42],5,.025),0,1.04,0));
  const arcade=[];
  for(let i=-2;i<=2;i++){
    const angle=i*.86;
    arcade.push(place(bay,4*Math.sin(angle),3.39,-4*Math.cos(angle),angle));
  }
  const instrument=group(
    place(cylinder(1.17,.24,1),0,1.30,0),place(cylinder(.8,.42,0),0,1.93,0),
    place(cylinder(.64,.10,2),0,2.43,0),place(torus(1.63,.085,2),0,4.08,0,-.38,.25),
    place(torus(1.50,.065,3),0,4.08,0,.92,-.6),
    place(torus(1.24,.05,2),0,4.08,0,.38,.8),place(sphere(.61,4),0,4.08,0));
  const stairs=[];
  for(let i=0;i<6;i++) stairs.push(place(box([1.06,.10,.30],0,.025),0,1.0-i*.17,4.02+i*.42));
  const beacon=group(place(cylinder(.87,.38,1),0,.24,0),place(cylinder(.49,1.7,0),0,2,0),
    place(cylinder(.63,.10,2),0,3.70,0),place(sphere(.28,4),0,4.05,0));
  return {root:group(platform,...arcade,instrument,...stairs,place(beacon,-6.7,0,2),place(beacon,6.7,0,2)),materials};
}
const atmospheres={
  Amber:{sun:[-.58,.47,-.75],fog:[.98,.59,.35],zenith:[.13,.34,.42],water:[.038,.18,.17]},
  Glacier:{sun:[.67,.72,.29],fog:[.75,.89,.98],zenith:[.12,.28,.58],water:[.035,.15,.23]},
  Dusk:{sun:[-.78,.14,.6],fog:[.57,.33,.45],zenith:[.042,.06,.18],water:[.047,.07,.14]}
};
