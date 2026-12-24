// Merlin 3D world shader. Keeps the Merlin scene contract (/*SCENE*/ provides scene(), pigment()
// and finish()) for the rider, and adds an endless ray-marched world around it: climate-driven
// terrain, forests, farmland, towns and cities, ocean, weather and a day/night sky.
//
// Lengths are metres, Y is up and the sea surface is y=0. Positions are relative to a floating
// origin that snaps to multiples of 4096 m; originK carries the snapped part as integers so that
// every world-anchored pattern stays exact however far the flight goes.
const MerlinWorldShader = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
out vec4 outColor;
uniform vec2 res;
uniform vec3 eye,target,sun,water,fog,zenith;
uniform float clock;
uniform vec3 camUp,sunColor,riderPos;
uniform mat3 riderRot;
uniform ivec2 originK;
uniform sampler2D macroA,macroB,macroC; // A: elevation, ruggedness, urban (negative beside a river), temperature · B: desert, farm, forest, lushness
                                        // C: metres to the nearest river, half its width, rainfall, mountains
uniform vec3 macro;              // atlas centre (xz) and 1/extent
uniform sampler2D cityMap,cityTop; // a surveyed city, where the world has one: walls, roofs and kerbs · the tallest roofs around
uniform vec4 city;               // its north-west corner (xz; z runs south), texels per metre (0: no city), and 1 where it has a land map, 2 where that map also draws the coast
uniform vec4 glade;              // a landmark's own ground (xz and radius), kept free of trees and houses; w: 1 where there is one, 2 where it also takes the place of the surveyed buildings
uniform sampler2D cityLand;      // that map: the water's edge and the tree cover
uniform float cityLook;          // the city's look (1: pale stone under zinc roofs, 2: brick and brownstone)
#define ZINC (cityLook>.5&&cityLook<1.5)
uniform vec4 glassSite;          // the Louvre's glass pyramid, likewise
uniform vec4 arcSite,notreSite;   // the Arc de Triomphe and Notre-Dame, likewise: the middle of each (xz), the height of the ground there, 1
uniform vec4 eiffelSite;         // the Eiffel Tower, where the city has it: the middle of its base (xz), the height of the ground there, 1 (the game keeps the rocket clear of it: see underTower in game.js)
uniform vec4 weather;            // night, cloud cover, haze density, ground mist
uniform vec3 bolt;               // lightning: where it strikes (xz) and a seed
uniform float flash;             // how brightly it is lit, 0 when dark
uniform float stormy;            // how readily storms brew in this climate just now, 0 never
uniform float rainbow;           // 1 while a rainbow may stand in the rain
uniform vec4 mood;               // the rider: how flat his ears lie, how far his head is thrown back to howl, his jaw in a bark, and which way he looks
uniform float blink,lick,wag;    // the rider's eyelids (1 shut), tongue (1 out, more when boosting) and the phase of his wagging tail
uniform float fpv,zoom,boost,direct; // zoom: focal length · boost: throttle 0..1 · direct: 1 when drawing straight to the screen
uniform vec2 jit;                // sub-pixel offset of this frame's samples
uniform int probe;
uniform vec4 probeP;
uniform float probeK;
uniform vec2 probeC;
float TREEFAR=2400.; // how far off single trees are drawn; main() brings it in when the scene is drawn too small to resolve them
const float FAR=16000.,NEAR=3600.,PROPFAR=420.,AMP=900.,CB=600.,CT=1180.,CM=740.,TOP=1150.,TAU=6.2831853;
mat2 spin(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float capped(vec2 q){return length(max(q,0.))+min(max(q.x,q.y),0.);}
float boxDist(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.);}
vec2 nearer(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 cutShape(vec2 a,vec2 b){return vec2(max(a.x,-b.x),a.y);}
/*SCENE*/

// ---------------------------------------------------------------- noise
float hash(ivec2 p){uint h=uint(p.x)*374761393u+uint(p.y)*668265263u;h=(h^(h>>13))*1274126177u;return float((h^(h>>16))>>8)*5.9604645e-8;}
vec4 hash4(ivec2 p){uint h=uint(p.x)*374761393u+uint(p.y)*668265263u;h=(h^(h>>13))*1274126177u;h^=h>>16;
 uvec4 v=h*uvec4(2654435761u,2246822519u,3266489917u,668265263u);v^=v>>15;v*=2246822519u;v^=v>>13;return vec4(v>>8)*5.9604645e-8;}
// Value noise and its gradient on an integer lattice shifted by o cells.
vec3 noised(vec2 x,ivec2 o){vec2 fl=floor(x),f=x-fl;ivec2 i=ivec2(fl)+o;
 vec2 u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
 float a=hash(i),b=hash(i+ivec2(1,0)),c=hash(i+ivec2(0,1)),d=hash(i+ivec2(1,1)),k=a-b-c+d;
 return vec3(a+(b-a)*u.x+(c-a)*u.y+k*u.x*u.y,du*vec2(b-a+k*u.y,c-a+k*u.x));}
// World-anchored noise with a wavelength of 4096/n metres.
float wn(vec2 l,int n){return noised(l*(float(n)/4096.),originK*n).x;}
// The wind blows toward (2,1). Its patterns ride a lattice turned the same way by an integer matrix,
// so they too stay exact across the floating origin. nu and nv are cells per 4096 lattice units
// (1832 m) along and across the wind; speed is cells per second.
const vec2 WIND=vec2(.8944272,.4472136);
float windNoise(vec2 l,int nu,int nv,float speed){
 return noised(vec2((2.*l.x+l.y)*float(nu)/4096.-clock*speed,(2.*l.y-l.x)*float(nv)/4096.),ivec2(2*originK.x+originK.y,2*originK.y-originK.x)*ivec2(nu,nv)).x;}
float gust(vec2 l){return .6*windNoise(l,16,12,.1)+.4*windNoise(l,56,40,.34);} // fronts 115 m and 33 m long rolling by at 11 m/s
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float n=dot(i,vec3(1.,57.,113.));
 vec4 a=fract(sin(vec4(n,n+1.,n+57.,n+58.))*43758.5453),b=fract(sin(vec4(n+113.,n+114.,n+170.,n+171.))*43758.5453);
 vec4 m=mix(a,b,f.z);vec2 q=mix(m.xz,m.yw,f.x);return mix(q.x,q.y,f.y);}
// The climate atlas, interpolated by hand: hardware filtering has only 8 bits of sub-texel precision,
// which would terrace steep ground into half-metre squares.
vec4 atlas(sampler2D s,vec2 l){vec2 size=vec2(textureSize(s,0)),x=clamp(((l-macro.xy)*macro.z+.5)*size-.5,vec2(0),size-1.001),fl=floor(x),f=x-fl;ivec2 i=ivec2(fl);
 return mix(mix(texelFetch(s,i,0),texelFetch(s,i+ivec2(1,0),0),f.x),mix(texelFetch(s,i+ivec2(0,1),0),texelFetch(s,i+ivec2(1,1),0),f.x),f.y);}
vec4 mA(vec2 l){return atlas(macroA,l);}
vec4 mB(vec2 l){return atlas(macroB,l);}
vec4 mC(vec2 l){return atlas(macroC,l);}
bool inRiver(vec2 l,float margin){vec4 C=mC(l);return abs(C.r)<C.g+margin&&C.g>1.;}

// ---------------------------------------------------------------- the surveyed city
// A real city comes from a survey, not the formula (tools/bake-city.js): a map of 4 m texels holding
// the distance to the nearest outside wall (negative indoors), the height above the sea of the nearest
// roof and the distance to the kerb, and a coarser map of the tallest roofs around, which lets a ray
// cross the air above the rooftops in long strides.
float clearance,lift,need=-1e9;
float slack=0.; // how near a surface counts as a hit on the ray being marched: a landmark's outer bound must stand further off than that, or the bound itself gets drawn
vec2 cityAt(vec2 l){return (l-city.xy)*city.z;} // in texels
bool cityHas(vec2 cu){return city.z>0.&&all(greaterThan(cu,vec2(2)))&&all(lessThan(cu,vec2(textureSize(cityMap,0))-2.));}
float cityWall(vec2 cu){float w=(textureLod(cityMap,cu/vec2(textureSize(cityMap,0)),0.).r*255.-128.)*.125;
 return glade.w>1.5?max(w,glade.z-length(cu/city.z+city.xy-glade.xy)):w;} // a model stands here instead of what was surveyed
float cityRoof(vec2 cu){vec2 c=floor(texelFetch(cityMap,ivec2(cu),0).gb*255.+.5);return .5*(c.x+256.*floor(c.y/64.));}
float cityKerb(vec2 cu){vec2 x=cu-.5,fl=floor(x),f=x-fl;ivec2 i=ivec2(fl);
 vec4 v=floor(vec4(texelFetch(cityMap,i,0).b,texelFetch(cityMap,i+ivec2(1,0),0).b,texelFetch(cityMap,i+ivec2(0,1),0).b,texelFetch(cityMap,i+ivec2(1,1),0).b)*255.+.5);
 v-=64.*floor(v/64.);return (mix(mix(v.x,v.y,f.x),mix(v.z,v.w,f.x),f.y)-32.)*.5;}
vec2 cityGround(vec2 cu){vec2 c=textureLod(cityLand,cu/vec2(textureSize(cityMap,0)),0.).rg;return vec2((c.r*255.-128.)*.5,c.g);} // metres to the water's edge (negative on the water) · tree cover
float shore(float h);
// Mapped water lies in a channel between quay walls, DEEP under the streets. wd: metres to the water's edge.
const float DEEP=7.;
float sand=0.; // whether the mapped shore last looked up is a beach (1) or a quay (0)
float cityChannel(vec2 l,out float wd){vec2 cu=cityAt(l);wd=99.;sand=0.;if(city.w<=0.||!cityHas(cu))return 0.;wd=cityGround(cu).x;if(city.w>1.5)sand=textureLod(cityLand,cu/vec2(textureSize(cityMap,0)),0.).b;return wd>1.2||city.w>1.5?0.:DEEP*textureLod(cityLand,cu/vec2(textureSize(cityMap,0)),0.).b*smoothstep(1.2,-1.2,wd);} // rivers and canals only: basins and ponds lie level with the ground
// Where the survey draws the coast the ground g stands clear of the tide up to the quay, and drops into the harbour there.
float quay(float g,float wd){if(city.w<1.5||wd>98.)return g;float up=max(g,2.4),q=mix(-9.,up,smoothstep(-1.4,1.4,wd));
 return sand>0.?mix(q,wd>0.?up*smoothstep(-2.,36.,wd):.02*up-9.*smoothstep(0.,-62.,wd),smoothstep(0.,.5,sand)):q;} // a beach slopes instead
// The top of a building s metres in from its wall (s is negative indoors). The survey gives the height of the eaves;
// in a city of mansards the roof climbs steeply from them for a floor and a half, then eases up to its ridge.
const float MANSARD=5.6;
float cityLid(vec2 cu,float s){float r=cityRoof(cu);return ZINC?r+min(-1.8*s,4.5+.12*min(-s-2.5,8.)):r;}
bool cityIn(vec3 p){vec2 cu=cityAt(p.xz);float s=cityWall(cu);return cityHas(cu)&&s<0.&&p.y<cityLid(cu,s);}
// Nothing grows or stands in a building or a street. room: how far the nearest wall is.
bool cityBars(vec2 l,out float room){vec2 cu=cityAt(l);room=1e9;if(!cityHas(cu))return false;room=cityWall(cu);
 if(city.w>0.){vec2 gd=cityGround(cu);if(gd.x<2.||gd.y<.2)return true;} // where the trees are mapped, they stand only there
 return room<1.8||cityKerb(cu)<.5;}
// How far a ray may go before it could meet a building; hit is 2 on contact (the distance returned is
// then how deep it is in). Buildings are upright prisms, so a ray above every roof within 128 m, or
// within 16 m, is safe until it sinks to that height or leaves that neighbourhood.
float cityStep(vec3 p,vec3 rd,float tol,out int hit){
 hit=0;vec2 cu=cityAt(p.xz),sz=vec2(textureSize(cityMap,0));float hl=max(length(rd.xz),1e-4);
 if(any(lessThan(cu,vec2(2)))||any(greaterThan(cu,sz-2.))){ // outside the map: as far as its edge
  vec2 dir=rd.xz*city.z;dir=mix(dir,vec2(1e-6),lessThan(abs(dir),vec2(1e-6)));
  vec2 ta=(2.-cu)/dir,tb=(sz-2.-cu)/dir;float tn=max(min(ta.x,tb.x),min(ta.y,tb.y)),tf=min(max(ta.x,tb.x),max(ta.y,tb.y));
  return tf<0.||tn>tf?1e9:max(tn,0.)+.1;}
 vec3 m=texelFetch(cityTop,ivec2(cu*.25),0).rgb*510.+(ZINC?MANSARD:0.);
 float o=p.y-m.b;
 if(o>0.)return min(rd.y<0.?o/-rd.y:1e9,120./hl)+.02;
 o=p.y-m.r;
 if(o>0.)return min(rd.y<0.?o/-rd.y:1e9,13./hl)+.02;
 float s=cityWall(cu);
 if(s>tol){clearance=min(clearance,s);return max(.9*s,.3)/hl;}
 o=p.y-cityLid(cu,s);
 if(o<tol){hit=2;return max(s,o);}
 clearance=min(clearance,o);
 return max(min(rd.y<0.?o/-rd.y:1e9,2./hl),.05);} // over a roof, but a taller neighbour may be a step away

// ---------------------------------------------------------------- bridges
// Where a street crosses mapped water there is a bridge: a deck with a slight hump and a parapet along
// each side, carried on stone arches that spring from the bank and from a pier every 21 m out; mid-river,
// past where the map can tell how far the bank is, one flat span joins the two halves.
// wd: metres to the water's edge (negative over the water) · g0: the level of the quays here.
float bridge(vec3 p,float wd,float g0){
 float kb=cityKerb(cityAt(p.xz)),top=g0+.9*smoothstep(0.,-16.,wd),a=-wd,under=top-1.5;
 if(a<62.4){float u=(mod(a,21.3)-10.65)/9.15;under=abs(u)<1.?top-1.-4.4*(1.-sqrt(1.-u*u)):-1e3;}
 else if(a<63.4)under=-1e3;
 return max(max(p.y-top-(kb>2.6?1.:0.),under-p.y),max(kb-3.2,wd-.5));}
float bridgeAt(vec3 p){float wd;cityChannel(p.xz,wd);return wd<4.?bridge(p,wd,shore(mA(p.xz).r)):1e3;}

// ---------------------------------------------------------------- the Arc de Triomphe
// 45 m wide, 22 deep and 50 high; the great arch, 29 m high, runs through it along the Champs-Élysées and
// a lesser one, 19 m high, crosses it. q: x along its long faces, z through the great arch.
const vec2 ARCX=vec2(.4335,-.9012);
vec3 arcAt(vec3 p){vec2 d=p.xz-arcSite.xy;return vec3(dot(d,ARCX),p.y-arcSite.z,dot(d,vec2(ARCX.y,-ARCX.x)));}
float vault(vec2 q,float r,float spring){return q.y<spring?abs(q.x)-r:length(vec2(q.x,q.y-spring))-r;} // negative inside an arched opening
float arc(vec3 q){
 vec3 a=abs(q);float far=max(max(a.x-24.5,a.z-13.),max(q.y-51.,-3.-q.y));
 if(far>2.+slack)return far;
 float out_=q.y>37.&&q.y<39.2?.9:q.y>47.6?.5:q.y<3.?.4:0.; // the cornice, the crown of the attic and the plinth stand proud
 vec2 dd=vec2(a.x-22.5,a.z-11.)-out_;
 return max(max(length(max(dd,0.))+min(max(dd.x,dd.y),0.),q.y-49.6),-min(vault(q.xy,7.31,21.88),vault(q.zy,4.22,14.46)));}

// ---------------------------------------------------------------- the Louvre's pyramids
// The glass pyramid of the Cour Napoleon, 35.4 m square and 21.6 m high, and the three small ones that stand
// north, east and south of it, turned a quarter. q: x east along the palace's axis, z across it.
const vec2 PYX=vec2(.9348,.3551);
vec3 pyrAt(vec3 p){vec2 d=p.xz-glassSite.xy;return vec3(dot(d,PYX),p.y-glassSite.z,dot(d,vec2(-PYX.y,PYX.x)));}
bool inPalace(vec2 l){vec2 d=l-glassSite.xy;float a=dot(d,PYX),b=dot(d,vec2(-PYX.y,PYX.x));return glassSite.w>0.&&a>-520.&&a<330.&&b>-172.&&b<185.;} // the Louvre's own walls
float pyr(vec3 q){
 vec3 a=abs(q);float far=max(max(a.x,a.z)-53.,max(q.y-22.,-1.-q.y));
 if(far>2.+slack)return far;
 float d=(max(a.x,a.z)*21.64+q.y*17.71-383.24)/27.96;
 vec2 s=a.x>a.z?vec2(q.x>0.?a.x-45.9:99.,a.z):vec2(a.z-46.2,a.x);
 d=min(d,((abs(s.x)+abs(s.y))*3.465+q.y*4.-19.6)/6.325);
 return max(d,-q.y);}

// ---------------------------------------------------------------- Notre-Dame
// 135 m from the west front to the apse: two towers of 69 m, the nave and choir under a lead roof whose ridge
// stands 44 m up, aisles and chapels below, the transept, the spire of 96 m over the crossing, and the
// flying buttresses down each side and round the apse. q: x east along the nave, z across it.
const vec2 NDX=vec2(.905,.426);
vec3 notreAt(vec3 p){vec2 d=p.xz-notreSite.xy;return vec3(dot(d,NDX),p.y-notreSite.z,dot(d,vec2(-NDX.y,NDX.x)));}
float box2(vec2 q,vec2 h){vec2 d=abs(q)-h;return length(max(d,0.))+min(max(d.x,d.y),0.);}
// r: metres out from the axis (round the apse, from its centre) · bay: 0 at a buttress to 1 between two · lat: metres from the nearest buttress's plane
void notreBay(vec3 q,out float r,out float bay,out float lat){
 if(q.x>45.){r=length(vec2(q.x-45.,q.z));float f=mod(atan(q.z,q.x-45.)+.2244,.4488)-.2244;lat=r*abs(f);bay=abs(f)/.2244;}
 else{r=abs(q.z);lat=abs(mod(q.x-6.,6.5)-3.25);bay=lat/3.25;}}
float notre(vec3 q){
 float az=abs(q.z),far=max(max(abs(q.x-2.)-75.,az-30.),max(q.y-98.,-3.-q.y));
 if(far>2.+slack)return far;
 float r,bay,lat;notreBay(q,r,bay,lat);
 float west=-47.3-q.x,tx=abs(q.x-6.);
 float d=max(max(r-24.5,west),(q.y-13.-(24.5-r)*.457)*.9);                               // aisles and chapels under a lean-to roof
 d=min(d,max(max(r-7.,west),(q.y-35.-(7.-r)*1.36)*.59));                                 // the nave and choir, and their roof
 d=min(d,max(max(tx-8.9,az-25.7),(q.y-35.-(8.9-tx)*1.07)*.68));                          // the transept
 d=min(d,max(box2(vec2(q.x+56.05,q.z),vec2(8.75,22.3)),q.y-45.));                        // the west front
 d=min(d,max(box2(vec2(q.x+56.05,az-15.5),vec2(7.,6.8)),q.y-69.));                       // its towers
 float r2=length(q.xz-vec2(6.,0.));
 d=min(d,min(max(r2-2.6,abs(q.y-46.)-6.),max(max(r2-2.4*(96.-q.y)/44.,52.-q.y),q.y-96.))); // the spire
 if(r>6.&&q.y>10.&&q.y<33.){ // flying buttresses: a pier with its pinnacle on the outer wall, and the flyer leaning in to the high wall
  float pier=min(max(abs(r-23.6)-1.,q.y-27.),max(abs(r-23.6)-(31.-q.y)*.25,27.-q.y));
  float fly=max(max(abs(q.y-25.5-(23.6-r)*.36)-.7,r-23.6),7.-r);
  float bt=max(lat-.55,min(pier,fly));
  if(q.x<45.)bt=max(bt,max(11.5-tx,-44.-q.x));
  d=min(d,bt);}
 return .8*d;}

// ---------------------------------------------------------------- the Eiffel Tower
// Built to its real measure, in metres: four lattice legs 125 m apart at the ground that sweep in to
// one shaft, the arches and the girder that tie them under the first floor, platforms at 57, 116 and
// 276 m, the campanile and the mast, 330 m in all. q is measured from the middle of its base with its
// faces square to the axes (the tower stands cornerwise to the map).
vec3 eiffelAt(vec3 p){vec2 d=p.xz-eiffelSite.xy;return vec3((d.x+d.y)*.70710678,p.y-eiffelSite.z,(d.x-d.y)*.70710678);}
float eiffelW(float y){return 59.*exp(-y/80.)+3.5;} // half its width at a height
float eiffel(vec3 q){
 vec2 a=abs(q.xz);float y=q.y,m=max(a.x,a.y),s=min(a.x,a.y),far=max(max(m-67.,y-332.),-8.-y);
 if(far>2.+slack)return far;
 float w=eiffelW(clamp(y,0.,300.)),env=m-w-4.5;
 if(env>3.+1.4*slack)return .75*env;
 float d=1e9;
 if(y<277.){ // the legs: four chords each, cross-braced in panels that shrink with the leg; above 200 m they are one shaft
  float lw=min(7.+18.*exp(-y/70.),w),h=.5*lw,th=.2+.012*lw;vec2 r=a-(w-h),dd=abs(r)-h;
  float box=length(max(dd,0.))+min(max(dd.x,dd.y),0.),f=fract(15.*log((7.*exp(y/70.)+18.)/25.)),u=(dd.x>dd.y?r.y:r.x)/h;
  float web=min(abs(abs(u)-abs(2.*f-1.))*h*.55,min(f,1.-f)*lw/1.5);
  d=max(min(max(abs(box),web)-th,length(dd)-1.6*th-.1),y-276.);}
 if(y>15.&&y<58.){ // in the plane of each face: the arch, the struts that hang it and the girder under the first floor
  float rad=length(vec2(s,y-20.)),ring=abs(abs(rad-28.)-1.5)-.4,gy=y-52.5;
  float spoke=max(abs(rad-28.)-1.5,abs(fract(atan(s,y-20.)*8.+.5)-.5)*rad/8.-.25);
  float hang=max(max(29.5-rad,y-49.),abs(fract(s/6.+.5)-.5)*6.-.22);
  float gird=max(abs(gy)-3.65,min(abs(abs(gy)-3.3)-.35,min(abs(fract((s+y)/5.)-.5),abs(fract((s-y)/5.)-.5))*3.5-.22));
  d=min(d,max(abs(m-w+1.2)-.6,min(max(min(min(ring,spoke),hang),20.-y),gird)));}
 d=min(d,min(max(max(m-35.3,abs(y-58.8)-2.8),14.-m),max(m-20.5,abs(y-117.)-2.6)));             // the first floor, open in the middle, and the second
 d=min(d,min(max(m-w-1.6,abs(y-196.)-.8),min(max(m-9.3,abs(y-277.)-3.),max(m-7.2,abs(y-282.5)-2.5)))); // the halfway landing, the top cabin and its deck
 if(y>283.){float mast=max(length(q.xz)-mix(.55,.22,clamp((y-302.)/28.,0.,1.)),abs(y-316.)-14.);
  d=min(d,min(min(max(m-mix(4.6,1.6,clamp((y-285.)/15.,0.,1.)),abs(y-292.5)-7.5),length(vec3(q.x,y-300.,q.z))-2.4),mast));}
 return .8*d;}

// ---------------------------------------------------------------- terrain
// Eroded fractal relief. Each octave turns 26.6 degrees and shrinks by sqrt(5) through an integer
// matrix, so the lattice origin can be carried exactly. fo is a fractional octave count.
struct Relief{vec2 x,d;ivec2 o;float a,b;};
void relief(inout Relief r,int k0,float fo){
 for(int k=k0;k<11;k++){float w=min(fo-float(k),1.);if(w<=0.)break;
  vec3 n=noised(r.x,r.o);r.d+=w*n.yz;r.a+=w*r.b*n.x/(1.+dot(r.d,r.d));r.b*=.42;
  r.x=vec2(2.*r.x.x+r.x.y,2.*r.x.y-r.x.x)+vec2(.37,.71);r.o=ivec2(2*r.o.x+r.o.y,2*r.o.y-r.o.x);}}
float ridge(vec2 l,float fo){Relief r=Relief(l/2048.,vec2(0),originK*2,0.,1.);relief(r,0,fo);return r.a;}
float shore(float h){return h>0.?h*h/(h+5.):-h*h/(5.-h);} // shores ease in and out of the sea
float octs(float t){return clamp(16.2-1.243*log(max(t,1.)),3.,9.);}
float octsN(float t){return clamp(17.9-1.243*log(max(t,1.)),4.,11.);}
// Dunes lie down where a landmark stands.
float level(vec2 l){return glade.w>0.?smoothstep(glade.z*.9,glade.z*1.5+20.,length(l-glade.xy)):1.;}
float terrain(vec2 l,vec4 A,float des,float fo){
 float h=A.r+A.g*AMP*(ridge(l,fo)-.42);
 des*=(1.-smoothstep(.02,.12,A.b))*level(l); // settlements level their sand
 if(des>.01){
  float a=noised(l*vec2(1./128.,1./512.),originK*ivec2(32,8)).x,b=noised(l*vec2(1./32.,1./128.),originK*ivec2(128,32)).x;
  a=1.-abs(2.*a-1.);b=1.-abs(2.*b-1.);h+=des*(15.*a*a+2.2*b);}
 float wd;float cv=cityChannel(l,wd);return quay(shore(h)-cv,wd);}
// ---------------------------------------------------------------- buildings
// The plan of a formula town. Its streets bend: the plan is drawn on gently rippled ground (plan() goes from the land to
// the plan, unplan() back), so nothing runs dead straight for long. Districts of 512 m, avenues between them, lie one way
// or the other, and are cut into blocks two lots deep, whose cross streets may be staggered. A few blocks are left as squares.
vec2 ripple(vec2 l){return vec2(22.*sin(TAU*l.y/1024.+1.)+7.*sin(TAU*l.y*7./4096.),20.*sin(TAU*l.x*3./4096.)+6.*sin(TAU*l.x*8./4096.+2.));}
vec2 plan(vec2 l){return l+ripple(l);}
vec2 unplan(vec2 w){return w-ripple(w-ripple(w));}
struct Block{vec2 w,lo,hi,org;bool flip;vec4 r;ivec2 id;float u;}; // w: here · lo, hi: the block's edges, down the middle of its streets · org: the district's corner (all but org turned the district's way)
struct Lot{vec2 q,hw,cell,size,at,mid,corner;float base,top,roof,tier,up,u;bool flip;vec4 r,ax;}; // ax: the way q.x grows on the land (xy), and q.y (zw) · mid: the middle of the building in its lot · corner: the lot's, in the block
vec2 turned(vec2 v,bool flip){return flip?v.yx:v;}
Block lastBlock;Lot lastLot;bool haveBlock=false,haveLot=false,wasLot=false; // a ray takes many steps through the same block and the same lot: both are worked out once
void blockAt(vec2 l,out Block b){
 vec2 w=plan(l),d=floor(w/512.);
 if(haveBlock&&lastBlock.org==d*512.){vec2 q=turned(w-lastBlock.org,lastBlock.flip);if(all(greaterThanEqual(q,lastBlock.lo))&&all(lessThan(q,lastBlock.hi))){b=lastBlock;b.w=q;return;}}
 b.org=d*512.;ivec2 id=ivec2(d)+originK*8;vec4 r=hash4(id+ivec2(77,31));
 b.flip=r.x<.5;b.w=turned(w-b.org,b.flip);
 float L=r.y<.6?128.:r.y<.8?64.:256.,row=floor(b.w.x/64.),off=r.z<.6?mod(row,2.)*.5*L:0.,j=floor((b.w.y+off)/L);
 b.lo=vec2(row*64.,max(j*L-off,0.));b.hi=vec2(b.lo.x+64.,min((j+1.)*L-off,512.));
 b.id=id*ivec2(8,16)+ivec2(row,j);b.r=hash4(b.id+ivec2(501,77));b.u=mA(unplan(b.org+turned(.5*(b.lo+b.hi),b.flip))).b;lastBlock=b;haveBlock=true;}
// Half the width of the roadway on each side of the block: the avenues are wide.
vec2 roadLo(Block b){return mix(vec2(3.4),vec2(6.4),lessThan(b.lo,vec2(1)));}
vec2 roadHi(Block b){return mix(vec2(3.4),vec2(6.4),greaterThan(b.hi,vec2(511)));}
bool square(Block b,float u){return b.r.x<.055&&u>.1;}
float maxBH(float u){float c=smoothstep(.75,1.,u);return 9.+31.*smoothstep(.5,.75,u)+170.*c*c;}
// One building to a lot: houses with gabled roofs in gardens, terraces round a yard, towers standing on a broad foot.
// Everything is measured in the plan, turned the district's way (struct Lot, above); at is the middle of the building on the land.
vec4 planAxes(vec2 l,bool flip){vec2 a=vec2(1.,TAU*(22./1024.*cos(TAU*l.y/1024.+1.)+49./4096.*cos(TAU*l.y*7./4096.))),b=vec2(TAU*(60./4096.*cos(TAU*l.x*3./4096.)+48./4096.*cos(TAU*l.x*8./4096.+2.)),1.);return flip?vec4(b,a):vec4(a,b);}
bool newLot(Block k,vec2 l,out Lot b){
 b.u=k.u;if(b.u>.06)b.u=max(b.u,.12);b.flip=k.flip;b.hw=vec2(1);b.base=b.top=b.roof=b.tier=0.;b.up=.62;b.q=vec2(0);b.at=l;
 float mh=maxBH(b.u);bool small=mh<14.,farm=b.u<.06;
 b.size=small&&!farm?vec2(32,16):vec2(32);
 vec2 n=floor((k.w-k.lo)/b.size),c0=k.lo+n*b.size;b.cell=k.w-c0;b.corner=c0;b.mid=b.cell;b.ax=planAxes(l,k.flip);
 b.r=hash4(ivec2((k.org+c0)/16.)+originK*256+(k.flip?ivec2(91,1733):ivec2(0)));
 float dens=farm?.035*smoothstep(.3,.7,mB(l).g):small?mix(.8,.97,smoothstep(.12,.35,b.u)):.98;
 if(b.r.x>=dens||b.u<-.02||square(k,b.u))return false;
 vec2 lo=mix(vec2(1.2),roadLo(k)+2.6,lessThan(c0,k.lo+1.)),hi=b.size-mix(vec2(1.2),roadHi(k)+2.6,greaterThan(c0+b.size,k.hi-1.)); // clear of the pavements
 float front=c0.x<k.lo.x+1.?1.:-1.; // which way the garden path runs
 vec2 room=hi-lo,ctr=.5*(lo+hi);
 if(small){b.hw=min(vec2(4.2+1.7*b.r.z,4.+2.4*b.r.w),.5*room);b.top=3.+2.8*b.r.y+(b.u>.4?2.6*step(.5,b.r.z):0.);b.roof=.62*(b.r.w<.6?b.hw.x:b.hw.y);
  ctr.x+=-front*(.5*room.x-b.hw.x-3.-3.*fract(b.r.z*7.13));}
 else if(mh<44.){b.hw=.5*vec2(min(room.x,13.+8.*b.r.z),room.y-(b.r.w<.25?5.:0.));b.top=mh*(.34+.6*b.r.y*b.r.y);b.tier=2.7;b.up=.3+.1*b.r.w;ctr.x+=-front*(.5*room.x-b.hw.x);}
 else{b.hw=.5*room*(.86+.14*b.r.zw);float H=mh*(.2+.8*b.r.y*b.r.y*b.r.y);
  if(H>34.){b.top=8.+9.*b.r.z;b.tier=H-b.top;b.up=.58+.22*b.r.w;}else{b.top=H;b.tier=3.;b.up=.34;}}
 b.mid=ctr;b.q=b.cell-ctr;b.at=unplan(k.org+turned(c0+ctr,k.flip));b.ax=planAxes(b.at,k.flip);
 if(glade.w>0.&&length(b.at-glade.xy)<glade.z+14.)return false;
 vec4 A=mA(b.at);if(A.r<1.2||A.b<-.02)return false;
 b.base=terrain(b.at,A,0.,5.)-.4; // (a town's ground is smooth)
 return b.base>.6;}
bool lot(vec2 l,float here,out Lot b){ // here: how built up it is at l
 if(haveLot){vec2 v=l-lastLot.at,q=vec2(dot(lastLot.ax.xy,v),dot(lastLot.ax.zw,v)),c=q+lastLot.mid; // within one lot the plan is as good as straight
  if(all(greaterThanEqual(c,vec2(0)))&&all(lessThan(c,lastLot.size))){b=lastLot;b.cell=c;b.q=q;return wasLot;}}
 if(here<=0.){ // open country: a scatter of farmhouses, square to the compass
  vec2 fl=floor(l/32.),cc=(fl+.5)*32.;b.r=hash4(ivec2(fl)+originK*128);b.cell=l-fl*32.;b.corner=vec2(-1);b.size=vec2(32);b.flip=false;b.ax=vec4(1,0,0,1);b.u=0.;b.up=.62;
  b.hw=vec2(4.2+1.7*b.r.z,4.+2.4*b.r.w);b.top=3.+2.8*b.r.y;b.roof=.62*(b.r.w<.6?b.hw.x:b.hw.y);b.tier=b.base=0.;b.mid=16.+(fract(b.r.zw*7.13)-.5)*18.;b.at=fl*32.+b.mid;b.q=l-b.at;
  wasLot=false;
  if(b.r.x<.035&&b.r.x<.035*smoothstep(.3,.7,mB(cc).g)&&!(glade.w>0.&&length(b.at-glade.xy)<glade.z+14.)){vec4 A=mA(b.at);if(A.r>2.&&A.b>-.02&&A.b<.06){b.base=terrain(b.at,A,0.,7.)-.4;wasLot=b.base>.6;}}
 }else{Block k;blockAt(l,k);wasLot=newLot(k,l,b);}
 lastLot=b;haveLot=true;return wasLot;}
// How far up the slope of its roof a point is: 1 at the ridge, 0 at the eaves.
float pitch(Lot b){return max(0.,1.-(b.r.w<.6?abs(b.q.x)/b.hw.x:abs(b.q.y)/b.hw.y));}
float lotDist(vec3 p,Lot b){
 vec2 dq=abs(b.q)-b.hw;float d2=length(max(dq,0.))+min(max(dq.x,dq.y),0.);
 float y=p.y-b.base-b.top-b.roof*pitch(b);
 float d=length(max(vec2(d2,y),0.))+min(max(d2,y),0.);
 if(b.roof>0.)d*=.85;
 if(b.tier>0.){dq=abs(b.q)-b.hw*b.up;d2=length(max(dq,0.))+min(max(dq.x,dq.y),0.);y=p.y-b.base-b.top-b.tier;
  d=min(d,length(max(vec2(d2,y),0.))+min(max(d2,y),0.));}
 return .84*d;} // the plan stretches the land by a fifth at most

// The tree that owns the cell under l, if any. Slim conifers stand 6.4 m apart where it is cold or
// high, broad round crowns 12.8 m apart elsewhere; a slow warp keeps them out of straight rows.
// Palms fringe warm shores and islands whatever the forest cover.
struct Tree{vec2 q,f,sway;float cell,rad,h,con,palm,size,tint;}; // q: offset from the trunk, f: place in the cell, sway: how far the top is blown
float palms(float T,float g){return .5*smoothstep(.64,.72,T)*smoothstep(1.3,2.6,g)*smoothstep(18.,10.,g);}
bool treeAt(vec2 l,vec4 A,vec4 B,float g,float t,out Tree tr){
 tr=Tree(vec2(0),vec2(0),vec2(0),8.,1.,0.,0.,0.,0.,0.);
 float dens=max(B.b,palms(A.a,g));
 if(dens<.02||g<1.3||t>TREEFAR)return false;
 vec2 w=l+7.*vec2(wn(l,90),wn(l+500.,90)),cb=(floor(w/12.8)+.5)*12.8;vec4 Ac=mA(cb);
 bool con=Ac.a+.2*(wn(cb,64)-.5)-.0004*Ac.r<.4,palm=!con&&Ac.a>.66&&Ac.r<24.;
 int n=con?640:320;tr.cell=4096./float(n);tr.con=float(con);tr.palm=float(palm);
 vec2 x=w/tr.cell,fl=floor(x);vec4 r=hash4(ivec2(fl)+originK*n);if(glade.w>0.&&length(w-glade.xy)<glade.z)return false;
 tr.f=(x-fl)*tr.cell;
 if(r.x>dens||g>560.+90.*r.y)return false;
 float rad=con?.3+.15*r.y:palm?.27+.05*r.y:.34+.14*r.y;
 tr.q=tr.f-mix(vec2(rad),vec2(1.-rad),r.zw)*tr.cell;tr.rad=rad*tr.cell;
 if(A.b<-.02&&inRiver(l-tr.q,3.))return false;
 tr.h=(con?12.+10.*r.y:palm?8.+4.5*r.y:8.5+6.5*r.y)*smoothstep(TREEFAR,TREEFAR*.7,t);
 if(city.z>0.){float room;if(cityBars(l-tr.q,room))return false;float k=clamp(room/12.,.3,1.);tr.rad*=k;tr.h*=.4+.6*k;} // street trees are small
 if(A.b>.05){Block k;blockAt(l-tr.q,k);vec2 a=k.w-k.lo-roadLo(k),b=k.hi-k.w-roadHi(k); // in a town they stand in the squares, and in the gardens and yards behind the houses
  if(min(min(a.x,a.y),min(b.x,b.y))<1.5||!square(k,A.b)&&abs(k.w.x-k.lo.x-32.)>mix(7.,3.,smoothstep(.45,.55,A.b)))return false;
  tr.rad*=.8;tr.h*=.8;}
 tr.size=r.y;tr.tint=r.w;
 // each tree leans downwind and rocks as the gusts roll through, at its own pace
 float ph=(2.*cb.x+cb.y)*.0490874-clock*1.3+TAU*r.w;
 tr.sway=(tr.h*.1)*(WIND*(.2+.4*sin(ph)+.18*sin(2.3*ph+9.*r.z))+vec2(-WIND.y,WIND.x)*.14*sin(1.7*ph+5.*r.x));
 if(palm)tr.sway+=2.*vec2(cos(40.*r.w),sin(40.*r.w));
 return true;}
// Distance to a tree: tiered boughs, or a heap of leafy lobes on a trunk. v is metres from the foot of the trunk.
// The masses of foliage of a broad crown, in units of its own size: a skirt of five of unequal height, a head and a heart.
float lobes(vec3 v,Tree tr){
 vec3 q=vec3(v.x/tr.rad,(v.y-.62*tr.h)/(.4*tr.h),v.z/tr.rad);
 float k=TAU/5.,a=atan(q.z,q.x)+6.*tr.tint,i=floor(a/k+.5);a-=i*k;i=mod(i,5.);
 float w=fract(sin(i*17.3+91.*tr.tint)*437.5),rho=length(q.xz);
 float d=length(vec3(rho*cos(a)-.5,q.y+.42-.55*w,rho*sin(a)))-.42-.07*w;
 d=min(d,length(q-vec3(.22*cos(50.*tr.tint),.42,.22*sin(50.*tr.tint)))-.5);
 return min(d,length(q)-.6);}
float crown(vec3 v,Tree tr){
 float bend=v.y/max(tr.h,1.);v.xz-=tr.sway*bend*bend;
 float rho=length(v.xz),d;
 if(tr.palm>.5){ // seven drooping fronds around a heart, on a slim leaning trunk
  float k=TAU/7.,a=atan(v.z,v.x)+6.*tr.tint,i=floor(a/k+.5);a-=i*k;
  float R=tr.rad,x=rho*cos(a),u=clamp(x/R,0.,1.);
  float yf=tr.h+R*(.55*u-.95*u*u)+.09*R*u*sin(clock*2.6+2.4*i+20.*tr.tint);
  d=.6*max(max(abs(v.y-yf)-.06,abs(rho*sin(a))-.3*R*sqrt(u)*(1.08-u)),x-R);
  d=min(d,length(vec3(v.x,v.y-tr.h,v.z))-.42);
  vec2 c=vec2(rho-.2-.1*(1.-bend),v.y-tr.h);
  return min(d,length(max(c,0.))+min(max(c.x,c.y),0.));}
 if(tr.con>.5){
  float y=v.y-.12*tr.h,h=.9*tr.h,s=clamp(y/h,0.,1.);
  d=y>h?length(vec2(rho,y-h)):max((rho-tr.rad*(1.-s))*.9,-y);
  if(d<1.5){ // boughs in whorls, each drooping to a ragged fringe
   float a=atan(v.z,v.x)+6.*tr.tint,f=fract(s*9.+.3*sin(3.*a+9.*floor(s*9.))+.22*sin(7.*a));
   d=y>h?d:max((rho-tr.rad*(1.-s)*(1.-.42*f*f)*(.9+.1*cos(11.*a+5.*floor(s*9.))))*.72,-y);
   d+=.14-.34*n3(v*1.5+40.*tr.tint)-.12*n3(v*4.3);}
 }else{
  vec2 r=vec2(tr.rad,.4*tr.h),e=vec2(rho,v.y-.62*tr.h)/r;float k=length(e);
  d=k*(k-1.)/max(length(e/r),1e-4);
  if(d<1.5){d=lobes(v,tr)*min(r.x,r.y);
   if(d<2.)d+=.34-.42*n3(v*.9+40.*tr.tint)-.34*n3(v*2.1+tr.sway.xyx)-.15*n3(v*5.1+vec3(0.,clock*1.2,0.));}} // the leaves never quite sit still
 vec2 c=vec2(rho-.1-.016*tr.h,v.y-.6*tr.h);
 return min(d,length(max(c,0.))+min(max(c.x,c.y),0.));}
float gnd(vec2 l,float t,float fo){vec4 A=mA(l),B=mB(l);return terrain(l,A,B.r*smoothstep(NEAR,NEAR*.6,t),fo);}

// ---------------------------------------------------------------- scatter
// Small things on open ground, at most one to an 8 m cell: boulders, bushes, cacti and grazing sheep.
struct Prop{vec3 q;float kind,s,tint;}; // q: offset from its foot, turned to face its own way
float herd(vec4 A,vec4 B){return smoothstep(.08,.16,B.g)*(1.-smoothstep(.3,.42,B.g))*step(.26,A.a)*(1.-smoothstep(.1,.22,A.g))*(1.-B.r);} // pasture rings the farmland
float scatter(vec4 A,vec4 B,float g){
 if(A.b>.05||g<1.6)return 0.;
 return (1.-smoothstep(.3,.5,B.g))*(1.-.75*smoothstep(.3,.8,B.b))*max(max(.24*B.r,.3*smoothstep(.16,.45,A.g)),max(.14,.4*herd(A,B)));}
bool propAt(vec2 l,vec4 A,vec4 B,float g,float t,out Prop pr){
 vec2 fl=floor(l/8.);vec4 r=hash4(ivec2(fl)+originK*512+ivec2(77,31));
 float hd=herd(A,B),k=fract(r.y*7.31);
 pr.kind=B.r>.5?(k<.45?2.:0.):r.x<.4*hd?3.:A.a<.2||A.g>.2?0.:k<.68?1.:0.;
 pr.s=(pr.kind<.5?.45+1.1*r.z*r.z:pr.kind<1.5?.6+.7*r.z:pr.kind<2.5?.7+.4*r.z:.9+.25*r.z)*smoothstep(PROPFAR,PROPFAR*.7,t);
 pr.tint=r.w;
 vec2 q=l-(fl+.3+.4*fract(r.zw*vec2(13.7,7.3)))*8.;
 pr.q=vec3(spin(TAU*r.w)*q,0.).xzy;
 float room;
 return r.x<scatter(A,B,g)&&!(glade.w>0.&&length(l-glade.xy)<glade.z)&&!(A.b<-.02&&inRiver(l-q,2.))&&!(city.z>0.&&cityBars(l-q,room));}
// v: metres from the foot of the prop
float propDist(vec3 v,Prop pr){float s=pr.s;
 if(pr.kind<.5)return .6*(length(vec3(v.x,(v.y-.2*s)*1.45,v.z*1.15))-s+.3*s*(n3(v*1.6/s+31.*pr.tint)-.5));
 if(pr.kind<1.5)return .6*(length(vec3(v.x,(v.y-.55*s)*1.25,v.z))-s+.5*s*(n3(v*2.2/s+17.*pr.tint+vec3(0.,.25*sin(clock*2.1+40.*pr.tint),0.))-.5));
 if(pr.kind<2.5){ // saguaro: a column with an arm on each side, one higher than the other
  float H=4.2*s,y0=.42*H;vec3 b=vec3(abs(v.x),v.y-(v.x>0.?0.:.14*H),v.z);
  float d=length(vec3(v.x,v.y-clamp(v.y,0.,H),v.z))-.3*s;
  d=min(d,capsuleDist(b,vec3(0.,y0,0.),vec3(.85*s,y0,0.))-.2*s);
  return min(d,capsuleDist(b,vec3(.85*s,y0,0.),vec3(.85*s,y0+.3*H,0.))-.2*s);}
 vec3 b=vec3(v.x,v.y,abs(v.z))/s; // sheep, facing +x
 float d=ellipsoidDist(b-vec3(0.,.62,0.),vec3(.55,.36,.3))-.04*n3(v*9.);
 d=min(d,length(b-vec3(.62,.8,0.))-.15);
 d=min(d,capsuleDist(vec3(abs(b.x),b.yz),vec3(.32,0.,.13),vec3(.32,.42,.13))-.05);
 return .8*s*d;}


// ---------------------------------------------------------------- marching
// How far a ray may safely advance from p. kind reports contact: 1 ground or tree, 2 building, 3 the Eiffel Tower,
// 4 a bridge, 5 the Arc de Triomphe, 6 Notre-Dame.
// The step also stops at cell borders, so for penumbras the room around the ray is kept apart:
// clearance is the distance to the nearest tree or building, lift the height above the ground.
// The relief is summed coarse octaves first: high above the ground the first four, plus the most
// the rest could add, are enough to step by. need is the lift below which a shadow ray wants the exact figure.
float advance(vec3 p,vec3 rd,float t,out int kind){
 kind=0;vec2 l=p.xz;
 vec4 A=mA(l),B=t<NEAR?mB(l):vec4(0);
 float fo=octs(t),des=B.r*smoothstep(NEAR,NEAR*.6,t)*(1.-smoothstep(.02,.12,A.b))*level(l),tol=.02+.0007*t;slack=tol;
 float k=max((.25+1.9*A.g+.6*B.r)*length(rd.xz)-rd.y,.3); // ground cannot rise to meet the ray faster than this
 float tz=(B.b>.02||A.a>.64&&A.r<40.)&&t<TREEFAR?mix(25.,17.,smoothstep(.43,.5,A.a+.2*(wn(l,64)-.5)-.0004*A.r)):0.;
 float bz=A.b>.01?maxBH(min(1.,A.b+.04))+3.:(B.g>.3?12.:0.);
 float pz=t<PROPFAR&&A.b<.05?(B.r>.3?5.2:2.6):0.;
 float zone=max(max(tz,bz),pz);
 Relief r=Relief(l/2048.,vec2(0),originK*2,0.,1.);relief(r,0,min(fo,4.));
 float top=p.y-shore(A.r+A.g*AMP*(r.a+.0536-.42)+des*17.2);
 clearance=1e9;lift=top;
 float dc=1e9;
 if(city.z>0.){int hit;dc=cityStep(p,rd,tol,hit);if(hit==2){kind=2;return dc;}}
 if(eiffelSite.w>0.){float de=eiffel(eiffelAt(p));if(de<tol){kind=3;return de;}dc=min(dc,de);clearance=min(clearance,de);}
 if(arcSite.w>0.){float de=arc(arcAt(p));if(de<tol){kind=5;return de;}dc=min(dc,de);clearance=min(clearance,de);}
 if(notreSite.w>0.){float de=notre(notreAt(p));if(de<tol){kind=6;return de;}dc=min(dc,de);clearance=min(clearance,de);}
 if(glassSite.w>0.){float de=pyr(pyrAt(p));if(de<tol){kind=7;return de;}dc=min(dc,de);clearance=min(clearance,de);}
 if(city.w>1.5&&cityHas(cityAt(l)))top=min(top,p.y-2.4);
 float cv=0.,wd=99.;if(city.w>0.&&top<16.)cv=cityChannel(l,wd); // near mapped water: its channel, and the bridges over it
 if(wd<4.)zone=max(zone,3.);
 if(fo>4.&&top>zone+1.&&top>need)return min((top-zone)/k,dc);
 relief(r,4,fo);
 float h=A.r+A.g*AMP*(r.a-.42);
 if(des>.01){
  float a=noised(l*vec2(1./128.,1./512.),originK*ivec2(32,8)).x,b=noised(l*vec2(1./32.,1./128.),originK*ivec2(128,32)).x;
  a=1.-abs(2.*a-1.);b=1.-abs(2.*b-1.);h+=des*(15.*a*a+2.2*b);}
 float g=quay(shore(h)-cv,wd),dy=p.y-g;
 if(g<1.3||max(B.b,palms(A.a,g))<.02)tz=0.;
 if(pz>0.&&scatter(A,B,g)<=0.)pz=0.;
 zone=max(max(tz,bz),pz);if(wd<4.)zone=max(zone,cv+3.);lift=dy;
 if(dy>zone+1.)return min((dy-zone)/k,dc);
 if(dy<tol){kind=1;return dy;}
 float d=min(dy/k,dc);
 if(cv>0.&&dy<DEEP+1.)d=min(d,max(-wd-1.2,.3)/max(length(rd.xz),1e-4)); // down in the channel: no further than the quay wall
 if(city.w>1.5&&p.y<4.&&wd<20.)d=min(d,max(abs(wd)-1.6,.35)/max(length(rd.xz),1e-4)); // low over the harbour: no further than the quay
 if(wd<4.&&city.w<1.5){float db=bridge(p,wd,g+cv);if(db<tol){kind=4;return db;}d=min(d,max(.6*db,.15));clearance=min(clearance,db);}
 if(tz>0.){ // trees are true solids, one per cell
  Tree tr;
  if(treeAt(l,A,B,g,t,tr)){float dT=crown(vec3(tr.q.x,dy,tr.q.y),tr);if(dT<tol){kind=1;return dT;}d=min(d,.8*dT);clearance=min(clearance,.8*dT);}
  vec2 e=vec2(rd.x>0.?tr.cell-tr.f.x:tr.f.x,rd.z>0.?tr.cell-tr.f.y:tr.f.y)/max(abs(rd.xz),1e-5);
  d=min(d,min(e.x,e.y)+.05);}
 if(pz>0.&&dy<pz+1.){ // scattered props keep clear of their cell walls
  Prop pr;
  if(propAt(l,A,B,g,t,pr)){float dp=propDist(vec3(pr.q.x,dy,pr.q.z),pr);if(dp<tol){kind=1;return dp;}d=min(d,.8*dp);clearance=min(clearance,.8*dp);}
  vec2 c=l-floor(l/8.)*8.,e=vec2(rd.x>0.?8.-c.x:c.x,rd.z>0.?8.-c.y:c.y)/max(abs(rd.xz),1e-5);
  d=min(d,min(e.x,e.y)+.05);}
 if(bz>0.){
  Lot b;
  if(lot(l,A.b,b)){float db=lotDist(p,b);if(db<tol){kind=2;return db;}d=min(d,db);clearance=min(clearance,db);}
  vec2 w=vec2(dot(b.ax.xy,rd.xz),dot(b.ax.zw,rd.xz)),e=mix(b.cell,b.size-b.cell,greaterThan(w,vec2(0)))/max(abs(w),1e-5);
  d=min(d,min(e.x,e.y)+.08);}
 return d;}
vec2 march(vec3 ro,vec3 rd,float t,float tmax,int steps,float lod){
 float tp=t,d=0.;int kind=0;
 for(int i=0;i<steps;i++){
  vec3 p=ro+rd*t;
  if(p.y>TOP&&rd.y>0.)return vec2(tmax,0.);
  d=advance(p,rd,t+lod,kind);
  if(kind!=0)break;
  tp=t;t+=min(d,20.+.1*t);
  if(t>=tmax)return vec2(tmax,0.);}
 if(kind==1&&d<-.02-.0007*(t+lod)){ // slipped under the ground: bisect back to the surface
  for(int i=0;i<6;i++){float m=.5*(tp+t);vec3 p=ro+rd*m;if(p.y<gnd(p.xz,m+lod,octs(m+lod)))t=m;else tp=m;}
 }else if(kind==2&&d<-.1){ // stepped into a surveyed building: back out to its face
  for(int i=0;i<8;i++){float m=.5*(tp+t);if(cityIn(ro+rd*m))t=m;else tp=m;}
 }else if(kind==4&&d<-.1){ // stepped into a bridge
  for(int i=0;i<8;i++){float m=.5*(tp+t);if(bridgeAt(ro+rd*m)<0.)t=m;else tp=m;}
 }else if(kind==0){ // out of steps: carry on over bare ground, then a flat-earth estimate, so the horizon never tears
  float h=0.,rh=length(rd.xz);
  for(int i=0;i<48;i++){vec3 p=ro+rd*t;h=p.y-gnd(p.xz,t+lod,octs(t+lod));
   if(h<.02+.0007*(t+lod))return vec2(t,1.);
   t+=h/max((.25+1.9*mA(p.xz).g)*rh-rd.y,.3);if(t>=tmax)return vec2(tmax,0.);}
  if(rd.y<-.001){t+=h/-rd.y;if(t<tmax)return vec2(t,1.);}
  return vec2(tmax,0.);}
 return vec2(t,float(kind));}
// Every place shadow() is called from is another copy of the whole march for the graphics driver to build, and
// the first visit waits for it: so buildings and monuments only say what the sun would add, and from where it is
// to be looked for, and shadeHit does the looking for all of them.
vec3 sunny,from;
float shadow(vec3 p,vec3 l,float tc){
 float s=1.,t=.4+.004*tc,t0=t,lift0=0.;int kind;need=1e9;
 for(int i=0;i<52;i++){
  vec3 q=p+l*t;if(q.y>TOP)break;
  float d=advance(q,l,tc+t,kind);
  if(kind!=0){need=-1e9;return 0.;}
  // the ground dims a ray by how slowly it climbs away, whatever the length of the march
  if(i==0)lift0=lift;else s=min(s,5.*(lift-lift0)/(t-t0));
  s=min(s,10.*clearance/t);t+=clamp(d,.3+.03*t,15.+.15*t);
  need=lift0+.2*(t-t0); // above this the ground cannot dim the ray
  if(t>3000.)break;}
 need=-1e9;return clamp(s,0.,1.);}

// ---------------------------------------------------------------- sky
// lit: the share of the low air along the view that the sun reaches (1 in the open, less under cloud)
vec3 haze(vec3 d,float lit){float s=max(dot(d,sun),0.);
 return mix(fog,zenith*1.3+.01,1.-exp(-6.*max(d.y,0.)))*(.7+.3*lit)+sunColor*(.03*pow(s,5.)+.16*pow(s,40.))*mix(.3,1.,lit)+sunColor*.14*pow(s,6.)*smoothstep(.55,1.,lit)*weather.y;}
// The cumulus layer lies between CB and CT, within reach of the rocket. cover is how much of it
// stands over a point (0 clear .. 1 dense); the heaps drift with the wind.
// A storm stands where the broadest swell of the cover peaks: there the layer closes over and rain falls.
float sto; // the storm over the point cover() was last asked about, 0..1
float cover(vec2 l){l-=clock*10.*WIND;
 float w1=wn(l,1),f=.32*w1+.3*wn(l,3)+.065-mix(.7,.26,weather.y);
 sto=stormy*smoothstep(.6,.78,w1);f+=.5*sto;
 return f<-.25?0.:clamp((f+.25*wn(l,7))*5.,0.,1.);} // the finest heaps cannot fill a wide clearing
// Rain falling on a point (x) and how wet the ground there is (y): the ground stays wet a while after the storm moves on.
vec2 stormAt(vec2 l){if(stormy<=0.)return vec2(0);float w1=wn(l-clock*10.*WIND,1);return stormy*vec2(smoothstep(.6,.78,w1),smoothstep(.48,.62,w1));}
float cloudShade(vec3 p){float c=cover(p.xz+sun.xz*(max(CM-p.y,0.)/max(sun.y,.12)));return 1.-(.75+.2*sto)*smoothstep(0.,.6,c);}
// Cloud water at a point: flat-based heaps, taller where the cover is thicker, their sides broken
// into billows 256 m and 64 m across and, close by, wisps of 16 m. fine and wisp (0..1) fade the two finer
// kinds out where the march steps too coarsely to resolve them: sampled anyway, they come out as speckle.
float cloud(vec3 p,float fine,float wisp){
 float h=(p.y-CB)/(CT-CB);if(h<=0.||h>=1.)return 0.;
 float a=cover(p.xz);if(a<=0.)return 0.;
 vec3 q=vec3(p.x-clock*10.*WIND.x,p.y,p.z-clock*10.*WIND.y)/256.+vec3(originK.x,0,originK.y)*16.;
 float b=.62*n3(q)+.38*(1.-abs(2.*n3(q*2.3+vec3(7.,clock*.006,3.))-1.)),top=(.1+.62*a*a)*(.35+1.25*b),d=a*smoothstep(0.,.07,h-.07*b)*clamp((top-h)/(.34*top),0.,1.);
 if(d<=0.)return 0.;
 d=1.7*d-.75*(1.-.4*a)*b;
 if(d<-.25)return 0.;
 d-=fine>0.?mix(.19,.44*(1.-abs(2.*n3(q*5.+vec3(0.,clock*.02,0.))-1.))-.03,fine):.19; // folded noise: round billows with sharp creases between them
 if(wisp>0.&&d>-.1)d-=.16*wisp*(n3(q*16.+vec3(0.,clock*.08,0.))-.3);
 return clamp(d*3.,0.,1.);}
// Marches the view through the layer as far as tmax. Returns light gathered and opacity; tm is the
// mean distance of what was met. Steps lengthen with distance, and start at a different point each frame.
vec4 clouds(vec3 ro,vec3 rd,float tmax,float n,out float tm){
 tm=tmax;float t0,t1;
 if(abs(rd.y)<1e-4){if(ro.y<=CB||ro.y>=CT)return vec4(0);t0=0.;t1=tmax;}
 else{float ta=(CB-ro.y)/rd.y,tb=(CT-ro.y)/rd.y;t0=max(min(ta,tb),0.);t1=min(max(ta,tb),tmax);}
 t1=min(t1,15000.);
 if(t1<=t0)return vec4(0);
 // a long path is stepped in lengthening strides; a short one (looking steeply down or up through the layer) evenly and in more of them
 float L=t1-t0,N=L<3000.?26.:18.,g=mix(mix(1.035,1.25,smoothstep(700.,6000.,L)),1.03,smoothstep(0.,1.,t0/L)),span=pow(g,N)-1.,T=1.,s=max(dot(rd,sun),0.),ws=0.,ts=0.,x=1.;
 vec3 acc=vec3(0),amb=mix(fog,zenith,.4)*(1.-.5*weather.x)+.02*sunColor;bool was=false;float tp=t0;
 for(int i=0;i<26;i++){
  if(float(i)>=N)break;
  float ta=t0+L*(x-1.)/span,dt=L*x*(g-1.)/span,tt=ta+dt*n;x*=g;
  float f1=smoothstep(110.,40.,dt),f2=smoothstep(26.,9.,dt);vec3 p=ro+rd*tt;float d=cloud(p,f1,f2);
  if(d<=.004){was=false;tp=tt;continue;}
  if(!was&&dt>24.){ // coming upon a cloud in a long stride: find where its edge is and sample a set depth inside, so the surface is drawn where it stands and not where the stride happened to fall
   float lo=tp,hi=tt;for(int k=0;k<3;k++){float m=.5*(lo+hi);if(cloud(ro+rd*m,f1,0.)>.004)hi=m;else lo=m;}
   tt=hi+min(.5*dt,36.);p=ro+rd*tt;d=max(cloud(p,f1,f2),.35*d);}
  was=true;tp=tt;
  {
   float dark=1.-.84*sto,d2=cloud(p+sun*90.,0.,0.),h=(p.y-CB)/(CT-CB),lt=(exp(-3.*d2-.6*d)+.2*exp(-.8*d2))*(.5+.6*smoothstep(.05,.5,h)); // the second term: light that has bounced around inside
   vec3 col=(sunColor*lt*(.48+1.7*pow(s,7.)*(1.-.6*d))+amb*(.42+.75*h))*dark+flash*exp(-dot(p.xz-bolt.xy,p.xz-bolt.xy)*4e-7)*vec3(.7,.8,1.)*(.7+.9*weather.x);
   float a=1.-exp(-d*dt*.035);
   acc+=T*a*col;ts+=T*a*tt;ws+=T*a;T*=1.-a;
   if(T<.03)break;}}
 if(ws>0.)tm=ts/ws;
 return vec4(acc,1.-T);}
// The sky's light for a reflection (deck: its clouds are drawn as a flat sheet) or behind the real clouds.
vec3 sky(vec3 d,float lit,bool deck){
 vec3 c=haze(d,lit);float s=max(dot(d,sun),0.);
 c+=sunColor*(6.*smoothstep(.99955,.9998,s)+.5*pow(s,1200.));
 if(weather.x>.02&&d.y>0.){vec3 q=d*170.,i=floor(q);float h=fract(sin(dot(i,vec3(127.1,311.7,74.7)))*43758.5453);
  c+=weather.x*smoothstep(.992,1.,h)*smoothstep(.45,.05,length(q-i-.5))*smoothstep(0.,.25,d.y)*vec3(.8,.86,.95);}
 if(d.y>.02){ // high cirrus, combed out along the wind
  vec2 q=eye.xz+d.xz*((9000.-eye.y)/d.y);
  float a=smoothstep(.5,.95,.65*windNoise(q,1,4,.004)+.35*windNoise(q,3,11,.01))*smoothstep(.4,.75,windNoise(q*.2,1,1,.0008))*(.3+.7*weather.y); // in broad fields, not everywhere
  c=mix(c,sunColor*.3+mix(fog,vec3(1.),.3)*(.75-.6*weather.x),.42*a*smoothstep(.03,.25,d.y));}
 if(deck&&d.y>.01&&eye.y<CM){
  float tc=(CM-eye.y)/d.y;vec2 q=eye.xz+d.xz*tc;float a=cover(q);
  if(a>.002){
   float thick=a+1.5*cover(q+normalize(sun.xz+1e-5)*(160.+900.*(1.-sun.y)));
   vec3 lit2=sunColor*(.5*exp(-1.6*thick)+.07+.5*pow(s,8.)*exp(-3.*a))+mix(fog,zenith,.5)*(.95-.3*a);
   c=mix(c,lit2,smoothstep(0.,.35,a)*exp(-tc*4.5e-5)*smoothstep(.01,.07,d.y));}}
 return c;}
// How much of what lies t along a ray the air hides.
float veil(vec3 rd,float t){
 float b=.0016,k=weather.z*exp(-b*eye.y);
 float a=abs(rd.y)<1e-4?k*t:k*(1.-exp(-b*rd.y*t))/(b*rd.y);
 return max(1.-exp(-a),smoothstep(.72*FAR,FAR,t));}
vec3 fogged(vec3 c,vec3 rd,float t){return mix(c,haze(rd,1.),veil(rd,t));}
// Under broken cloud the haze shows the sun's light in shafts: the lit share of the low air along a ray.
// rain receives how many metres of the ray, out to 12 km, pass through falling rain.
float shafts(vec3 ro,vec3 rd,float t,float n,out float rain){
 rain=0.;bool beams=weather.y>=.1&&sun.y>=.02&&weather.x<=.6;
 if(!beams&&stormy<=0.)return 1.;
 float s=0.,w=0.,tm=min(t,6000.),tr=min(t,12000.);
 for(int i=0;i<6;i++){float u=(float(i)+n)/6.;vec3 p=ro+rd*(tm*u);
  if(beams&&p.y<CB){float k=exp(-.0016*max(p.y,0.)-tm*u*.00025);s+=k*cloudShade(p);w+=k;}
  p=ro+rd*(tr*u);if(stormy>0.&&p.y<CB+60.)rain+=stormAt(p.xz).x*tr/6.;}
 return w>0.?s/w:1.;}
// A crooked path: straight runs between random corners, -0.5..0.5.
float zig(float x,float s){float i=floor(x);return mix(fract(sin(i*127.1+s)*43758.5453),fract(sin((i+1.)*127.1+s)*43758.5453),x-i)-.5;}
// Ground mist lies in a shallow layer over low ground and still water, thickest in the hollows.
// Optical depth from the eye to a point t away whose floor stands at g1 (g0: the floor under the eye).
float mist(vec3 rd,float t,float g0,float g1){
 const float H=9.;float y0=eye.y-g0+12.,y1=eye.y+rd.y*t-g1+12.,dy=y1-y0;
 float e0=exp(-max(y0,0.)/H),e1=exp(-max(y1,0.)/H);
 return weather.w*.02*t*(abs(dy)<.5?e0:H*(e0-e1)/dy);}
vec3 skyLight(vec3 n){return mix(fog,zenith,.35+.35*n.y)*(.5+.25*n.y);}
float riderShade(vec3 p){vec3 oc=riderPos-p;float b=dot(oc,sun);if(b<=0.)return 1.;
 float d=sqrt(max(dot(oc,oc)-b*b,0.)),k=.02*b;
 return 1.-(1.-smoothstep(.7-k,.7+k,d))*min(1.,.35/k);}

// A landmark: a wind turbine (kind 1), a sailing boat (2) or a smoking chimney (3), at most one to
// a 512 m cell (see landmarks below).
struct Mark{vec3 c;float kind,phase;}; // c: foot of the tower, the waterline amidships, or the chimney top
bool markAt(vec4 r,vec2 site,out Mark m){ // the turbine or the boat
 vec4 A=mA(site);m.c=vec3(site.x,0.,site.y);m.phase=TAU*r.y;m.kind=2.;
 if(A.r<-6.){ // a boat sails a circle 80 m across the open water around its site, at 4 m/s
  if(A.r>-70.||A.g>.075||r.x>.75||A.a<.22)return false;
  float a=m.phase+clock*.05*(r.y>.5?1.:-1.);m.c.xz+=80.*vec2(cos(a),sin(a));return true;}
 float farm=mB(site).g;
 if(abs(A.b)<=.03&&A.g<=.09&&A.r>=4.&&A.a>=.22&&!cityHas(cityAt(site))&&r.x<=(.25+.75*farm)*smoothstep(.45,.6,wn(site,5))){m.kind=1.;m.c.y=terrain(site,A,0.,7.);return true;}
 return false;}
bool hearthAt(vec2 site,inout Mark m){ // failing those, a house on or beside the site keeps a fire in
 vec4 A=mA(site);if(A.r<-6.||A.b<.06&&mB(site).g<.3)return false;
 for(int i=0;i<4;i++){Lot b;vec2 at=site+32.*vec2(i==1||i==2,i>1);
  if(lot(at,mA(at).b,b)&&b.roof>0.){m.kind=3.;m.c=vec3(b.at.x,b.base+b.top+b.roof+.9,b.at.y);return true;}}
 return false;}
// How much sun reaches p past the turbine or the boat of the 512 m cell ci: 1 in the open.
float markShade(vec3 p,ivec2 ci){
 vec4 r=hash4(ci+originK*8+ivec2(11,5));vec2 site=(vec2(ci)+.2+.6*r.zw)*512.,w=site-p.xz,sd=sun.xz;float hl2=dot(sd,sd);Mark m;
 if(hl2<1e-4||abs(w.x*sd.y-w.y*sd.x)>125.*sqrt(hl2)||dot(w,sd)<-125.*sqrt(hl2)||!markAt(r,site,m))return 1.;
 vec3 q=p-m.c;float s=1.;
 if(m.kind<1.5){ // the tower, then the three blades where the sun's ray crosses the plane they turn in
  float tt=clamp(-dot(q.xz,sd)/hl2,0.,1e4),y=q.y+sun.y*tt;
  if(y>-2.&&y<80.)s=smoothstep(.75,1.25,length(q.xz+sd*tt)/mix(2.3,1.3,clamp(y/80.,0.,1.)));
  float dn=dot(sd,WIND);
  if(abs(dn)>.03){float tp=(-5.5-dot(q.xz,WIND))/dn;
   if(tp>0.){vec3 h=q+sun*tp;float b=dot(h.xz,vec2(-WIND.y,WIND.x)),c=h.y-80.,k=TAU/3.,ang=atan(c,b)-m.phase-clock*1.1;ang-=k*floor(ang/k+.5);
    float rr=length(vec2(b,c)),x=rr*cos(ang),hw=mix(1.25,.35,clamp(x/39.,0.,1.));
    s=min(s,max(smoothstep(hw-.15,hw+.35,abs(rr*sin(ang))),1.-step(1.,x)*step(x,39.)));}}
  return s;}
 // a boat: its two sails in the plane of the keel, and the hull
 float a=m.phase+clock*.05*(m.phase>3.14159265?1.:-1.);vec2 bow=(m.phase>3.14159265?1.:-1.)*vec2(-sin(a),cos(a));
 vec3 o=vec3(dot(q.xz,bow),q.y,dot(q.xz,vec2(-bow.y,bow.x)))/1.6,d=vec3(dot(sd,bow),sun.y,dot(sd,vec2(-bow.y,bow.x)));
 if(abs(d.z)>.02){float tp=-o.z/d.z;
  if(tp>0.){vec2 h=o.xy+d.xy*tp;float u=(h.x+3.8)/4.3,v=(h.y-1.9)/10.2,u2=(h.x-.7)/4.3,v2=(h.y-1.5)/8.8;
   float main=max(max(1.9-h.y,h.x-.5),(v-u)*3.9),jib=max(max(1.5-h.y,.7-h.x),(u2+v2-1.)*3.85);
   s=smoothstep(-.25,.15,min(main,jib));}}
 float th=clamp(-dot(o.xz,d.xz)/max(dot(d.xz,d.xz),1e-4),0.,1e3);vec3 c=o+d*th;c.x-=clamp(c.x,-4.,4.);c.y-=.5;
 return min(s,smoothstep(.9,1.6,length(c)));}
// The landmark shade at p: its own cell's, and that of the cell its shadow would come from.
float markShadow(vec3 p){
 if(sun.y<.03)return 1.;
 ivec2 a=ivec2(floor(p.xz/512.)),b=ivec2(floor((p.xz+sun.xz*min(70./sun.y,480.))/512.));
 float s=markShade(p,a);
 return a==b?s:min(s,markShade(p,b));}

// ---------------------------------------------------------------- land
// Traffic, painted on a street: lat is metres from its centre line, along metres down it. Cars keep
// to the right at 40 km/h, at most one to a 16 m slot. Returns paint and cover; lamps are added to glow.
vec4 traffic(float lat,float along,int ko,int street,float busy,float night,inout vec3 glow){
 float side=lat<0.?-1.:1.,lo=abs(lat)-1.25,x=(along*side-clock*11.)/16.,cell=floor(x),f=(x-cell)*16.-8.;
 ivec2 id=ivec2(int(cell)+int(side)*ko*256,street*2+(side>0.?1:0));
 vec4 r=hash4(id+ivec2(5,91)),car=vec4(0);
 float lamps=exp(-14.*(abs(lo)-.55)*(abs(lo)-.55)),reach=f+(f<2.1?16.:0.); // a slot is lit by its own car, or the one behind
 bool lit=f<2.1?hash4(id+ivec2(4,91)).x<busy:r.x<busy;
 if(lit)glow+=night*vec3(1.,.9,.7)*1.1*exp(-lo*lo/(.5+.03*reach*reach))*smoothstep(2.1,3.2,reach)*pow(max(1.-reach/15.,0.),2.);
 if(r.x<busy){
  if(abs(f)<2.1&&abs(lo)<.85){
   vec3 col=r.y<.3?vec3(.7,.7,.72):r.y<.5?vec3(.05,.05,.06):r.y<.65?vec3(.55,.05,.04):r.y<.8?vec3(.08,.15,.4):r.y<.9?vec3(.75,.6,.1):vec3(.3,.32,.33);
   col=mix(col*(abs(f)<.9?1.2:.9),vec3(.03,.04,.05),step(.9,abs(f))*step(abs(f),1.5)*step(abs(lo),.72)); // roof, bonnet and boot, glass between
   car=vec4(col,1.);}
  glow+=night*lamps*(vec3(7.,6.4,5.)*exp(-9.*(f-2.05)*(f-2.05))+vec3(3.,.12,.06)*exp(-9.*(f+2.05)*(f+2.05)));}
 return car;}
float gloom,damp; // the storm over what the view ray met, and how wet it has left the ground
vec3 shadeLand(vec3 p,vec3 rd,float t){
 vec2 l=p.xz;vec4 A=mA(l),B=mB(l);Tree tr;
 float T=A.a,u=A.b,des=B.r,farm=B.g,lush=B.a,night=weather.x;
 float e=max(.12,.0011*t),fo=octsN(t);
 float g=terrain(l,A,des*smoothstep(NEAR,NEAR*.6,t),octs(t));
 vec2 cu=cityAt(l);bool town=cityHas(cu);float tall=town?texelFetch(cityTop,ivec2(cu*.25),0).b*510.:0.,built=step(.5,tall); // tall: the highest roof within 128 m of here in a surveyed city · built: there is one
 float bwd;cityChannel(l,bwd);float strand=town?max(smoothstep(2.45,2.,p.y)*smoothstep(.2,.5,sand),smoothstep(.93,.98,sand)):0.;built*=1.-strand; // strand: on a mapped beach
 vec2 gd=town&&city.w>0.?cityGround(cu):vec2(99.,1.);float cover=B.b*smoothstep(.1,.5,gd.y),deck=0.; // gd: metres to mapped water, mapped tree cover · deck: on a street or its pavement
 vec3 n,v=vec3(0.,p.y-g,0.);
 bool wood=treeAt(l,A,B,g,t,tr)&&v.y>.25;
 if(wood){v.xz=tr.q;wood=crown(v,tr)<.5+.001*t;}
 if(wood){vec2 k=vec2(1,-1)*.08;n=normalize(k.xyy*crown(v+k.xyy,tr)+k.yyx*crown(v+k.yyx,tr)+k.yxy*crown(v+k.yxy,tr)+k.xxx*crown(v+k.xxx,tr));}
 else n=normalize(vec3(gnd(l-vec2(e,0),t,fo)-gnd(l+vec2(e,0),t,fo),2.*e,gnd(l-vec2(0,e),t,fo)-gnd(l+vec2(0,e),t,fo)));
 Prop pr;bool prop=false;vec3 pv=vec3(0);
 if(!wood&&t<PROPFAR&&v.y>.04&&scatter(A,B,g)>0.&&propAt(l,A,B,g,t,pr)){pv=vec3(pr.q.x,v.y,pr.q.z);prop=propDist(pv,pr)<.1+.002*t;}
 if(prop){vec2 k=vec2(1,-1)*.03;n=normalize(k.xyy*propDist(pv+k.xyy,pr)+k.yyx*propDist(pv+k.yyx,pr)+k.yxy*propDist(pv+k.yxy,pr)+k.xxx*propDist(pv+k.xxx,pr));
  n.xz=spin(-TAU*pr.tint)*n.xz;}
 float gw=t<1800.?gust(l)-.5:0.,near=smoothstep(240.,30.,t); // gw: the gust passing over this spot · near: where fine detail shows
 float eb=max(2.,.004*t),fb=min(fo,6.);
 float nb=normalize(vec3(gnd(l-vec2(eb,0),t,fb)-gnd(l+vec2(eb,0),t,fb),2.*eb,gnd(l-vec2(0,eb),t,fb)-gnd(l+vec2(0,eb),t,fb))).y;
 float fine=t*2./(zoom*res.y),w8=smoothstep(1.,3.,8./fine),w6=smoothstep(1.,3.,5.85/fine); // fine: metres one drawn pixel covers here. Patterns smaller than a few pixels are faded to their average, or they would twinkle from frame to frame
 float slope=1.-(wood||prop?nb:mix(nb,n.y,.3)),n64=mix(.5,wn(l,64),smoothstep(1.,3.,64./fine)),n8=w8>0.?mix(.5,wn(l,512),w8):.5,n1=wn(l,4096),n300=wn(l,13);
 float line=mix(-400.,1500.,smoothstep(.14,.6,T)),cold=smoothstep(line-50.,line+70.,p.y+90.*(n64-.5)+30.*n8);
 vec3 emit=vec3(0);
 // grass, lusher where it rains
 vec3 c=mix(vec3(.27,.225,.095),vec3(.07,.14,.034),smoothstep(.1,.7,lush))*(.58+.5*n64+.34*n8);
 c=mix(c,vec3(.2,.22,.06),.3*n300);
 // grass pales where a gust flattens it, and close up it clumps and ripples
 c*=1.+.9*gw+(near>0.?near*(.45*(wn(l,2048)-.5)+.5*(wn(l,8192)-.5)+.5*(noised(l*7.,originK*28672).x-.5)*smoothstep(90.,20.,t)+.45*(windNoise(l,300,200,1.8)-.5)):0.);
 // drifts of spring wildflowers
 float fl=smoothstep(.74,.95,lush);
 if(fl>.01){float k=wn(l+70.,40),drift=.55*mix(.5,wn(l,128),smoothstep(1.,3.,32./fine))+.3*(w6>0.?mix(.5,wn(l,700),w6):.5)+.15*n1;
  vec3 fc=k<.3?vec3(.85,.62,.04):k<.5?vec3(.8,.22,.42):k<.68?vec3(.42,.2,.7):k<.84?vec3(.85,.85,.8):vec3(.75,.06,.04);
  c=mix(c,fc,fl*smoothstep(.44,.62,drift)*mix(.3+.6*smoothstep(.2,.8,.6*n1+.4*wn(l,1700)),.6,smoothstep(30.,220.,t)));}
 if(lush>.45&&t<80.){ // single blooms underfoot
  vec2 x=l*2.5,ic=floor(x);vec4 r=hash4(ivec2(ic)+originK*10240+ivec2(3,9));float k=fract(r.y*9.7);
  vec3 bloom=k<.3?vec3(.9,.75,.1):k<.55?vec3(.92,.9,.85):k<.75?vec3(.85,.25,.45):k<.9?vec3(.5,.3,.8):vec3(.8,.1,.06);
  c=mix(c,bloom,step(r.x,(.1+.7*fl+.2*smoothstep(.45,.8,lush))*smoothstep(.4,.7,wn(l+90.,400)))*smoothstep(.2,.1,length(x-ic-.2-.6*r.zw))*smoothstep(80.,35.,t));}
 // patchwork fields divided by hedgerows
 float fm=smoothstep(.3,.5,farm+.2*(n64-.5));
 if(fm>0.){
  vec2 w=l+26.*vec2(wn(l,20),wn(l+300.,20))-13.,x=w/128.,fc=floor(x),f=x-fc;ivec2 id=ivec2(fc)+originK*32;
  vec4 r=hash4(id);float cutAt=.3+.4*r.x,v=r.y<.5?f.x:f.y,side=step(cutAt,v);
  vec4 q=hash4(id*2+ivec2(int(side),5));
  float ed=128.*min(min(min(f.x,1.-f.x),min(f.y,1.-f.y)),abs(v-cutAt));
  vec3 crop=q.x<.22?vec3(.10,.22,.045):q.x<.42?vec3(.46,.36,.12):q.x<.56?vec3(.6,.5,.03):q.x<.72?vec3(.16,.105,.065):q.x<.88?vec3(.22,.33,.09):vec3(.055,.15,.035);
  float rows=.5+.5*sin((q.y<.5?l.x:l.y)*(TAU*1173./4096.));
  crop*=mix(1.,.86+.24*rows*step(.56,q.x),smoothstep(1.5,.5,t*.0016/max(abs(rd.y),.08)))*(.85+.3*n8)*(1.+(q.x>.42&&q.x<.56?1.7:.9)*gw); // grain rolls in the wind
  crop=mix(crop,vec3(.035,.085,.025),smoothstep(3.4,1.8,ed));
  c=mix(c,crop,fm);}
 // dunes, bare rock, beaches, snow
 // sand and powder snow blow across the surface in long streaks
 float blown=(des>.01||cold>.01)&&t<900.?smoothstep(.5,.85,windNoise(l,40,512,.3))*smoothstep(-.15,.15,gw):0.;
 c=mix(c,vec3(.60,.39,.19)*(.82+.3*n64+.1*n1)*(1.+.3*blown),des);
 float bed=p.y+16.*n64+.12*(l.x+l.y)*(n300-.5),bw=smoothstep(3.,1.,fine),strata=.6*(n3(vec3(bed*.11,1.5,7.))-.5)+.45*bw*(n3(vec3(bed*.55,4.5,2.))-.5); // rock lies in beds, tilted a little
 vec3 rock=mix(mix(vec3(.2,.19,.185),vec3(.25,.2,.15),n300),vec3(.4,.19,.09),max(des,.75*smoothstep(.5,.2,lush)*smoothstep(.42,.6,T)))*(.55+.8*n8)*(1.+1.5*strata);
 float rk=smoothstep(.15,.33,slope+.16*(n8-.5)+.05*strata-.3*des*(1.-smoothstep(.1,.35,A.g))),sn=cold*smoothstep(.6,.3,slope);
 c=mix(c,rock,rk);
 c=mix(c,mix(vec3(.5,.42,.29),vec3(.72,.66,.52),smoothstep(.5,.85,T))*(.9+.2*n1),smoothstep(2.4,.9,p.y+1.5*(n8-.5))*(1.-built)*(1.-smoothstep(.06,.15,u))); // low ground in a city is not a beach
 if(p.y<1.2&&A.r<30.&&T>.12&&built<.5){ // the sea's edge: wet sand, and the film of each wave running up and draining back
  float run=.06+.34*(.5+.5*sin(clock*1.1+6.*wn(l,24)));
  c*=mix(1.,.6,smoothstep(.8,.3,p.y));
  c=mix(c,vec3(.8,.86,.86),.8*smoothstep(run,run-.08,p.y)*(.55+.45*n1)*smoothstep(.12,.2,T));}
 c=mix(c,vec3(.72,.65,.5)*(.88+.14*n8+.1*n1),strand*smoothstep(.6,1.5,p.y)); // the sand of a mapped beach
 c=mix(c,vec3(.80,.85,.93)*(.92+.1*blown+.06*n1),sn);
 // streets, pavements and gardens
 float um=smoothstep(.06,.15,u);
 if(um>0.){
  Block k;blockAt(l,k);bool sq=square(k,u);vec2 a=k.w-k.lo,b=k.hi-k.w,ka=a-roadLo(k),kb=b-roadHi(k); // to the middle of the street, and to its kerb, on either hand
  float ed=min(min(ka.x,ka.y),min(kb.x,kb.y));
  vec3 uc=mix(c*.95,vec3(.27,.265,.255)*(.8+.4*n1),sq?0.:smoothstep(.42,.62,u));
  if(sq){vec2 m=abs(k.w-.5*(k.lo+k.hi));uc=mix(uc,vec3(.5,.44,.33)*(.85+.3*n1),smoothstep(1.9,1.5,min(min(m.x,m.y),abs(length(m)-11.))));} // a public garden, with paths across it and round the middle
  uc=mix(uc,vec3(.36,.35,.33)*(.9+.2*n1),smoothstep(2.5,2.2,ed));
  uc=mix(uc,vec3(.05,.05,.054)*(.8+.4*n1),smoothstep(.12,-.12,ed));
  bool alongX=min(ka.x,kb.x)<min(ka.y,kb.y);vec2 h=mix(a,b,lessThan(b,a)),sg=mix(vec2(1),vec2(-1),lessThan(b,a));
  float lat=alongX?h.x*sg.x:h.y*sg.y,wide=alongX?(b.x<a.x?roadHi(k).x:roadLo(k).x):(b.y<a.y?roadHi(k).y:roadLo(k).y);vec2 far2=k.org+turned(k.w,k.flip);float run=(alongX!=k.flip)?far2.y:far2.x;
  if(ed<0.)uc=mix(uc,vec3(.62,.6,.52),(1.-smoothstep(.1,.14,wide>5.?abs(abs(lat)-3.2):abs(lat)))*step(.5,fract(run/6.))*step(3.,max(min(h.x,h.y),0.)+3.)*step(4.2,max(h.x,h.y))*exp(-t/260.));
  if(t<800.&&ed<0.&&u>.1&&!wood){ // cars on the streets, headlamps on after dark
   float busy=(.08+.3*smoothstep(.2,.8,u))*(wide>5.?1.5:1.),fade=smoothstep(800.,500.,t),in2=wide>5.&&abs(lat)>3.2?1.:0.;vec3 glow=vec3(0);
   vec2 line=k.org+turned(k.w-(alongX?vec2(lat,0.):vec2(0.,lat)),k.flip);bool ns=alongX!=k.flip; // ns: the street runs along the plan's z
   int street=ns?int(floor((line.x+16.)/32.))+originK.x*128:int(floor((line.y+16.)/32.))+originK.y*128+7777;
   vec4 car=traffic(lat-sign(lat)*3.2*in2,run,ns?originK.y:originK.x,street*2+int(in2)*5003,busy,night,glow);
   uc=mix(uc,car.rgb,car.a*fade);emit+=glow*fade*um;}
  c=mix(c,uc,um);um*=max(smoothstep(.42,.62,u)*(sq?0.:1.),smoothstep(2.5,2.2,ed));
  vec2 lampAt=vec2(ed-.6,mod(run,28.)-14.);emit+=night*smoothstep(.06,.15,u)*vec3(1.,.62,.28)*(.75*exp(-dot(lampAt,lampAt)/26.)+.1*exp(-ed*ed/9.))*(wood?.3:1.);}
 // trees: individual crowns nearby, a canopy colour far away
 c=mix(c,vec3(.04,.06,.025)*(.7+.6*n8),.75*smoothstep(.3,.9,cover)*(1.-cold));
 float paved=0.;
 if(town){float kb=cityKerb(cu); // the surveyed city: its streets where they really run, pavements beside them and at the foot of the walls
   deck=smoothstep(3.4,2.8,kb);
   paved=max(max(max(deck,smoothstep(7.,5.,gd.x)),smoothstep(2.2,1.2,cityWall(cu))),.85*smoothstep(22.,55.,tall-g)*smoothstep(.16,.06,slope)*(1.-smoothstep(.1,.5,city.w>0.?gd.y:0.)))*(1.-sn)*(1.-strand); // among towers the open ground is plaza, not lawn
   c=mix(c,vec3(.33,.32,.3)*(.85+.3*n1),paved);
   float dry=smoothstep(-1.3,-.6,gd.x); // no street lies on the water: there it is a bridge overhead
   deck*=dry;c=mix(c,vec3(.045,.045,.05)*(.8+.4*n1),smoothstep(.2,-.2,kb)*(1.-sn)*dry);
   emit+=night*vec3(1.,.62,.28)*.22*smoothstep(5.,-3.,kb)*(wood?.3:1.)*dry;
   um=max(um,paved);}
 if(wood){
  float bd=v.y/max(tr.h,1.),stem=length(v.xz-tr.sway*bd*bd),leaf=n3(v*.42+40.*tr.tint);
  float bark=tr.palm>.5?step(stem,.36)*step(v.y,tr.h-.35):step(stem,.5)*step(v.y,tr.con>.5?.12*tr.h:.36*tr.h);
  vec3 tc=mix(tr.tint<.4?vec3(.06,.15,.028):tr.tint<.7?vec3(.095,.165,.03):vec3(.04,.115,.035),vec3(.02,.066,.034)+.018*tr.tint*vec3(1.,1.,-.4),tr.con)*(.62+.7*tr.size)*(.5+leaf);
  tc=mix(tc,(tr.size>.5?vec3(.42,.2,.03):vec3(.34,.09,.025))*(.5+leaf),.8*step(.86,fract(tr.tint*7.))*smoothstep(.56,.48,T)*(1.-tr.con)); // now and then one that has turned
  if(tr.con<.5&&tr.palm<.5)tc*=mix(.5,1.12,smoothstep(.45,1.05,length(vec3(v.x/tr.rad,(v.y-.62*tr.h)/(.4*tr.h),v.z/tr.rad))))*(.72+.56*n3(v*2.1+tr.sway.xyx)); // dark between the masses of leaves
  tc=mix(tc,vec3(.1,.22,.045)*(.5+leaf),.6*smoothstep(.68,.85,T)*(1.-tr.con));
  tc=mix(tc,(tr.tint>.75?vec3(.86,.84,.78):vec3(.82,.42,.55))*(.55+.7*leaf),.85*fl*step(.42,tr.tint)*(1.-tr.con));
  tc*=mix(.4,1.,smoothstep(.1,.75,v.y/tr.h));
  tc=mix(tc,vec3(.82,.86,.93),.9*cold*smoothstep(.2,.7,n.y));
  if(tr.palm>.5)tc=vec3(.12,.24,.05)*(.55+.7*leaf)*(.75+.45*bd);
  c=mix(tc,tr.palm>.5?vec3(.27,.22,.16)*(.75+.25*sin(v.y*8.)):vec3(.09,.065,.045),bark);
  emit+=c*sunColor*.25*pow(max(dot(rd,sun),0.),3.)*(1.-bark); // light through the leaves
 }
 if(prop){float m=n3(pv*3.);
  if(pr.kind<.5){c=mix(vec3(.3,.29,.27),vec3(.46,.28,.15),des)*(.55+.8*m);c=mix(c,vec3(.82,.86,.93),cold*smoothstep(.25,.7,n.y));}
  else if(pr.kind<1.5)c=mix(vec3(.15,.16,.06),vec3(.05,.12,.03),smoothstep(.2,.7,lush))*(.5+1.1*m);
  else if(pr.kind<2.5)c=vec3(.1,.2,.07)*(.75+.35*cos(atan(pv.z,pv.x)*12.));
  else{vec3 b=pv/pr.s;c=b.y<.4||b.x>.5&&b.y>.66||pr.tint>.9?vec3(.04,.035,.03):vec3(.74,.72,.66)*(.8+.3*m);}}
 if(!wood&&!prop&&near>0.){ // the ground close by is lumpy: tussocks, stones, ripples the wind leaves in sand
  float rough=mix(mix(mix(.3,.1,des),.55,rk),.08,sn)*(1.-um)*(1.-.6*fm);
  vec2 tilt=rough*(.55*noised(l*.5,originK*2048).yz+.3*noised(l*2.,originK*8192).yz)+des*(1.-rk)*.2*WIND*cos((2.*l.x+l.y)*3.14159265+4.*n1);
  n=normalize(n+near*vec3(tilt.x,0.,tilt.y));
  emit+=sn*near*sunColor*3.*step(.996,hash(ivec2(floor(l*12.))+originK*49152))*pow(max(dot(reflect(rd,n),sun),0.),6.);} // snow crystals catch the sun
 vec3 canopy=mix(mix(vec3(.045,.11,.03),vec3(.022,.065,.03),smoothstep(.45,.35,T))*(.6+.8*n8),vec3(.8,.85,.93),.55*cold);
 c=mix(c,canopy,cover*smoothstep(TREEFAR*.6,TREEFAR,t)*step(1.3,g)*step(g,600.)*(1.-paved));
 float ndl=max(dot(n,sun),0.),sh=ndl>0.?shadow((wood||prop?p:vec3(l.x,g,l.y))+n*(.15+.004*t),sun,t)*riderShade(p):0.; // from the ground itself, not wherever the march stopped short
 float cs=cloudShade(p);if(sh>0.&&t<3000.&&abs(u)<.04&&A.r>3.)sh*=markShadow(p);
 vec3 lit=c*(sunColor*ndl*sh*cs+skyLight(n))+emit;
 if(damp>0.&&!wood&&!prop&&sn<.5){ // rained on: the ground darkens and shines, and water stands on roads and in the hollows of fields
  float pool=damp*max(.85*um,smoothstep(.56,.74,.6*wn(l,512)+.4*n1)*(1.-.5*rk))*(1.-sn*2.);
  vec3 wn2=normalize(mix(n,vec3(0,1,0),.9*pool)),rf=reflect(rd,wn2);rf.y=abs(rf.y)+.02;rf=normalize(rf);
  float fr=.03+.97*pow(1.-max(dot(-rd,wn2),0.),5.),gl=max(dot(rf,sun),0.);
  lit=lit*(1.-.38*damp*(1.-um))+emit*.5*pool;
  lit=mix(lit,haze(rf,1.)*(1.-.72*gloom)+flash*vec3(.5,.56,.7)*exp(-dot(l-bolt.xy,l-bolt.xy)*5e-7),fr*(.25*damp+.75*pool))+sunColor*sh*cs*damp*(.5*pow(gl,90.)+2.*pool*pow(gl,400.));}
 if(u<-.02&&!wood&&!prop){vec4 C=mC(l);float w=C.g,ad=abs(C.r);
  if(w>1.&&ad<w+6.){
   lit=mix(lit,vec3(.3,.27,.2)*(.75+.5*n1)*(sunColor*ndl*sh*cs+skyLight(n)),.7*smoothstep(w+6.,w+1.5,ad)*(1.-sn)); // gravel and mud along the banks
   float wet=smoothstep(w,w-1.5,ad);
   if(wet>0.){ // the river itself: level water sliding downhill, mirroring the sky
    vec2 gd=vec2(mC(l+vec2(6,0)).r-mC(l-vec2(6,0)).r,mC(l+vec2(0,6)).r-mC(l-vec2(0,6)).r),tn=normalize(vec2(-gd.y,gd.x)+1e-5);
    if(mA(l+tn*60.).r>mA(l-tn*60.).r)tn=-tn;
    vec2 gr=(.1*noised((l-tn*clock*2.4)/4.,originK*1024).yz+.07*noised(l-tn*clock*3.6,originK*4096).yz)*mix(1.,.3,smoothstep(150.,1500.,t));
    vec3 wv=normalize(vec3(-gr.x,1.,-gr.y)),rf=reflect(rd,wv);rf.y=abs(rf.y)+.02;rf=normalize(rf);
    float fr=.03+.97*pow(1.-max(dot(-rd,wv),0.),5.),gl=max(dot(rf,sun),0.),day=max(sun.y,0.)*sh*cs;
    vec3 body=mix(vec3(.17,.17,.1),vec3(.03,.075,.07),smoothstep(0.,.7,1.-ad/w))*(sunColor*day*.55+skyLight(vec3(0,1,0)));
    vec3 wc=mix(body,sky(rf,1.,true),fr)+sunColor*sh*cs*(2.5*pow(gl,300.)+.06*pow(gl,30.));
    wc=mix(wc,vec3(.72,.8,.88)*(sunColor*day+skyLight(vec3(0,1,0))),.85*cold);                         // frozen over where it snows
    lit=mix(lit,wc,wet);}}}
 if(gd.x<.5&&!wood&&!prop){float wet=smoothstep(-.9,-1.5,gd.x); // a mapped river or lake, at the foot of its quay walls
  if(wet>0.){
   vec2 gr=(.1*noised((l-WIND*clock*1.2)/4.,originK*1024).yz+.07*noised(l-WIND*clock*1.8,originK*4096).yz)*mix(1.,.3,smoothstep(150.,1500.,t));
   vec3 wv=normalize(vec3(-gr.x,1.,-gr.y)),rf=reflect(rd,wv);rf.y=abs(rf.y)+.02;rf=normalize(rf);
   float fr=.03+.97*pow(1.-max(dot(-rd,wv),0.),5.),gl=max(dot(rf,sun),0.),day=max(sun.y,0.)*sh*cs;
   vec3 body=mix(vec3(.13,.14,.09),vec3(.04,.075,.06),smoothstep(0.,-20.,gd.x))*(sunColor*day*.55+skyLight(vec3(0,1,0)));
   lit=mix(lit,mix(body,sky(rf,1.,true),fr)+sunColor*sh*cs*(2.5*pow(gl,300.)+.06*pow(gl,30.)),wet);}}
 return lit;}

// A surveyed building. The survey gives its walls and the height of its roof; the rest is dressed by
// what a building that tall is likely to be: painted houses, mid-rise blocks, towers of stone or glass.
vec3 shadeCity(vec3 p,vec3 rd,float t){
 vec2 l=p.xz,cu=cityAt(l),la=l+vec2(originK)*4096.;
 float roof=cityRoof(cu),s=cityWall(cu),y=p.y-max(shore(mA(l).r),0.),H=roof-p.y+y,yy=roof-p.y,night=weather.x,n1=wn(l,4096),far=smoothstep(350.,1000.,t);
 vec4 r=hash4(ivec2(int(roof*2.),int(roof*14.)+3)+ivec2(floor(la/192.))); // one roof height is one building, near enough
 vec3 n=vec3(0,1,0),c,glass=vec3(0),emit=vec3(0);float win=0.,k=r.y;
 bool house=H<13.5,tower=H>48.,stone=ZINC&&!tower,palace=stone&&inPalace(l);
 vec2 e=vec2(.4,0.),gr=vec2(cityWall(cu+e)-cityWall(cu-e),cityWall(cu+e.yx)-cityWall(cu-e.yx));
 bool edge=dot(gr,gr)>1e-6;vec2 gn=edge?normalize(gr):vec2(0);
 if(cityLid(cu,s)-p.y>.2+.002*t){
  if(s>-1.3)n=edge?vec3(gn.x,0.,gn.y):normalize(vec3(-rd.x,0.,-rd.z));
  else{vec2 f=fract(cu)-.5;n=abs(f.x)>abs(f.y)?vec3(sign(f.x),0,0):vec3(0,0,sign(f.y));} // the wall of a taller neighbour runs along the grid
  if(dot(n,rd)>0.)n=-n;
  float along=abs(n.x)>abs(n.z)?la.y:la.x,style=r.w; // counted along the axis the wall lies nearest: measured along the wall itself, the least wobble in n would scatter the windows
  if(stone)house=false;
  bool curtain=tower?style<(cityLook>2.5?.3:cityLook>1.5?.4:.55):stone?style<.05:!house&&style<.15,shop=stone&&!curtain&&H>12.&&y<3.9;
  if(palace){curtain=false;shop=false;}
  if(curtain)stone=false;
  vec2 wc=house?vec2(along/2.4,-yy/3.):curtain?vec2(along/1.6,-yy/3.7):stone?vec2(along/2.3,-yy/3.1):vec2(along/2.6,-yy/3.4),wi=floor(wc),wf=wc-wi;
  win=curtain?smoothstep(.03,.06,wf.x)*smoothstep(.97,.94,wf.x)*smoothstep(.3,.33,wf.y)*smoothstep(.985,.96,wf.y)
   :stone?smoothstep(.27,.31,wf.x)*smoothstep(.73,.69,wf.x)*smoothstep(.15,.19,wf.y)*smoothstep(.87,.83,wf.y) // tall French windows
   :smoothstep(.2,.26,wf.x)*smoothstep(.8,.74,wf.x)*smoothstep(.3,.36,wf.y)*smoothstep(.86,.8,wf.y);
  win*=step(stone?4.2:.9,y)*step(0.,yy);
  win=mix(win,curtain?.78:house?.2:stone?.17:.3,far);
  if(house)c=k<.22?vec3(.74,.72,.68):k<.4?vec3(.72,.64,.47):k<.52?vec3(.45,.53,.6):k<.62?vec3(.47,.55,.42):k<.72?vec3(.7,.45,.4):k<.82?vec3(.75,.62,.3):k<.92?vec3(.42,.42,.43):vec3(.3,.2,.14);
  else if(tower)c=vec3(.55,.53,.5)*(.7+.5*k);
  else c=style<.5?vec3(.5,.49,.46)*(.7+.6*k):style<.8?vec3(.42,.25,.17)*(.7+.5*k):vec3(.62,.56,.45)*(.75+.4*k);
  if(cityLook>2.5&&!curtain){ // Rio: white and cream flats with balconies along every floor, painted houses on the hills
   c=house?(k<.4?vec3(.7,.66,.58):k<.55?vec3(.45,.21,.12):k<.68?vec3(.72,.5,.28):k<.8?vec3(.42,.58,.62):k<.9?vec3(.72,.42,.36):vec3(.5,.6,.38)):style<.55?vec3(.74,.72,.67)*(.85+.2*k):style<.75?vec3(.7,.6,.45)*(.8+.3*k):style<.88?vec3(.56,.4,.28)*(.8+.4*k):vec3(.5,.55,.58);
   if(!house){float fy=fract(-yy/3.4),bal=step(.22,r.x)*step(fy,.3)*step(.14,fract(along/5.2+r.y))*step(4.,y);c=mix(c*.94,vec3(.8,.79,.76),.8*bal*(1.-far));c*=1.-.35*smoothstep(.3,.36,fy)*smoothstep(.5,.4,fy)*step(.22,r.x)*step(4.,y)*(1.-far);}}
  else if(cityLook>1.5&&!curtain)c=(style<.62?mix(vec3(.3,.13,.08),vec3(.4,.21,.13),k):style<.8?vec3(.2,.12,.09)*(.8+.5*k):vec3(.52,.45,.34)*(.75+.35*k));
  float rate=(house?.45:.3*(.4+1.3*fract(r.x*17.)))*night;
  if(stone){ // cut limestone, cream to buff: iron balconies along the second floor and under the eaves, a cornice, shops at street level
   c=mix(vec3(.43,.34,.21),vec3(.58,.5,.36),k)*(1.+.12*smoothstep(.55,.2,yy));
   float rail=max(smoothstep(.28,.12,abs(yy-3.3)),smoothstep(.28,.12,abs(y-7.4)))*step(14.,H)*step(4.2,y);
   c=mix(c,vec3(.045,.045,.05),rail*(palace?0.:1.-.7*far));
   if(palace){ // the Louvre: an arcade along the ground, pilasters between the bays, carving under the eaves
    c=mix(vec3(.46,.38,.25),vec3(.53,.45,.3),k)*(1.+.12*smoothstep(.55,.2,yy));
    float bay=fract(along/4.6)-.5,arch=y<3.6?step(abs(bay),.25):step(length(vec2(bay*4.6,y-3.6)),1.15);
    if(y<5.6){c=mix(c,vec3(.13,.11,.085),arch*step(.3,y)*(1.-.6*far));win=0.;}
    else c*=1.-.2*smoothstep(.43,.47,abs(bay))*(1.-far);
    if(yy<2.4&&yy>.5)c*=.72+.56*n3(vec3(along*1.4,y*1.4,3.));}
   if(shop){vec2 sc=vec2(along/3.2,y);float si=floor(along/6.4),hue=hash(ivec2(int(si),7)+ivec2(r.zw*4096.)); // an awning over each shop window
    vec3 aw=hue<.2?vec3(.07,.17,.11):hue<.4?vec3(.3,.05,.06):hue<.55?vec3(.06,.08,.18):hue<.7?vec3(.08,.08,.085):hue<.85?vec3(.5,.42,.3):vec3(.6,.33,.08);
    float fx=fract(sc.x);
    c=y>2.9?aw:mix(vec3(.16,.14,.12),c*.8,step(.42,abs(fx-.5)));
    win=y<2.9&&y>.5?smoothstep(.42,.38,abs(fx-.5)):0.;win=mix(win,.35,far);wi=vec2(floor(sc.x),-99.);rate=.75*night;}}
  c*=.85+.3*n1;
  float on=mix(step(hash(ivec2(wi)+ivec2(r.zw*8192.)),rate),rate,far);
  vec3 rf=reflect(rd,n);float hue=fract(r.y*29.),fres=.1+.9*pow(1.-max(dot(-rd,n),0.),4.);
  vec3 tintG=hue<.4?vec3(.45,.62,.8):hue<.65?vec3(.45,.7,.66):hue<.85?vec3(.72,.74,.78):vec3(.78,.6,.4);
  glass=sky(rf,1.,true)*tintG*fres*(curtain?1.:.7)+vec3(.012,.016,.02)+sunColor*.6*pow(max(dot(rf,sun),0.),220.);
  if(curtain)c=mix(vec3(.2,.22,.25),tintG*.14,step(wf.y,.28));
  emit=win*on*mix(vec3(1.,.7,.36),vec3(.8,.85,1.),step(.85,fract(r.y*53.)))*1.4;
 }else if(ZINC){ // zinc, standing-seamed: dormers in the steep of the mansard, brick chimney stacks and their pots along the top
  bool steep=s>-2.5;float sl=steep?1.8:.12,along=dot(la,vec2(-gn.y,gn.x)),up=p.y-roof;
  n=normalize(vec3(gn.x*sl,1.,gn.y*sl));
  c=(inPalace(l)?vec3(.075,.085,.105):mix(vec3(.115,.13,.155),vec3(.17,.185,.21),k))*(.9+.2*n1)*(1.-.22*smoothstep(.4,.5,abs(fract(along/.8)-.5))*(1.-smoothstep(60.,260.,t))); // slate on the Louvre
  if(tower)c=vec3(.3,.3,.31)*(.8+.4*n1);
  else if(steep&&edge){float fx=fract(along/2.3),dm=smoothstep(.2,.16,abs(fx-.5))*smoothstep(.9,1.1,up)*smoothstep(3.,2.8,up);
   float on=step(hash(ivec2(int(floor(along/2.3)),91)+ivec2(r.zw*8192.)),.3*night);
   c=mix(c,vec3(.035,.04,.05),dm*(1.-.6*far));emit=dm*on*vec3(1.,.7,.36)*1.2*(1.-.6*far);
   c=mix(c,vec3(.62,.57,.45),smoothstep(.2,.16,abs(abs(fx-.5)-.21))*smoothstep(.8,1.,up)*smoothstep(3.2,3.,up)*(1.-far));} // stone cheeks to each dormer
  else if(!steep){vec2 cc=la/vec2(7.,7.),ci=floor(cc),cf=cc-ci;vec4 ch=hash4(ivec2(ci)+ivec2(r.zw*512.));
   if(ch.x<.3){vec2 d=abs(cf-.25-.5*ch.yz)*7.-(ch.w<.5?vec2(1.7,.45):vec2(.45,1.7));float st=smoothstep(.1,-.1,max(d.x,d.y));
    c=mix(c,mix(vec3(.27,.16,.115),vec3(.42,.2,.11),step(.5,fract(dot(cf,vec2(7.,7.))/.5)))*(.8+.4*n1),st*(1.-.5*far));}}
  c=mix(c,vec3(.82,.86,.93),smoothstep(.3,.16,mA(l).a));
 }else{ // flat roofs: tar, gravel or pale membrane, with a kerb round the edge
  float q=fract(r.x*91.);
  c=(q<.45?vec3(.2,.2,.21):q<.75?vec3(.42,.41,.39):house?vec3(.33,.2,.15):vec3(.6,.6,.58));if(cityLook>2.5&&house&&q<.7)c=vec3(.46,.2,.11)*(.8+.5*k);
  c*=(.75+.5*n1)*(.8+.4*hash(ivec2(floor(la/3.5))+ivec2(r.zw*999.)));
  c=mix(c,vec3(.34),smoothstep(-1.1,-.6,s));
  c=mix(c,vec3(.82,.86,.93),smoothstep(.3,.16,mA(l).a));}
 sunny=c*sunColor*max(dot(n,sun),0.)*cloudShade(p)*(1.-win*.92);from=p+n*(.12+.002*t);
 vec3 col=c*(skyLight(n)*(n.y>.5?1.:.55+.45*smoothstep(0.,8.,y)));
 return mix(col,glass,win*.92)+emit;}
vec3 shadeBuilding(vec3 p,vec3 rd,float t){
 if(cityHas(cityAt(p.xz)))return shadeCity(p,rd,t);
 Lot b;if(!lot(p.xz,mA(p.xz).b,b))return shadeLand(p,rd,t);
 float T=mA(p.xz).a,night=weather.x,y=p.y-b.base,n1=wn(p.xz,4096),snowy=smoothstep(.3,.16,T);
 bool house=b.roof>0.,upper=b.tier>0.&&y>b.top+.06,shed=upper&&b.tier<3.5,warm=T>.6&&(city.z<=0.||cityLook>2.5),shop=!house&&!upper&&y<4.; // shed: the lift house on a flat roof · warm: tiled and whitewashed country
 vec2 hw=upper?b.hw*b.up:b.hw,dq=abs(b.q)-hw;vec4 ax=b.ax;
 float lid=house?b.top+b.roof*pitch(b):upper?b.top+b.tier:b.top;
 vec3 n=vec3(0,1,0),c,glass=vec3(0),emit=vec3(0);float win=0.,far=smoothstep(350.,1000.,t);
 if(max(dq.x,dq.y)>-.1&&y<lid-.07){
  bool xf=dq.x>dq.y;vec2 nn=normalize(xf?ax.xy*sign(b.q.x):ax.zw*sign(b.q.y));n=vec3(nn.x,0.,nn.y);
  float along=xf?b.q.y:b.q.x,style=fract(b.r.w*13.7),k=b.r.y;
  bool curtain=!house&&style<(b.top+b.tier>40.?.5:.12);
  vec2 wc=house?vec2(along/2.4+.5,y/2.9):vec2(along/2.6+.5,y/3.3),wi=floor(wc),wf=wc-wi;
  win=curtain?smoothstep(.03,.06,wf.x)*smoothstep(.97,.94,wf.x)*smoothstep(.3,.33,wf.y)*smoothstep(.985,.96,wf.y)
   :smoothstep(.2,.26,wf.x)*smoothstep(.8,.74,wf.x)*smoothstep(.3,.36,wf.y)*smoothstep(.86,.8,wf.y);
  if(house)win*=step(y,b.top)*step(.8,y);
  win=mix(win,curtain?.78:house?.2:.3,far);
  if(shop){win=smoothstep(.06,.1,abs(fract(along/5.2)-.5)*-1.+.5)*step(.5,y)*step(y,3.1);}
  if(shed)win=0.;
  if(house&&warm)c=k<.55?vec3(.76,.72,.64):k<.72?vec3(.74,.55,.32):k<.86?vec3(.7,.42,.3):vec3(.45,.6,.62);
  else if(house)c=b.u<.06?(k<.5?vec3(.36,.07,.045):vec3(.7,.68,.63)):k<.3?vec3(.72,.7,.65):k<.5?vec3(.66,.56,.38):k<.68?vec3(.38,.17,.11):k<.84?vec3(.4,.47,.52):vec3(.27,.18,.1);
  else if(shed)c=vec3(.4,.39,.37);
  else c=curtain?vec3(.2,.22,.25):style<.45?vec3(.6,.56,.48)*(.75+.4*k):style<.62?vec3(.4,.2,.13)*(.75+.5*k):style<.74?vec3(.62,.48,.3)*(.8+.3*k):style<.86?vec3(.5,.52,.54)*(.75+.4*k):vec3(.66,.64,.6)*(.8+.25*k);
  if(!house&&!curtain&&!shed){float top=lid-y,band=smoothstep(.12,.05,abs(fract(y/3.3)-.06));c*=1.-.16*band*(1.-far);c=mix(c,c*1.25+.03,step(top,1.1));if(warm&&style>.3&&!xf){float bal=step(fract(y/3.3),.3)*step(.12,fract(along/7.8))*step(4.,y);c=mix(c,vec3(.72,.7,.66),.7*bal*(1.-far));}}
  if(shop){float q=fract(b.r.w*41.);vec3 awn=q<.25?vec3(.5,.07,.05):q<.5?vec3(.06,.22,.13):q<.75?vec3(.08,.13,.32):vec3(.6,.42,.1);c=mix(c*.8,awn,step(3.1,y)*(1.-far));}
  c*=.85+.3*n1;
  float rate=(house?.5:.3*(.4+1.3*fract(b.r.x*17.)))*night,on=mix(step(hash(ivec2(wi)+ivec2(b.r.zw*8192.)+(xf?7:0)),rate),rate,far);
  vec3 rf=reflect(rd,n);float hue=fract(b.r.y*29.),fres=.1+.9*pow(1.-max(dot(-rd,n),0.),4.);
  vec3 tintG=hue<.4?vec3(.45,.62,.8):hue<.65?vec3(.45,.7,.66):hue<.85?vec3(.72,.74,.78):vec3(.78,.6,.4);
  glass=sky(rf,1.,true)*tintG*fres*(curtain?1.:.7)+vec3(.012,.016,.02)+sunColor*.6*pow(max(dot(rf,sun),0.),220.);
  if(curtain)c=mix(vec3(.2,.22,.25),tintG*.14,step(wf.y,.28));
  emit=win*on*mix(vec3(1.,.7,.36),vec3(.8,.85,1.),step(.85,fract(b.r.y*53.)))*1.4;
 }else if(house){
  float k=fract(b.r.x*91.);bool rx=b.r.w<.6;vec2 nn=(rx?ax.xy*sign(b.q.x):ax.zw*sign(b.q.y))*b.roof;n=normalize(vec3(nn.x,rx?hw.x:hw.y,nn.y));
  c=(warm&&k<.85?vec3(.5,.2,.1)*(.8+.5*k):k<(city.z>0.?.2:.4)?vec3(.4,.14,.075):k<.75?vec3(.11,.12,.14):vec3(.2,.13,.085))*(.8+.4*n1);
  c=mix(c,vec3(.82,.86,.93),snowy);
 }else{
  float q=fract(b.r.x*53.);c=(q<.4?vec3(.22,.22,.23):q<.7?vec3(.42,.4,.37):q<.85?vec3(.55,.54,.51):vec3(.3,.2,.15))*(.75+.5*n1)*(.8+.4*hash(ivec2(floor(b.q/3.5))+ivec2(b.r.zw*999.)));
  if(q>.9&&!upper&&b.top>9.)c=mix(c,vec3(.07,.14,.04)*(.6+.8*n1),step(max(dq.x,dq.y),-1.6)); // a roof garden
  c=mix(c,vec3(.32),step(-.7,max(dq.x,dq.y)));
  c=mix(c,vec3(.82,.86,.93),snowy);}
 sunny=c*sunColor*max(dot(n,sun),0.)*cloudShade(p)*(1.-win*.92);from=p+n*(.12+.002*t);
 vec3 col=c*(skyLight(n)*(n.y>.5?1.:.55+.45*smoothstep(0.,8.,y)));
 return mix(col,glass,win*.92)+emit;}
// Puddled iron under brown paint, darker towards the ground as it is really painted, and floodlit gold after dark.
vec3 shadeTower(vec3 p,vec3 rd,float t){
 vec3 q=eiffelAt(p);vec2 k=vec2(1,-1)*(.03+.0015*t);
 vec3 g=k.xyy*eiffel(q+k.xyy)+k.yyx*eiffel(q+k.yyx)+k.yxy*eiffel(q+k.yxy)+k.xxx*eiffel(q+k.xxx);
 vec3 n=normalize(vec3(g.x+g.z,g.y*1.41421356,g.x-g.z)-1e-4*rd);
 if(dot(n,rd)>0.)n=-n;
 float night=weather.x,y=q.y,m=max(abs(q.x),abs(q.z));
 bool floorAt=abs(y-58.8)<2.9&&m>13.5||abs(y-117.)<2.7&&m<20.6||y>273.9&&y<285.1;
 vec3 c=mix(vec3(.19,.13,.085),vec3(.29,.21,.14),clamp(y/300.,0.,1.))*(.85+.3*wn(p.xz,4096));
 float lamp=.3;
 if(floorAt){ // the galleries: a frieze of small arches round each floor, their decks grey
  if(n.y>.5){c=vec3(.2,.195,.19);lamp=.1;}
  else{float ar=smoothstep(.2,.3,abs(fract(dot(q.xz,abs(n.x)>abs(n.z)?vec2(0,1):vec2(1,0))/2.2)-.5));c=mix(c*1.25,c*.5,ar*step(abs(fract(y*.4)-.5),.36));lamp=.5;}}
 sunny=c*sunColor*max(dot(n,sun),0.)*cloudShade(p);from=p+n*(.15+.003*t);
 return c*(skyLight(n))+night*lamp*vec3(1.,.6,.2)*(.75+.25*n.y);}
// Stone bridges: the street carries on over the deck, between parapets.
vec3 shadeBridge(vec3 p,vec3 rd,float t){
 vec2 l=p.xz,cu=cityAt(l),k=vec2(1,-1)*(.12+.002*t);
 float wd=cityGround(cu).x,kb=cityKerb(cu),top=shore(mA(l).r)+.9*smoothstep(0.,-16.,wd),night=weather.x,n1=wn(l,4096);
 vec3 n=normalize(k.xyy*bridgeAt(p+k.xyy)+k.yyx*bridgeAt(p+k.yyx)+k.yxy*bridgeAt(p+k.yxy)+k.xxx*bridgeAt(p+k.xxx)-1e-4*rd);
 if(dot(n,rd)>0.)n=-n;
 vec3 c=vec3(.43,.38,.3)*(.85+.3*n1)*(1.-.14*smoothstep(.42,.5,abs(fract(p.y/.7)-.5))*smoothstep(400.,80.,t)),emit=vec3(0);
 if(n.y>.6&&p.y>top-.4){
  if(kb<2.6)c=kb>.1?vec3(.33,.32,.3)*(.85+.3*n1):vec3(.045,.045,.05)*(.8+.4*n1);
  emit=night*vec3(1.,.62,.28)*.22*smoothstep(5.,-3.,kb);}
 else if(n.y<-.2)c*=.6;
 sunny=c*sunColor*max(dot(n,sun),0.)*cloudShade(p);from=p+n*(.15+.003*t);
 return c*(skyLight(n)*(n.y<-.2?.5:1.))+emit;}
// The Arc de Triomphe: pale limestone, sculpture on its piers, a frieze under the cornice, coffers in its vaults; floodlit after dark.
vec3 shadeArc(vec3 p,vec3 rd,float t){
 vec3 q=arcAt(p);vec2 k=vec2(1,-1)*(.04+.0015*t);
 vec3 g=normalize(k.xyy*arc(q+k.xyy)+k.yyx*arc(q+k.yyx)+k.yxy*arc(q+k.yxy)+k.xxx*arc(q+k.xxx));
 vec3 n=normalize(vec3(ARCX.x*g.x+ARCX.y*g.z,g.y,ARCX.y*g.x-ARCX.x*g.z)-1e-4*rd);
 if(dot(n,rd)>0.)n=-n;
 float night=weather.x,near=smoothstep(500.,90.,t);vec3 a=abs(q);
 vec3 c=vec3(.43,.37,.27)*(.88+.24*wn(p.xz,4096))*(1.-.16*smoothstep(.44,.5,abs(fract(q.y/1.1)-.5))*near);
 bool inMain=a.x<7.4&&a.z<11.2&&q.y<29.4,inSide=a.z<4.3&&a.x<22.6&&q.y<18.9;
 if(g.y>.7&&q.y>49.)c=vec3(.3,.3,.29);
 else if(inMain&&q.y>21.5){vec2 cf=fract(vec2(atan(q.x,q.y-21.88)*7.31/2.3,q.z/2.3))-.5;c*=.55+.45*smoothstep(.3,.36,max(abs(cf.x),abs(cf.y)));} // coffers
 else if(inSide&&q.y>14.2){vec2 cf=fract(vec2(atan(q.z,q.y-14.46)*4.22/1.7,q.x/1.7))-.5;c*=.6+.4*smoothstep(.3,.36,max(abs(cf.x),abs(cf.y)));}
 else if(!inMain&&!inSide){
  float fig=n3(q*vec3(1.3,1.1,1.3));
  if(q.y>33.4&&q.y<36.6)c*=.55+.7*n3(q*vec3(2.6,1.2,2.6));                                   // the frieze
  else if(q.y>4.&&q.y<19.&&a.x>9.&&a.x<21.&&a.z>10.5)c*=.45+.85*fig;                          // the sculpture groups, one to each pier
  else if(q.y>23.&&q.y<31.5&&a.x>9.5&&a.x<20.5&&a.z>10.5)c*=.6+.6*n3(q*vec3(1.8,.9,1.8));     // the reliefs above them
  else if(q.y>39.6&&q.y<47.4)c*=.74+.26*step(.3,abs(fract((a.z>10.5?q.x:q.z)/2.95)-.5));     // the attic, a shield to each bay
 }
 sunny=c*sunColor*max(dot(n,sun),0.)*cloudShade(p);from=p+n*(.15+.003*t);
 return c*(skyLight(n)*(inMain||inSide?.6:1.)+night*vec3(1.,.8,.55)*(inMain||inSide?.75:.5)*(.6+.4*smoothstep(50.,0.,q.y)));}
// Notre-Dame: cleaned limestone under lead roofs, stained glass in every bay and in the three roses, the portals and the gallery of kings on the west front.
vec3 shadeNotre(vec3 p,vec3 rd,float t){
 vec3 q=notreAt(p);vec2 k=vec2(1,-1)*(.04+.0015*t);
 vec3 g=normalize(k.xyy*notre(q+k.xyy)+k.yyx*notre(q+k.yyx)+k.yxy*notre(q+k.yxy)+k.xxx*notre(q+k.xxx));
 vec3 n=normalize(vec3(NDX.x*g.x-NDX.y*g.z,g.y,NDX.y*g.x+NDX.x*g.z)-1e-4*rd);
 if(dot(n,rd)>0.){n=-n;g=-g;}
 float night=weather.x,near=smoothstep(500.,90.,t),az=abs(q.z),tx=abs(q.x-6.),r,bay,lat;notreBay(q,r,bay,lat);
 float r2=length(q.xz-vec2(6.,0.)),glass=0.,lamp=.5;
 vec3 c=vec3(.57,.53,.44)*(.88+.24*wn(p.xz,4096))*(1.-.1*smoothstep(.44,.5,abs(fract(q.y/.9)-.5))*near),tint=vec3(.1,.16,.5);
 bool front=q.x<-47.&&q.y<69.5;
 if(r2<3.2&&q.y>38.){c=vec3(.1,.11,.13);lamp=.15;}                                             // the spire, in lead
 else if(front){
  if(g.y>.7){c=vec3(.2,.2,.21);lamp=.1;}
  else if(abs(g.x)>.7){float s=az-15.5; // the faces that look west and east
   if(q.y>47.5&&q.y<65.&&abs(abs(s)-3.)<1.2&&az>8.7)c=vec3(.05,.05,.06);                    // belfry openings
   else if(q.y>38.2&&q.y<45.)c*=.5+.5*step(.3,abs(fract(q.z/1.15)-.5));                       // the open gallery
   else if(q.x<-64.){
    float dz=min(az,abs(az-13.6)),w=az<6.8?3.7:3.1,hh=az<6.8?12.5:10.8;
    if(q.y<hh*(1.-.4*dz*dz/(w*w))&&dz<w)c=mix(vec3(.11,.065,.045),c*.7,smoothstep(.75,1.,dz/w)); // three portals
    else if(q.y>14.6&&q.y<18.2)c*=.62+.38*step(.5,fract(q.z/1.4));                              // the gallery of kings
    else{float rr=length(vec2(q.z,q.y-28.5));if(rr<4.9){glass=1.;tint=mix(vec3(.5,.06,.1),vec3(.08,.14,.55),step(.5,fract(atan(q.z,q.y-28.5)*1.91+floor(rr/1.2)*.5)));
      c*=step(.12,abs(fract(atan(q.z,q.y-28.5)*1.91)-.5))*step(.1,abs(fract(rr/1.63)-.5));}}}}
  else{float s=q.x+56.05;if(q.y>47.5&&q.y<65.&&abs(abs(s)-3.)<1.2)c=vec3(.05,.05,.06);}}
 else if(g.y>.3&&(q.y>35.1&&(r<7.4||tx<9.3)||q.y>13.2&&r>7.3)){c=vec3(.13,.14,.16)*(.85+.3*wn(p.xz,4096))*(1.-.2*smoothstep(.4,.5,abs(fract(lat/.8)-.5))*near);lamp=.12;} // lead roofs
 else if(tx<9.2&&az>25.2){float rr=length(vec2(q.x-6.,q.y-26.));                              // the transept fronts and their roses
  if(rr<6.3){glass=1.;tint=mix(vec3(.5,.06,.1),vec3(.08,.14,.55),step(.5,fract(atan(q.x-6.,q.y-26.)*1.91+floor(rr/1.3)*.5)));
   c*=step(.12,abs(fract(atan(q.x-6.,q.y-26.)*1.91)-.5))*step(.1,abs(fract(rr/2.1)-.5));}
  else if(q.y<10.&&tx<2.6)c=vec3(.11,.065,.045);}
 else if(bay>.42&&(r>6.5&&r<7.6&&q.y>21.5&&q.y<33.2||r>24.&&q.y>3.5&&q.y<11.)&&abs(g.y)<.5){   // a tall window to each bay, high and low
  glass=1.;tint=mix(vec3(.08,.14,.5),vec3(.45,.08,.12),step(.6,fract(floor(q.x/6.5)*.37+q.y*.21)));c*=step(.08,abs(bay-.72));}
 if(glass>0.){c=mix(c,tint*.25,.85);lamp=.2;}
 sunny=c*sunColor*max(dot(n,sun),0.)*cloudShade(p);from=p+n*(.15+.003*t);
 return c*(skyLight(n)+night*lamp*vec3(1.,.82,.58))+glass*night*tint*1.6;}
// The Louvre's pyramids: clear glass in a lattice of steel. By day the sky stands in it; after dark it is lit from within.
vec3 shadeGlass(vec3 p,vec3 rd,float t){
 vec3 q=pyrAt(p),a=abs(q),g;float u,s,cells;
 if(max(a.x,a.z)<19.){bool fx=a.x>a.z;g=fx?vec3(sign(q.x)*.7739,.6333,0.):vec3(0.,.6333,sign(q.z)*.7739);u=(fx?q.z:q.x)/17.71;s=q.y/21.64;cells=9.;}
 else{vec2 w=q.xz-(a.x>a.z?vec2(sign(q.x)*45.9,0.):vec2(0.,sign(q.z)*46.2));g=vec3(sign(w.x)*.5478,.6325,sign(w.y)*.5478);u=(abs(w.x)-abs(w.y))*.17678;s=q.y/4.9;cells=2.;}
 vec3 n=normalize(vec3(PYX.x*g.x-PYX.y*g.z,g.y,PYX.y*g.x+PYX.x*g.z));
 vec2 lat=vec2(u+s,s-u)*cells,ld=abs(fract(lat+.5)-.5);float w=.03+.0006*t,frame=1.-smoothstep(w,1.9*w,min(min(ld.x,ld.y),s*cells+.02));
 float night=weather.x,pane=hash(ivec2(floor(lat))+ivec2(3,11)),ndl=max(dot(n,sun),0.);
 vec3 rf=reflect(rd,n);float fres=.1+.9*pow(1.-max(dot(-rd,n),0.),4.);
 vec3 glass=mix(vec3(.022,.03,.034)*(.7+.6*pane),sky(rf,1.,true)*vec3(.82,.93,1.),clamp(fres+.22,0.,1.))+sunColor*1.2*pow(max(dot(rf,sun),0.),260.);
 glass+=night*vec3(1.,.7,.36)*(.45+.35*pane)*(.55+.45*smoothstep(1.,0.,s));
 vec3 steel=vec3(.17,.18,.19)*(sunColor*ndl*cloudShade(p)+skyLight(n))+night*vec3(.05,.035,.02);
 return mix(glass,steel,frame);}
vec3 shadeSolid(vec3 p,vec3 rd,vec2 h,float lod){
 if(h.y>6.5)return shadeGlass(p,rd,h.x+lod);
 if(h.y>5.5)return shadeNotre(p,rd,h.x+lod);
 if(h.y>4.5)return shadeArc(p,rd,h.x+lod);
 if(h.y>3.5)return shadeBridge(p,rd,h.x+lod);
 if(h.y>2.5)return shadeTower(p,rd,h.x+lod);
 if(h.y>1.5)return shadeBuilding(p,rd,h.x+lod);
 return shadeLand(p,rd,h.x+lod);}
vec3 shadeHit(vec3 ro,vec3 rd,vec2 h,float lod){sunny=vec3(0);vec3 c=shadeSolid(ro+rd*h.x,rd,h,lod);
 return dot(sunny,sunny)>0.?c+sunny*shadow(from,sun,h.x+lod):c;}

// ---------------------------------------------------------------- water
struct Water{float depth,ice,fr;vec3 rf;}; // rf: the way the mirrored ray leaves
Water waterAt(vec3 p,vec3 rd,float t){
 vec2 l=p.xz,w=clock*vec2(1.9,1.1);vec4 A=mA(l);
 float depth=max(-terrain(l,A,0.,min(octs(t),7.)),0.),ice=smoothstep(.2,.12,A.a);if(city.w>1.5&&cityHas(cityAt(l)))depth*=5.;
 vec2 gr=.10*noised((l+2.*w)/32.,originK*128).yz+.12*noised((l-w.yx)/6.4,originK*640).yz+.08*noised((l+w)/1.6,originK*2560).yz;
 gr*=(.3+.7*smoothstep(1.,25.,depth))*mix(1.,.35,smoothstep(200.,4000.,t))*(1.-ice);
 vec3 n=normalize(vec3(-gr.x,1.,-gr.y));
 float fr=.02+.98*pow(1.-max(dot(-rd,n),0.),5.);
 vec3 rf=reflect(rd,n);rf.y=abs(rf.y)+.015;
 return Water(depth,ice,fr,normalize(rf));}
vec3 shadeWater(vec3 p,float t,Water o,vec3 refl){ // refl: what the water mirrors
 vec2 l=p.xz,w=clock*vec2(1.9,1.1);float T=mA(l).a,depth=o.depth,ice=o.ice,fr=o.fr,cs=cloudShade(p);vec3 rf=o.rf;
 if(depth>20.&&t<2500.)cs*=markShadow(p);
 vec3 light=sunColor*max(sun.y,0.)*.6*cs+zenith*.7+fog*.25;
 vec3 body=mix(mix(vec3(.07,.22,.2),vec3(.04,.42,.4),smoothstep(.56,.82,T)),water,1.-exp(-depth*.15))*light;
 vec3 bed=mix(vec3(.5,.42,.29),vec3(.72,.66,.52),smoothstep(.5,.85,T))*light*(.65+.4*wn(l+3.*w,1700));
 body=mix(body,bed,.75*exp(-depth*.7));
 float lap=sin(clock*1.1+6.*wn(l,24)),foam=smoothstep(.45,.15,depth+.2*lap)*(.6+.4*wn(l,4096));
 // breakers roll in over the shallows, each with a sharp front and a train of foam behind it
 foam=max(foam,exp(-5.*fract((4.2*depth+clock*1.1+6.*wn(l,24))/TAU))*smoothstep(4.5,1.5,depth)*smoothstep(.1,.6,depth)*(.4+.6*wn(l+3.*w,2048)));
 foam=max(foam,.26*smoothstep(.7,.9,.6*wn(l+3.*w,400)+.4*wn(l-w,1600))*smoothstep(8.,40.,depth)*(.35+.65*wn(l+w,4096))); // whitecaps
 if(depth>30.&&t<2500.){ // the wake of a boat sailing its circle: two spreading arms and churned water between them
  ivec2 ci=ivec2(floor(l/512.));vec4 r=hash4(ci+originK*8+ivec2(11,5));vec2 site=(vec2(ci)+.2+.6*r.zw)*512.,q=l-site;float rr=length(q);Mark m;
  if(abs(rr-80.)<40.&&markAt(r,site,m)&&m.kind>1.5){
   float dir=r.y>.5?1.:-1.,back=mod((m.phase+clock*.05*dir-atan(q.y,q.x))*dir,TAU)*80.,x=rr-80.;
   if(back>7.&&back<130.)foam=max(foam,(.7*smoothstep(1.6,0.,abs(abs(x)-1.-.2*back))*exp(-back/40.)+smoothstep(1.2+.05*back,0.,abs(x))*exp(-back/28.))*(.55+.45*wn(l,4096)));}}
 body=mix(body,vec3(.9)*light,.85*foam);
 float gl=max(dot(rf,sun),0.);
 vec3 c=mix(body,refl,fr*(1.-foam))+sunColor*cs*(3.*pow(gl,350.)+.08*pow(gl,40.));
 if(ice>0.){
  vec3 ic=mix(vec3(.45,.58,.7),vec3(.82,.86,.93),smoothstep(.38,.6,.6*wn(l,128)+.4*wn(l,1024)));
  ic=ic*(sunColor*max(sun.y,0.)*cs+skyLight(vec3(0,1,0)))+.1*fr*refl;
  c=mix(c,ic,ice);}
 return c;}

// ---------------------------------------------------------------- rider
// The coat: fine strands combed back along the body, locks that shaggier coats grow longer, and
// ripples the airflow sends running through it, which boost whips up.
float furry; // the shagginess of whatever riderMap last measured: 0 on anything but fur
vec2 riderMap(vec3 q){vec2 h=scene(q);float fur=finish(h.y).y;furry=fur;
 if(fur>0.&&h.x<.08){float run=clock*5.;
  h.x-=.013*n3(q*vec3(34.,30.,11.))+.011*n3(q*vec3(15.,15.,9.))+.006*n3(q*61.)-.012+(fur-1.)*(.04*n3(q*10.)-.012)
   +(.007+.034*boost)*(n3(vec3(q.xy*7.,q.z*5.+run*(1.+boost)))-.5)+.02*boost*(n3(vec3(q.xy*13.,q.z*9.+run*2.6))-.5);}
 return h;}
float fuzzD,fuzzId;vec3 fuzzQ; // the nearest a ray that missed the rider came to fur: how near, which coat, and where
float traceRider(vec3 ro,vec3 rd,out float id){
 id=-1.;fuzzD=1.;vec3 oc=ro-vec3(0.,.25,.15);float b=dot(oc,rd),disc=b*b-dot(oc,oc)+3.9;
 if(disc<0.)return 1e9;
 float s=sqrt(disc),t=max(-b-s,.02),tend=-b+s;
 for(int i=0;i<80;i++){if(t>tend)break;vec3 p=ro+rd*t;vec2 h=riderMap(p);if(h.x<.0008+.0008*t){id=h.y;return t;}
  if(furry>0.&&h.x<fuzzD){fuzzD=h.x;fuzzId=h.y;fuzzQ=p;}
  t+=h.x*.85;}
 return 1e9;}
vec3 shadeRider(vec3 q,vec3 v,float id,vec3 L,vec3 up,float lit){
 vec2 e=vec2(1,-1)*.0015;
 vec3 n=normalize(e.xyy*riderMap(q+e.xyy).x+e.yyx*riderMap(q+e.yyx).x+e.yxy*riderMap(q+e.yxy).x+e.xxx*riderMap(q+e.xxx).x);
 vec4 pg=pigment(id),fn=finish(id);
 float sh=1.,t=.02;
 for(int i=0;i<20;i++){float h=riderMap(q+n*.012+L*t).x;sh=min(sh,12.*h/t);t+=clamp(h,.02,.25);if(h<.001||t>2.5)break;}
 sh=clamp(sh,0.,1.)*lit;
 float ao=clamp(.45+.55*riderMap(q+n*.12).x/.12,0.,1.),ndl=max(dot(n,L),0.),ndv=max(dot(n,v),0.);
 vec3 amb=mix(fog,zenith,.35+.35*dot(n,up))*(.5+.25*dot(n,up))*ao,hv=normalize(L+v);
 vec3 alb=pg.rgb;
 float wrap=ndl;
 if(fn.y>0.){float fine=n3(q*33.),strand=n3(q*vec3(95.,30.,60.))+.25*(n3(q*9.)-.5); // grey hairs run in fine strands through the coat
  alb=mix(alb,vec3(.33,.33,.35),fn.z*smoothstep(.58,.82,strand))*(.6+.8*fine);
  alb*=.62+.76*n3(q*vec3(34.,30.,11.));          // the coat lies in layers: lit tips over darker roots
  wrap=clamp((dot(n,L)+.25)/1.25,0.,1.);}        // and light creeps round it
 if(fn.w>.5){float a=atan(q.x,q.z-.155)*2.4,f=fract(a); // the collar's ribbon: starred blue fields between red and white stripes
  alb=f<.34?mix(vec3(.03,.06,.3),vec3(.85),step(.8,sin(a*74.)*sin(q.y*190.))):mix(vec3(.6,.03,.04),vec3(.85),step(.5,fract(a*7.)));}
 vec3 c=alb*(sunColor*wrap*sh+amb);
 c+=sunColor*sh*ndl*pow(max(dot(n,hv),0.),mix(12.,260.,fn.x))*mix(.03,.9,fn.x);
 c=mix(c,sky(riderRot*reflect(-v,n),1.,true)*ao,fn.x*(.04+.96*pow(1.-ndv,5.))*.9);
 if(fn.y>0.){float rim=pow(1.-ndv,2.2);
  c+=fn.y*(amb*.22*rim+sunColor*sh*(.05*rim*max(dot(n,L)+.4,0.)+.035*pow(max(dot(n,hv),0.),9.)*(.5+n3(q*90.))));
  // each hair shines along its length: a band of light that slides over the coat as it ruffles
  vec3 comb=normalize(vec3(0.,-.35,-1.)+.7*(vec3(n3(q*9.),n3(q*9.+7.),.5)-.5)+(.25+.5*boost)*(n3(vec3(q.xy*7.,q.z*5.+clock*5.))-.5)*vec3(1.,1.,0.));
  vec3 tg=normalize(comb-n*dot(comb,n));float th=dot(tg,hv),th2=dot(tg,normalize(hv+.25*n));
  c+=fn.y*sunColor*sh*wrap*(.3+1.4*n3(q*vec3(110.,110.,28.)))*(.012*pow(max(1.-th*th,0.),40.)+.3*alb*pow(max(1.-th2*th2,0.),12.));}
 return c+pg.rgb*pg.a;}
// Soft exhaust flame: glow gathered around the closest approach of the view ray to the jet.
vec3 plume(vec3 ro,vec3 rd,float tmax){
 vec3 a=vec3(0.,0.,-1.5),u=vec3(0.,0.,-2.6-3.4*boost),w=ro-a;
 float B=dot(rd,u),C=dot(u,u),D=dot(rd,w),E=dot(u,w),s=clamp((E-B*D)/max(C-B*B,1e-4),0.,1.),t=B*s-D;
 if(t<0.||t>tmax)return vec3(0);
 float d=length(w+rd*t-u*s),wd=mix(.13,.4+.12*boost,s)*(.85+.3*n3(vec3(s*7.-clock*16.,clock*3.,0.)));
 float g=exp(-d*d/(wd*wd))*pow(1.-s,1.4);
 return g*mix(vec3(1.,.42,.1),vec3(.75,.85,1.),exp(-d*d/(.1*wd*wd))*(1.-s))*(3.2+4.5*boost);}

// ---------------------------------------------------------------- landmarks
// Tall, sparse things, at most one to a 512 m cell and found by walking the ray across that grid:
// wind turbines turning over farmland and sailing boats at sea.
float turbineDist(vec3 q,float ph){ // the rotor faces into the wind
 float y=clamp(q.y,0.,80.),d=length(vec3(q.x,q.y-y,q.z))-mix(2.3,1.3,y/80.);
 float a=dot(q.xz,WIND),b=dot(q.xz,vec2(-WIND.y,WIND.x)),c=q.y-80.;
 d=min(d,length(vec3(a-clamp(a,-5.,3.),b,c))-1.8);
 float k=TAU/3.,ang=atan(c,b)-ph-clock*1.1;ang-=k*floor(ang/k+.5);
 float rr=length(vec2(b,c)),x=rr*cos(ang);
 vec3 e=abs(vec3(x-20.,rr*sin(ang),a+5.5))-vec3(19.,mix(1.25,.35,clamp(x/39.,0.,1.)),.22);
 return min(d,length(max(e,0.))+min(max(e.x,max(e.y,e.z)),0.)-.06);}
// part: 0 hull, 1 mast, 2 sails
float boatDist(vec3 p,Mark m,out float part){
 float a=m.phase+clock*.05*(m.phase>3.14159265?1.:-1.);vec2 bow=(m.phase>3.14159265?1.:-1.)*vec2(-sin(a),cos(a)); // heading along its circle
 vec3 q=(p-m.c)/1.6;q.y-=.15*sin(clock*1.2+m.phase);q.xz=vec2(dot(q.xz,bow),dot(q.xz,vec2(-bow.y,bow.x)));q.yz=spin(.07+.05*sin(clock*.9+m.phase))*q.yz; // a 16 m yacht, modelled at 10
 float d=max(ellipsoidDist(q-vec3(0.,.2,0.),vec3(5.2,1.25,1.6)),q.y-.95);part=0.;
 float mast=length(vec3(q.x-.6,q.y-clamp(q.y,.9,12.5),q.z))-.09;if(mast<d){d=mast;part=1.;}
 float u=(q.x+3.8)/4.3,w=(q.y-1.9)/10.2; // mainsail, bellied by the wind
 float sail=max(max(max(1.9-q.y,q.x-.5),(w-u)*3.9),abs(q.z-.55*sin(3.14159*clamp(u,0.,1.))*(1.-clamp(w,0.,1.))-.04*sin(clock*5.+2.*q.y))-.035);
 u=(q.x-.7)/4.3;w=(q.y-1.5)/8.8;        // jib
 sail=min(sail,max(max(max(1.5-q.y,.7-q.x),(u+w-1.)*3.85),abs(q.z-.4*sin(3.14159*clamp(u,0.,1.))*(1.-clamp(w,0.,1.)))-.035));
 if(.7*sail<d){d=.7*sail;part=2.;}
 return 1.6*d;}
// Distance to the nearest landmark hit before tmax, or tmax. col receives its lit colour.
vec4 smoke; // what the chimneys along the last ray added: light, and how much they hide
float landmarks(vec3 ro,vec3 rd,float tmax,out vec3 col){
 col=vec3(0);smoke=vec4(0);vec2 dir=rd.xz;float hl=length(dir),best=tmax,t0=0.;
 if(hl<1e-3)return tmax;
 dir=mix(dir,vec2(1e-6),lessThan(abs(dir),vec2(1e-6)));
 ivec2 ci=ivec2(floor(ro.xz/512.)),st=ivec2(sign(dir));
 vec2 tn=((vec2(ci)+step(0.,dir))*512.-ro.xz)/dir,dt=512./abs(dir);
 for(int i=0;i<10&&t0<best;i++){
  vec4 r=hash4(ci+originK*8+ivec2(11,5));vec2 site=(vec2(ci)+.2+.6*r.zw)*512.,w=site-ro.xz;Mark m;
  if(abs(w.x*dir.y-w.y*dir.x)<95.*hl&&dot(w,dir)>-95.*hl&&(markAt(r,site,m)||t0<1800.&&hearthAt(site,m))){
   bool mill=m.kind<1.5;vec3 o=ro-m.c-vec3(0.,mill?60.:10.,0.);float R=mill?62.:13.,b=dot(o,rd),disc=b*b-dot(o,o)+R*R,part=0.;
   if(m.kind>2.5){ // smoke: puffs that climb, swell and thin, leaning further over when a gust comes through
    disc=-1.;float lean=.5+1.1*gust(site);vec3 sc=(sunColor*.5*cloudShade(m.c)+1.3*skyLight(vec3(0,1,0)))*vec3(.8,.79,.78);
    for(int k=0;k<8;k++){float u=fract(clock*.05+float(k)/8.+m.phase),up=52.*pow(u,.8),over=(6.*u+40.*u*u)*lean,S=1.+11.*u;
     vec3 w=m.c+vec3(WIND.x*over+.6*sin(9.*u+clock+m.phase),up,WIND.y*over+.6*cos(7.*u+clock))-ro;float tt=dot(w,rd),d2=dot(w,w)-tt*tt;
     if(tt>0.&&tt<tmax){float a=.8*smoothstep(0.,.05,u)*pow(1.-u,1.2)*exp(-d2/(.4*S*S));smoke+=(1.-smoke.a)*vec4(sc*a,a);}}}
   if(disc>0.){float sq=sqrt(disc),t=max(-b-sq,0.),te=min(-b+sq,best);
    for(int j=0;j<64&&t<te;j++){vec3 p=ro+rd*t;float d=mill?turbineDist(p-m.c,m.phase):boatDist(p,m,part);
     if(d<.03+.0006*t){
      vec2 k=vec2(1,-1)*.04;vec3 n,q=p-m.c;float pp;
      if(mill)n=normalize(k.xyy*turbineDist(q+k.xyy,m.phase)+k.yyx*turbineDist(q+k.yyx,m.phase)+k.yxy*turbineDist(q+k.yxy,m.phase)+k.xxx*turbineDist(q+k.xxx,m.phase));
      else n=normalize(k.xyy*boatDist(p+k.xyy,m,pp)+k.yyx*boatDist(p+k.yyx,m,pp)+k.yxy*boatDist(p+k.yxy,m,pp)+k.xxx*boatDist(p+k.xxx,m,pp));
      float ndl=dot(n,sun),tip=length(vec2(dot(q.xz,vec2(-WIND.y,WIND.x)),q.y-80.));vec3 alb,glow=vec3(0);
      if(mill){alb=dot(q.xz,WIND)<-4.5&&tip>34.?vec3(.7,.07,.05):vec3(.8,.8,.78);
       glow=weather.x*vec3(4.,.15,.08)*step(81.,q.y)*step(tip,2.2)*step(.5,fract(clock*.5+m.phase));} // a beacon blinks on the nacelle at night
      else if(part>1.5){alb=vec3(.9,.89,.85);ndl=abs(ndl);glow=alb*sunColor*.12;}                    // sailcloth is lit from either side
      else alb=part>.5?vec3(.2):q.y<.8?(r.y<.4?vec3(.06,.1,.22):r.y<.7?vec3(.5,.06,.05):vec3(.75)):vec3(.8,.78,.72);
      col=alb*(sunColor*max(ndl,0.)*cloudShade(p)+skyLight(n))+glow;best=t;break;}
     t+=d;}}}
  if(tn.x<tn.y){t0=tn.x;tn.x+=dt.x;ci.x+=st.x;}else{t0=tn.y;tn.y+=dt.y;ci.y+=st.y;}}
 return best;}

// ---------------------------------------------------------------- frame
float topHeight(vec2 l){vec4 A=mA(l),B=mB(l);Tree tr;float g=max(terrain(l,A,B.r,10.),0.);
 if(treeAt(l,A,B,g,0.,tr)&&length(tr.q)<tr.rad+1.5)g+=1.06*tr.h;
 if(A.b>.01||B.g>.3){Lot b;if(lot(l,A.b,b)&&all(lessThan(abs(b.q),b.hw+1.8)))g=max(g,b.base+b.top+b.tier+b.roof);}
 if(city.z>0.){vec2 cu=cityAt(l);if(cityHas(cu)&&cityWall(cu)<1.5)g=max(g,cityRoof(cu)+(ZINC?MANSARD:0.));
  float wd;float cv=cityChannel(l,wd);if(wd<1.&&city.w<1.5&&cityKerb(cu)<4.2)g=max(g,g+cv+2.2);} // over a bridge, not under it
 ivec2 ci=ivec2(floor(l/512.));vec4 r=hash4(ci+originK*8+ivec2(11,5));vec2 site=(vec2(ci)+.2+.6*r.zw)*512.,w=l-site;Mark m;
 if(dot(w,w)<9100.&&markAt(r,site,m)){ // towers, the sweep of their blades, and masts
  if(m.kind>1.5){vec2 b=l-m.c.xz;if(dot(b,b)<120.)g=max(g,22.);}
  else if(abs(dot(w,WIND)+5.5)<7.&&abs(dot(w,vec2(-WIND.y,WIND.x)))<42.)g=max(g,m.c.y+122.);
  else if(dot(w,w)<80.)g=max(g,m.c.y+85.);}
 return g;}
void main(){
 if(probe==1){ // collision probe: heights along the flight path, packed into two bytes
  ivec2 ic=ivec2(gl_FragCoord.xy);vec2 l=probeC;
  if(ic.y<8){float d=40.*(pow(1.045,float(ic.x))-1.),a=probeK*d; // samples fan out along the curve being flown
   vec2 f=vec2(probeP.z*cos(a)+probeP.w*sin(a),probeP.w*cos(a)-probeP.z*sin(a));
   l=probeP.xy+f*d+vec2(-f.y,f.x)*((float(ic.y)-3.5)/3.5*(5.+.12*d));}
  float v=clamp((topHeight(l)+200.)/2200.,0.,1.)*65535.,hi=floor(v/256.);
  outColor=vec4(hi/255.,floor(v-hi*256.)/255.,0.,1.);return;}
 TREEFAR=clamp(2.*zoom*res.y,900.,2400.); // a tree narrower than a pixel or two only twinkles: past that distance the forest is painted as one canopy
 vec2 uv=(2.*(gl_FragCoord.xy+jit)-res)/res.y;
 vec3 f=normalize(target-eye),r=normalize(cross(f,camUp)),d=normalize(f*zoom+r*uv.x+cross(r,f)*uv.y);
 mat3 inv=transpose(riderRot);vec3 ro=inv*(eye-riderPos),rl=inv*d,c;
 float id,depth=traceRider(ro,rl,id),far=6e4; // far: distance kept for reprojection, negative on the rider
 if(depth<1e8){far=-depth;c=shadeRider(ro+rl*depth,-rl,id,inv*sun,inv*vec3(0,1,0),shadow(riderPos,sun,length(riderPos-eye)));}
 else{
  float n=fract(hash(ivec2(gl_FragCoord.xy))+19.7771*(jit.x+.5)),tw=d.y<-1e-4?-eye.y/d.y:1e9; // n: a different place along each ray every frame
  vec2 h=march(eye,d,.6,min(FAR,tw),210,0.);gloom=damp=0.;
  if(h.y>.5||tw<FAR){vec2 sw=stormAt(eye.xz+d.xz*(h.y>.5?h.x:tw));gloom=sw.x;damp=sw.y;}
  bool wet=h.y<.5&&tw<FAR;Water wa;vec3 o=eye,dd=d; // on water, go on along the mirrored ray to what stands in it
  if(wet){o=eye+d*tw;wa=waterAt(o,d,tw);dd=wa.rf;h=march(o+vec3(0,.2,0),dd,2.,3000.,36,tw);}
  if(h.y>.5)c=shadeHit(wet?o+vec3(0,.2,0):o,dd,h,wet?tw:0.);
  if(wet){c=shadeWater(o,tw,wa,h.y>.5?fogged(c,dd,h.x):sky(dd,1.,true));depth=far=tw;}
  else if(h.y>.5)depth=far=h.x;
  c*=1.-.5*gloom;
  vec3 lc;float tm=min(depth,9000.),tl=landmarks(eye,d,tm,lc);
  if(tl<tm){c=lc;depth=far=tl;}
  c=c*(1.-smoke.a)+smoke.rgb;
  bool hit=depth<1e8;float rain,lit=shafts(eye,d,hit?depth:12000.,n,rain);
  if(!hit)c=sky(d,lit,false);
  if(flash>0.&&hit)c*=1.+(1.+6.*weather.x)*flash*exp(-dot(eye.xz+d.xz*depth-bolt.xy,eye.xz+d.xz*depth-bolt.xy)*4e-7); // the land lit for an instant
  if(weather.w>.01){ // ground mist, patchy and drifting
   float te=min(depth,4000.),g0=max(mA(eye.xz).r,0.);vec3 pe=eye+d*te;
   float tau=mist(d,te,g0,hit?max(mA(pe.xz).r,0.):g0)*(.15+1.7*smoothstep(.3,.75,windNoise(pe.xz,7,5,.012)));
   c=mix(c,(fog*.9+sunColor*(.1+.25*pow(max(dot(d,sun),0.),4.)))*(.55+.45*lit),1.-exp(-tau));}
  if(hit)c=mix(c,haze(d,lit),veil(d,depth));
  if(rain>0.){ // rain hangs under the storm in grey curtains; with the sun behind the eye, a rainbow stands in it
   float a=1.-exp(-rain*4e-4*(.75+.5*n3(vec3(atan(d.x,d.z)*70.+d.y*9.,2.5,.5))));
   c=mix(c,(fog*.27+zenith*.2)*(.36+.4*lit)*(1.-.6*weather.x)+.006*sunColor,a);
   if(rainbow>0.&&sun.y>.02&&weather.x<.3&&mA(eye.xz).a>.24){float u=(degrees(acos(clamp(-dot(d,sun),-1.,1.)))-39.4)/3.2; // violet on the inside at 40 degrees, red outside at 42
    if(u>-.4&&u<1.4){vec3 bow=clamp(1.6-3.4*abs(u-vec3(.85,.5,.15)),0.,1.);
     c+=bow*bow*sunColor*.16*rainbow*a*smoothstep(.1,.55,lit)*smoothstep(.02,.1,sun.y)*smoothstep(600.,2200.,min(depth,12000.));}}}
  if(flash>0.){ // the bolt: a crooked line from the cloud base to the ground
   float tb=dot(bolt.xy-eye.xz,d.xz)/max(dot(d.xz,d.xz),1e-5);vec3 p=eye+d*tb;
   if(tb>0.&&tb<depth+60.&&p.y<CB+150.){
    vec2 off=vec2(zig(p.y/85.,bolt.z),zig(p.y/85.,bolt.z+7.))*75.+vec2(zig(p.y/21.,bolt.z+3.),zig(p.y/21.,bolt.z+5.))*18.;
    float dist=abs(dot(p.xz-bolt.xy-off,normalize(vec2(-d.z,d.x)))),wd=max(.9,.0013*tb);
    c+=flash*vec3(.8,.86,1.)*(16.*smoothstep(1.8*wd,.5*wd,dist)+.5*exp(-dist/(16.+.008*tb)));}}
  float tc;vec4 cl=clouds(eye,d,min(depth,15000.),fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+19.7771*(jit.x+.5)),tc); // an ordered dither, which the blend over neighbours and frames evens out better than white noise
  if(cl.a>.002){c=c*(1.-cl.a)+mix(cl.rgb,haze(d,1.)*cl.a,veil(d,tc));if(cl.a>.6)far=tc;}}
 if(far>0.&&fuzzD<.05){ // hair tips stand out past the edge of the coat, longer where it is shaggy and when boost ruffles it
  float reach=(.016+.008*finish(fuzzId).y)*(1.+1.2*boost),tip=n3(fuzzQ*vec3(75.,75.,26.)+vec3(0.,0.,clock*(1.+3.*boost)));
  float a=clamp(1.5*tip-.2-fuzzD/reach,0.,1.);
  if(a>0.){vec3 lf=inv*sun,alb=pigment(fuzzId).rgb*1.3;
   c=mix(c,alb*(sunColor*.5+skyLight(vec3(0,1,0)))+sunColor*.05*pow(max(dot(rl,lf),0.),3.),.8*a);}}
 c+=plume(ro,rl,depth);
 if(direct>.5){ // no float buffers: tone the picture for the screen here
  c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);
  c=pow(clamp(c,0.,1.),vec3(.4545))*(1.-.04*dot(uv,uv))+(hash(ivec2(gl_FragCoord.xy))-.5)/255.;}
 outColor=vec4(min(c,vec3(60.)),far);}
`;

// Drawn over the finished picture, sharp and unblended: whatever the air carries past the camera
// (snow, rain, petals, pollen, leaves, sand, spray, fireflies) and the sparks and smoke the engine sheds.
// Specks live in world-anchored cells of 0.5 to 4 m, each shell of distance with its own cell size.
const MerlinWorldEffects = `
uniform float clock,boost,bend;      // bend: curvature of the path flown, which the exhaust trail follows
uniform vec3 sunColor,fog,sun;
uniform ivec2 originK;
uniform vec4 flurry,flurry2;         // how thick the air is with snow, rain, petals, motes · leaves, sand, spray, fireflies
uniform vec3 drift,streak;           // how far the specks have been carried · their travel past the camera during one exposure
uniform vec3 flock;                  // the height the birds keep, how many flocks are about (0 none), and how many are pale sea birds
vec4 rnd(ivec3 p){uint h=uint(p.x)*374761393u+uint(p.y)*668265263u+uint(p.z)*2246822519u;h=(h^(h>>13))*1274126177u;h^=h>>16;
 uvec4 v=h*uvec4(2654435761u,2246822519u,3266489917u,668265263u);v^=v>>15;v*=2246822519u;v^=v>>13;return vec4(v>>8)*5.9604645e-8;}
// Squared distance from the ray (o,d) to the segment a..a+e; t is how far along the ray they pass.
float nearSeg(vec3 o,vec3 d,vec3 a,vec3 e,out float t){
 vec3 w=a-o;float ed=dot(e,d),k=dot(e,e)-ed*ed;
 w+=e*(k>1e-8?clamp((dot(w,d)*ed-dot(w,e))/k,0.,1.):0.);t=dot(w,d);return dot(w,w)-t*t;}
vec3 effects(vec3 c,vec3 ro,vec3 rd,float depth){
 float far=abs(depth),thick=dot(flurry,vec4(1))+dot(flurry2,vec4(1)),pix=2./(zoom*res.y);
 vec3 L=fog*.75+sunColor*.2;L=pow(L/(L+.55),vec3(.4545)); // a white speck in this light, as it shows on screen
 if(thick>.002){
  vec4 e1=flurry/thick,e2=flurry2/thick;
  float c0=e1.x,c1=c0+e1.y,c2=c1+e1.z,c3=c2+e1.w,c4=c3+e2.x,c5=c4+e2.y,c6=c5+e2.z,sl=length(streak);
  ivec3 last=ivec3(1<<30);
  for(int j=0;j<4;j++){float s=.5*exp2(float(j));int n=8192>>j;
   float join=smoothstep(.3,.8,.4*s/max(sl,1e-4));if(join<=0.)continue; // the nearest specks cross the view too fast for their streaks to meet from frame to frame, and would only flash: leave them out
   vec3 e=streak*min(1.,.4*s/max(sl,1e-4));float across=sqrt(max(dot(e,e)-dot(e,rd)*dot(e,rd),0.));
   for(int i=0;i<4;i++){float d=s*(3.+(float(i)+.5));
    if(d>far+s)break;
    ivec3 id=ivec3(floor((ro+rd*d-drift)/s));
    if(all(equal(id,last)))continue;
    last=id;
    ivec3 gid=id+ivec3(originK.x*n,j*131,originK.y*n);vec4 r=rnd(gid);
    if(r.x>.8*min(thick,1.))continue;
    vec4 q=rnd(gid.yzx+ivec3(7,3,1));
    vec3 P=(vec3(id)+.33+.34*q.xyz)*s+drift+.08*s*vec3(sin(clock*(1.+2.*r.z)+40.*r.w),sin(clock*(.8+1.5*r.w)+30.*r.z),cos(clock*(1.2+2.*q.w)+20.*r.z));
    float u=r.y,tp,d2=nearSeg(ro,rd,P,u>=c6?.15*e:u>=c0&&u<c1?2.2*e:e,tp); // rain draws long lines; fireflies hang in the air as points of light
    if(tp<.6||tp>far)continue;
    float rad,a=1.,flick=.6+.4*sin(clock*(9.+14.*q.w)+50.*r.z);vec3 col;bool lamp=false;
    if(u<c0){rad=.013+.013*r.z;col=min(L*1.25,1.);}
    else if(u<c1){rad=.007;col=L*.9;a=.8;}
    else if(u<c2){rad=.014;col=L*mix(vec3(.95,.62,.72),vec3(.97,.95,.9),step(.5,r.z));a=flick;}
    else if(u<c3){rad=.007;col=L*vec3(1.,.96,.82);a=.35+.65*pow(max(dot(rd,sun),0.),6.);}
    else if(u<c4){rad=.022;col=L*mix(vec3(.28,.4,.1),vec3(.72,.45,.1),r.z);a=flick;}
    else if(u<c5){rad=.006;col=L*vec3(.86,.7,.47);a=.6;}
    else if(u<c6){rad=.009;col=L;a=.5;}
    else{rad=.022;col=vec3(.7,1.,.25);lamp=true;a=smoothstep(.2,1.,sin(clock*(1.5+2.*r.z)+40.*r.w));}
    float re=clamp(rad,.75*pix*tp,4.5*pix*tp); // never finer than a pixel, never a blot
    a*=join*exp(-d2/(re*re))*min(1.,rad*rad/(re*re))*(.45+1.1*re/(2.*re+across))*smoothstep(.6,1.4,tp)*smoothstep(2.6*s,3.6*s,tp)*(1.-smoothstep(6.*s,7.4*s,tp));
    c=lamp?c+col*a:u>=c0&&u<c1?c+(1.-c)*.6*a:mix(c,col,a);}}} // rain only ever brightens what is behind it
 if(flock.y>.01){ // birds, a flock to a 512 m cell at most, each wheeling in its own wide circle: skeins in a V, echelons in
  // one slanting line and loose swarms; big birds or small, dark or (over water) pale; each a pair of beating wings
  vec2 g=floor(ro.xz/512.-.5);
  for(int k=0;k<4;k++){ivec2 ci=ivec2(g)+ivec2(k&1,k>>1);ivec3 key=ivec3(ci.x+originK.x*8,977,ci.y+originK.y*8);vec4 r=rnd(key),r2=rnd(key+ivec3(0,5,0));
   if(r.w>flock.y)continue;
   float dir=r.x>.5?1.:-1.,R=90.+150.*r2.x,a=6.2831853*r.x+clock*dir*(11.+6.*r2.y)/R;vec2 nm=vec2(cos(a),sin(a)),tn=dir*vec2(-nm.y,nm.x);
   vec3 C=vec3((float(ci.x)+.5)*512.+R*nm.x+90.*(r2.z-.5),flock.x+70.*r.y,(float(ci.y)+.5)*512.+R*nm.y+90.*(r2.w-.5)),w=C-ro;float tc=dot(w,rd);
   if(tc<-45.||tc>far+45.||dot(w,w)-tc*tc>2000.)continue;
   float kind=fract(r.z*7.),size=kind<.72?.75+.6*r2.y:.5;int count=kind<.4?5+int(r.z*10.):kind<.72?4+int(r.z*6.):14;
   vec3 tint=L*(fract(r.x*13.)<flock.z?.8:.1);
   for(int i=0;i<14;i++){if(i>=count)break;
    vec4 h=rnd(ivec3(i,key.x,key.z));float rank=float((i+1)/2),side=float(i&1)*2.-1.,tp,tq;vec3 B;
    if(kind<.4)B=C-vec3(tn.x,0.,tn.y)*rank*3.4*size+vec3(nm.x,0.,nm.y)*side*rank*2.7*size;
    else if(kind<.72)B=C-vec3(tn.x,0.,tn.y)*float(i)*2.6*size+vec3(nm.x,0.,nm.y)*float(i)*1.9*size*dir;
    else B=C+(h.xyz-.5)*vec3(34.,12.,34.)+3.*vec3(sin(clock*.7+9.*h.w),sin(clock*.9+7.*h.x),cos(clock*.6+8.*h.y)); // each bird of a swarm wanders
    B.y+=.6*size*sin(clock*1.1+6.*h.x);
    float beat=sin(clock*(6.+2.*h.y)/size+20.*h.z);
    if(kind<.72)beat=mix(.3,beat,smoothstep(-.3,.3,sin(clock*.5+9.*h.w))); // big birds glide between bouts of flapping, wings held a little raised
    vec3 wing=vec3(nm.x*1.15,.55*beat,nm.y*1.15)*size;
    float d2=nearSeg(ro,rd,B,wing,tp),e2=nearSeg(ro,rd,B,vec3(-wing.x,wing.y,-wing.z),tq);
    if(e2<d2){d2=e2;tp=tq;}
    float re=max(.11*size,.9*pix*tp);
    if(tp>1.&&tp<far)c=mix(c,tint,exp(-d2/(re*re))*min(1.,.0121*size*size/(re*re)+.3)*smoothstep(1.,3.,tp));}}}
 // the engine's trail, laid out behind the rocket in its own frame
 mat3 inv=transpose(mrot);vec3 o=inv*(ro-mpos),dr=inv*rd;float tt,len=30.+50.*boost,R=3.5+abs(bend)*len*len;
 if(nearSeg(o,dr,vec3(0.,0.,-1.6),vec3(0.,0.,-len),tt)<R*R&&tt>0.){
  for(int i=0;i<10;i++){float ph=clock*.8+float(i)*.1,u=fract(ph);vec4 h=rnd(ivec3(i,31,int(floor(ph)))); // puffs of smoke, swelling as they fall behind
   float a=2.+u*(26.+50.*boost),S=.25+1.5*u+.3*h.w;
   vec3 w=vec3((h.x-.5)*2.*u+bend*a*a,(h.y-.5)*1.4*u+.9*u*u,-1.6-a)-o;float t2=dot(w,dr),d2=dot(w,w)-t2*t2;
   if(t2>2.)c=mix(c,L*.9,.22*smoothstep(2.,6.,t2)*smoothstep(0.,.12,u)*pow(1.-u,1.5)*exp(-d2/(.55*S*S))*clamp((far-t2+S)/(2.*S),0.,1.));}
  for(int i=0;i<12;i++){float ph=clock*1.6+float(i)/12.,u=fract(ph);vec4 h=rnd(ivec3(i,7,int(floor(ph))));  // sparks
   float a=u*(9.+13.*h.x)*(1.+1.6*boost),t2;
   float d2=nearSeg(o,dr,vec3((h.y-.5)*1.5*u+bend*a*a,(h.z-.5)*1.5*u-1.5*u*u,-1.6-a),vec3(0.,0.,-(.1+.5*boost)*(1.-.6*u)),t2);
   float re=max(.009,.8*pix*t2);
   if(t2>.3&&t2<far)c+=vec3(1.,.55,.16)*(1.1+boost)*(1.-u)*(1.-u)*exp(-d2/(re*re))*min(1.,.0001/(re*re)+.2);}}
 return c;}
`;
