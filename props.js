// Props: the things that are models rather than marched solids (balloons, the blimp, birds, treats, bridges, towers
// and the landmarks of the invented world). Each is a mesh built here from a few turned, tapered and swept shapes,
// in metres, y up, standing on y=0; engine.js draws them into the marched picture and lets them cast shadows.
// A vertex colour carries a material in its fourth byte (MAT); tintA and tintB let one mesh wear many colours.
const MerlinProps = (() => {
  const MAT = {plain: 0, gloss: 1, lamp: 2, beacon: 3, tintA: 4, tintB: 5, windows: 6, masonry: 7, treat: 8, wing: 9, clothA: 10, clothB: 11, flame: 12, glass: 13, rock: 14, tiles: 15, copper: 16, steel: 17};

  // ---- the shaders. engine.js supplies the camera, the placement (at, turn) and sunlight(), the shadow map's answer.
  const vertex = `uniform float clock;out vec3 q,N,P,tint;flat out int mat;
vec3 place(){vec3 p=pos;mat=int(col.a*255.+.5);if(mat==9)p.y+=abs(p.x)*(.12+.75*sin(phase-.5*abs(p.x)));q=p;N=turn*nrm;tint=col.rgb*col.rgb;return P=at+turn*p;}
`;
  const fragment = `in vec3 q,N,P,tint;flat in int mat;
uniform sampler2D cur;uniform vec3 eye,sun,sunColor,fog,zenith,tintA,tintB;uniform vec4 weather;uniform float clock,phase,stormy,flash;uniform vec3 bolt;uniform ivec2 originK;
float hash(ivec2 p){uint h=uint(p.x)*374761393u+uint(p.y)*668265263u;h=(h^(h>>13))*1274126177u;return float((h^(h>>16))>>8)*5.9604645e-8;}
float wn(vec2 l,int n){vec2 x=l*(float(n)/4096.),fl=floor(x),f=x-fl;ivec2 i=ivec2(fl)+originK*n;vec2 u=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(hash(i),hash(i+ivec2(1,0)),u.x),mix(hash(i+ivec2(0,1)),hash(i+ivec2(1,1)),u.x),u.y);}
float grain(vec2 x){vec2 fl=floor(x),f=x-fl;ivec2 i=ivec2(fl);vec2 u=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+ivec2(1,0)),u.x),mix(hash(i+ivec2(0,1)),hash(i+ivec2(1,1)),u.x),u.y);}
// the clouds' shade, the haze and the sky's own light, as the world shader has them
float shade(){vec2 l=P.xz+sun.xz*(max(740.-P.y,0.)/max(sun.y,.12))-clock*10.*vec2(.8944272,.4472136);float w1=wn(l,1),f=.32*w1+.3*wn(l,3)+.065-mix(.7,.26,weather.y)+.5*stormy*smoothstep(.6,.78,w1);
 return f<-.25?1.:1.-.75*smoothstep(0.,.6,clamp((f+.25*wn(l,7))*5.,0.,1.));}
vec3 haze(vec3 d){float s=max(dot(d,sun),0.);return mix(fog,zenith*1.3+.01,1.-exp(-6.*max(d.y,0.)))+sunColor*(.03*pow(s,5.)+.16*pow(s,40.));}
void main(){vec3 v=P-eye;float t=length(v),was=texelFetch(cur,ivec2(gl_FragCoord.xy),0).a;
 if(t>abs(was)*1.0015+.25)discard;
 vec3 d=v/t,n=normalize(N);if(dot(n,d)>0.)n=-n;
 float night=weather.x,fine=smoothstep(900.,200.,t),gloss=0.,through=0.;vec3 c=tint,glow=vec3(0);
 if(mat==4||mat==10||mat==14)c*=tintA;else if(mat==5||mat==11)c*=tintB;
 vec3 an=abs(n);float along=an.x>an.z?q.z:q.x;
 float g=grain(q.xz*.9+q.y*vec2(.7,.31))*.6+grain(q.xz*3.7+q.y*vec2(2.9,3.3))*.4;
 if(mat==1)gloss=.5;
 else if(mat==2){glow=night*vec3(1.,.68,.32)*3.;}
 else if(mat==3)glow=(night*.9+.1)*vec3(5.,.2,.1)*step(.5,fract(clock*.5));
 else if(mat==6||mat==13){ // walls of windows: masonry piers with dark glass between, or glass throughout
  vec2 w=vec2(along/(mat==6?2.6:3.2),q.y/3.9),i=floor(w),f=w-i;float pane=an.y>.6?0.:mat==6?smoothstep(.2,.26,f.x)*smoothstep(.8,.74,f.x)*smoothstep(.16,.22,f.y)*smoothstep(.9,.84,f.y):smoothstep(.02,.05,f.x)*smoothstep(.98,.95,f.x)*smoothstep(.06,.1,f.y);
  float far=smoothstep(300.,900.,t);pane=an.y>.6?0.:mix(pane,mat==6?.36:.85,far);
  float on=mix(step(hash(ivec2(i)+ivec2(an.x>an.z?91:7,31)),.42),.42,far);
  vec3 r=reflect(d,n);vec3 mirror=haze(normalize(vec3(r.x,abs(r.y)+.02,r.z)))*(.12+.88*pow(1.-max(dot(-d,n),0.),4.))*(mat==6?.7:1.25)+vec3(.01,.014,.018)+sunColor*.7*pow(max(dot(r,sun),0.),180.);
  c*=.86+.28*g;glow=pane*(mirror+night*on*vec3(1.,.72,.4)*1.2);c*=1.-pane;}
 else if(mat==7){c*=.72+.5*g;float row=floor(q.y/1.1);vec2 b=vec2(along/2.2+.5*mod(row,2.),q.y/1.1);vec2 f=abs(fract(b)-.5);c*=1.-.32*fine*max(smoothstep(.45,.49,f.x),smoothstep(.42,.48,f.y))*step(an.y,.6);c*=.9+.2*hash(ivec2(floor(b))+3);}
 else if(mat==8){c*=.85+.3*g;gloss=.12;glow=c*(1.7+.7*sin(clock*4.+phase))+vec3(.1,.05,0.);}
 else if(mat==9){c=tintA*tint;through=.35;}
 else if(mat==10||mat==11){float seam=smoothstep(.0,.05,abs(fract(atan(q.z,q.x)*3.8197186+.5)-.5));c*=.75+.25*seam;gloss=.12;through=.55;
  glow=c*night*vec3(1.,.55,.2)*(.35+1.5*pow(max(sin(clock*.9+phase*5.),0.),6.))*smoothstep(26.,6.,q.y);}
 else if(mat==12){glow=vec3(6.,2.6,.7)*(.1+pow(max(sin(clock*.9+phase*5.),0.),6.))*(.8+.2*sin(clock*37.));c=vec3(0);}
 else if(mat==14){float s=grain(vec2(q.y*.55+2.*g,3.));c*=(.55+.6*g)*(.7+.6*s);n=normalize(n+.35*(vec3(grain(q.yz*1.3),grain(q.zx*1.3),grain(q.xy*1.3))-.5));}
 else if(mat==15){c*=(.8+.3*g)*(1.-.4*fine*smoothstep(.3,.5,abs(fract(along/.7)-.5)))*(1.-.35*fine*smoothstep(.4,.5,abs(fract(length(q.xz)*.9)-.5)));gloss=.1;}
 else if(mat==16){c*=.75+.45*g;c=mix(c,c*vec3(.6,.75,.7),smoothstep(.55,.9,grain(q.xz*.7+q.y*vec2(.05,.12))));}
 else if(mat==17){c*=.9+.15*g;gloss=.2;}
 float ndl=dot(n,sun),lit=shade()*sunlight(P+n*(.35+.002*t)),up=.35+.35*n.y;
 vec3 sky=mix(fog,zenith,up)*(.5+.25*n.y),bounce=sunColor*max(sun.y,0.)*vec3(.09,.085,.06)*(.5-.5*n.y);
 vec3 o_=c*(sunColor*(max(ndl,0.)+through*max(-ndl,0.))*lit+sky+bounce)+glow;
 if(gloss>0.){vec3 r=reflect(d,n);float f=pow(1.-max(dot(-d,n),0.),5.);o_+=gloss*(sunColor*lit*pow(max(dot(r,sun),0.),60.)*1.2+haze(normalize(vec3(r.x,abs(r.y),r.z)))*(.05+.7*f));}
 if(flash>0.)o_*=1.+(1.+6.*night)*flash*exp(-dot(P.xz-bolt.xy,P.xz-bolt.xy)*4e-7);
 float b=.0016,k=weather.z*exp(-b*eye.y),a=abs(d.y)<1e-4?k*t:k*(1.-exp(-b*d.y*t))/(b*d.y);
 o=vec4(min(mix(o_,haze(d),max(1.-exp(-a),smoothstep(11520.,16000.,t))),vec3(60.)),min(t,6e4));}`;

  // ---- building meshes
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function model(build) {
    const out = [], solids = [];
    let move = p => p, aim = n => n;                                      // where the next shapes go
    const m = {
      solids,
      // everything inside f is turned by yaw (about y), then tipped by pitch (about x), then moved
      at(x, y, z, f, yaw = 0, pitch = 0, size = 1) {
        const [mv, am] = [move, aim], cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        const turn = ([a, b, c]) => { const b2 = b * cp - c * sp, c2 = b * sp + c * cp; return [a * cy + c2 * sy, b2, -a * sy + c2 * cy]; };
        move = p => { const r = turn(p); return mv([r[0] * size + x, r[1] * size + y, r[2] * size + z]); }; aim = n => am(turn(n));
        f(); move = mv; aim = am;
      },
      tri(a, b, c, col, mat = 0, na, nb, nc) {
        const n = na ? null : unit(cross(sub(b, a), sub(c, a)));
        [[a, na], [b, nb], [c, nc]].forEach(([p, k]) => out.push(move(p), aim(k || n), col, mat));
      },
      quad(a, b, c, d, col, mat, na, nb, nc, nd) { m.tri(a, b, c, col, mat, na, nb, nc); m.tri(a, c, d, col, mat, na, nc, nd); },
      // a box, or with top (scale of its upper face) a tapering one; y is its underside
      box(x, y, z, w, h, d, col, mat, top = 1, topz = top) {
        const p = (i, j, k) => [x + i * w / 2 * (j ? top : 1), y + j * h, z + k * d / 2 * (j ? topz : 1)];
        m.quad(p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1), col, mat); m.quad(p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1), col, mat);
        m.quad(p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1), col, mat); m.quad(p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1), col, mat);
        m.quad(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), col, mat); m.quad(p(-1, 0, -1), p(1, 0, -1), p(1, 0, 1), p(-1, 0, 1), col, mat);
      },
      // a shape turned on the y axis: rows of [radius, height]; paint(side, row) gives [colour, material]
      lathe(rows, sides, paint, sharp = false) {
        const pt = (r, i) => { const a = i / sides * 2 * Math.PI; return [r[0] * Math.cos(a), r[1], r[0] * Math.sin(a)]; };
        for (let j = 0; j + 1 < rows.length; j++) {
          const [a, b] = [rows[j], rows[j + 1]], slope = k => { const p = rows[Math.max(0, k - 1)], q = rows[Math.min(rows.length - 1, k + 1)]; return unit([q[1] - p[1], p[0] - q[0], 0]); };
          const flat = unit([b[1] - a[1], a[0] - b[0], 0]), s0 = sharp ? flat : slope(j), s1 = sharp ? flat : slope(j + 1);
          for (let i = 0; i < sides; i++) {
            const [col, mat] = typeof paint === 'function' ? paint(i, j) : paint, nn = (s, i) => { const g = i / sides * 2 * Math.PI; return [s[0] * Math.cos(g), s[1], s[0] * Math.sin(g)]; };
            m.quad(pt(a, i), pt(b, i), pt(b, i + 1), pt(a, i + 1), col, mat, nn(s0, i), nn(s1, i), nn(s1, i + 1), nn(s0, i + 1));
          }
        }
      },
      tower(x, y, z, r0, r1, h, col, mat, sides = 14) { m.at(x, y, z, () => m.lathe([[r0, 0], [r1, h], [0, h]], sides, [col, mat], true)); },
      ball(x, y, z, rx, ry, rz, col, mat, n = 12) {
        const p = (i, j) => { const a = i / n * 2 * Math.PI, b = (j / (n / 2) - .5) * Math.PI; return [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]; };
        const s = v => [x + v[0] * rx, y + v[1] * ry, z + v[2] * rz], nn = v => unit([v[0] / rx, v[1] / ry, v[2] / rz]);
        for (let j = 0; j < n / 2; j++) for (let i = 0; i < n; i++) { const q = [p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j)]; m.quad(...q.map(s), col, mat, ...q.map(nn)); }
      },
      // a round bar from a to b
      bar(a, b, r0, r1, col, mat, sides = 6) {
        const f = unit(sub(b, a)), u = unit(cross(f, Math.abs(f[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), v = cross(f, u);
        const n = i => { const g = i / sides * 2 * Math.PI; return u.map((x, k) => x * Math.cos(g) + v[k] * Math.sin(g)); }, p = (o, r, i) => o.map((x, k) => x + n(i)[k] * r);
        for (let i = 0; i < sides; i++) m.quad(p(a, r0, i), p(b, r1, i), p(b, r1, i + 1), p(a, r0, i + 1), col, mat, n(i), n(i), n(i + 1), n(i + 1));
      },
      sweep(points, r, col, mat, sides = 6) { for (let i = 0; i + 1 < points.length; i++) m.bar(points[i], points[i + 1], typeof r === 'function' ? r(i) : r, typeof r === 'function' ? r(i + 1) : r, col, mat, sides); },
      // what the rocket is kept clear of: boxes, given by their middle and half their size
      solid(x, y, z, hx, hy, hz) { solids.push([x, y, z, hx, hy, hz]); }
    };
    const extra = build(m) || {};
    const count = out.length / 4, data = new ArrayBuffer(count * 20), f = new Float32Array(data), i8 = new Int8Array(data), u8 = new Uint8Array(data);
    let radius = 0;
    for (let i = 0; i < count; i++) {
      const [p, n, c, mat] = [out[4 * i], unit(out[4 * i + 1]), out[4 * i + 2], out[4 * i + 3]];
      f.set(p, 5 * i); n.forEach((v, k) => { i8[20 * i + 12 + k] = Math.round(127 * v); });
      c.forEach((v, k) => { u8[20 * i + 16 + k] = Math.round(255 * Math.sqrt(Math.min(1, v))); }); u8[20 * i + 19] = mat;
      radius = Math.max(radius, Math.hypot(...p));
    }
    return {data, count, radius, solids, ...extra};
  }

  // ---- the models
  const WHITE = [.8, .78, .74], STONE = [.5, .46, .38], GREY = [.36, .35, .34], DARK = [.06, .06, .065], WOOD = [.22, .13, .07], ROOF = [.32, .1, .06], GOLD = [.8, .55, .14], IRON = [.12, .12, .13], RED = [.52, .06, .04];
  const ONE = [1, 1, 1], K = MAT;
  const FONT = {G: '01110100011000010111100011000101110', O: '01110100011000110001100011000101110', D: '11110100011000110001100011000111110', B: '11110100011000111110100011000111110', Y: '10001100010101000100001000010000100', ' ': '0'.repeat(35)};

  // Balloons: an envelope 19 m across over a basket; its cloth is dyed in tintA and tintB, after one of three patterns.
  const balloon = pattern => () => model(m => {
    const rows = [[1.6, 5.2], [2.6, 7], [4.6, 9.8], [6.8, 13], [8.6, 16.4], [9.5, 19.6], [9.4, 22.6], [8.3, 25.6], [6.2, 28], [3.4, 29.6], [0, 30.2]];
    m.lathe(rows, 24, (i, j) => [ONE, pattern(i, j) ? K.clothA : K.clothB]);
    m.box(0, 0, 0, 2.1, 1.35, 2.1, [.36, .2, .09], K.plain); m.box(0, 1.35, 0, 2.3, .18, 2.3, [.2, .1, .05], K.plain);
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) m.bar([x, 1.4, z], [1.15 * x, 5.4, 1.15 * z], .05, .05, DARK, K.plain, 4);
    m.box(0, 3, 0, .7, .4, .7, IRON, K.steel); m.at(0, 3.4, 0, () => m.lathe([[.22, 0], [.34, .7], [0, 2.4]], 8, [ONE, K.flame]));
    m.ball(-.4, 1.9, .2, .26, .32, .26, [.45, .28, .2], K.plain, 8); m.ball(.45, 1.85, -.3, .26, .3, .26, [.6, .4, .3], K.plain, 8);
    m.solid(0, 19, 0, 9, 11, 9); m.solid(0, 3, 0, 1.6, 3.5, 1.6);
  });
  // The blimp, 64 m from nose to tail, with something nice to say on each side.
  const blimp = () => model(m => {
    const R = z => 8.6 * Math.sqrt(Math.max(0, 1 - (z / 32) ** 2)) * (z < 0 ? 1 - .18 * (z / 32) ** 2 : 1), rows = Array.from({length: 23}, (_, i) => -32 * Math.cos(i / 22 * Math.PI));
    m.at(0, 0, 0, () => m.lathe(rows.map(z => [R(z), z]), 28, (i, j) => [ONE, j < 2 || j > 19 || i % 14 === 6 || i % 14 === 7 ? K.tintB : K.tintA]), 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) m.at(0, 0, 0, () => {
      const a = i * Math.PI / 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a), p = (r, z, w) => [c * r - s * w, s * r + c * w, z];
      for (const w of [.18, -.18]) m.quad(p(3, -22, w), p(9.6, -26, w), p(9.6, -32.5, w), p(2, -31, w), ONE, K.tintB);
    });
    m.box(0, -11.2, 3, 2.6, 2.6, 9, WHITE, K.gloss); m.box(0, -10.2, 3, 2.7, .9, 8, [.03, .04, .05], K.gloss);
    for (const s of [1, -1]) {
      m.at(s * 3.2, -9.4, 0, () => { m.ball(0, 0, 0, .7, .7, 1.6, IRON, K.gloss, 10); });
      // letters laid on the hull: each lit cell of the font is a small tile standing just off the cloth
      const text = 'GOOD BOY', cell = .72;
      [...text].forEach((ch, k) => { for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (FONT[ch][r * 5 + c] === '1') {
        const at = (u, v) => { const z = -s * ((k * 6 + u) - text.length * 3 + .5) * cell, y = (3.5 - v) * cell * 1.15, x = Math.sqrt(Math.max(0, R(z) ** 2 - y * y)) + .12; return [s * x, y, z]; };
        m.quad(at(c, r + 1), at(c + 1, r + 1), at(c + 1, r), at(c, r), ONE, K.tintB, [s, 0, 0], [s, 0, 0], [s, 0, 0], [s, 0, 0]);
      } });
    }
    m.solid(0, -1, 0, 8, 9.5, 31);
  });
  const treat = () => model(m => {
    const c = [.78, .46, .16];
    m.bar([-1, 0, 0], [1, 0, 0], .36, .36, c, K.treat, 10);
    for (const x of [-1, 1]) for (const y of [-.42, .42]) m.ball(x * 1.12, y, 0, .5, .5, .4, c, K.treat, 10);
  });
  const bird = () => model(m => {
    m.ball(0, 0, 0, .16, .15, .55, ONE, K.wing, 8);
    for (const s of [1, -1]) { const a = [0, .05, .22], b = [0, .05, -.22], c = [s * .75, .05, .16], d = [s * .7, .05, -.2], e = [s * 1.45, .05, -.12]; m.quad(a, b, d, c, ONE, K.wing); m.tri(c, d, e, [.45, .45, .45], K.wing); }
    m.tri([-.18, 0, -.85], [.18, 0, -.85], [0, 0, -.4], ONE, K.wing);
  });
  const lighthouse = () => model(m => {
    m.at(0, -8, 0, () => m.lathe([[13, 0], [11, 8], [9.5, 9.6], [0, 9.6]], 18, [GREY, K.rock], true));
    const bands = [0, 8, 16, 24, 32, 40], r = y => 5.4 - y * .056;
    m.at(0, 1.5, 0, () => m.lathe(bands.map(y => [r(y), y]), 22, (i, j) => [j % 2 ? RED : WHITE, K.gloss]));
    m.tower(0, 41.5, 0, 4.7, 4.7, .7, DARK, K.steel, 22); m.tower(0, 42.2, 0, 2.5, 2.5, 4, [1, .85, .5], K.lamp, 12);
    for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); m.bar([4.4 * c, 42.2, 4.4 * s], [4.4 * c, 43.5, 4.4 * s], .06, .06, DARK, 0, 4); }
    m.at(0, 43.5, 0, () => m.lathe([[4.5, -.06], [4.5, .06]], 22, [DARK, 0]));
    m.at(0, 46.2, 0, () => m.lathe([[3.1, 0], [2.2, 1.6], [.3, 3], [.12, 5], [0, 5.2]], 14, [RED, K.gloss]));
    m.box(11, 0, 3, 9, 4.4, 7, WHITE, K.plain); m.at(11, 4.4, 3, () => m.lathe([[6.6, 0], [0, 3.6]], 4, [ROOF, K.tiles], true), Math.PI / 4);
    m.solid(0, 24, 0, 5.5, 26, 5.5); m.solid(11, 4, 3, 5.5, 5, 4.5);
    return {beam: 44.2};
  });
  const crenel = (m, x, y, z, r, col) => { for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * Math.PI; m.at(x + r * Math.cos(a), y, z + r * Math.sin(a), () => m.box(0, 0, 0, 1.5, 1.7, 1, col, K.masonry), Math.PI / 2 - a); } };
  const castle = () => model(m => {
    const c = STONE, corners = [[42, 34], [-42, 34], [42, -34], [-42, -34]];
    m.box(0, -14, 0, 104, 15, 88, GREY, K.rock, .92);
    for (const [x, z] of corners) {
      m.tower(x, 0, z, 7.4, 6.8, 30, c, K.masonry, 18); m.tower(x, 30, z, 7.8, 7.8, 2.4, c, K.masonry, 18);
      m.at(x, 32.4, z, () => m.lathe([[7.6, 0], [3.6, 9], [0, 18]], 18, [ROOF, K.tiles])); m.bar([x, 50, z], [x, 56, z], .1, .1, DARK, 0, 4); m.tri([x, 55.6, z], [x, 53, z], [x + 4.2, 54.3, z + .5], RED, K.plain);
      for (let i = 0; i < 4; i++) m.at(x, 18, z, () => m.box(0, 0, 7, .9, 2.8, .5, [1, .75, .4], K.lamp), i * Math.PI / 2 + .4);
      m.solid(x, 24, z, 7.6, 28, 7.6);
    }
    for (const s of [1, -1]) {
      m.box(0, 0, s * 34, 72, 17, 4.4, c, K.masonry); m.box(s * 42, 0, 0, 4.4, 17, 56, c, K.masonry);
      for (let i = -11; i <= 11; i++) m.box(i * 3.1, 17, s * 35.4, 1.7, 1.7, 1, c, K.masonry);
      for (let i = -8; i <= 8; i++) m.box(s * 43.4, 17, i * 3.1, 1, 1.7, 1.7, c, K.masonry);
      m.solid(0, 9, s * 34, 36, 10, 3); m.solid(s * 42, 9, 0, 3, 10, 28);
      m.tower(s * 7.5, 0, 38, 4.4, 4.2, 25, c, K.masonry, 14); crenel(m, s * 7.5, 25, 38, 3.9, c);
    }
    m.box(0, 0, 36.6, 7, 9, 1, [.05, .035, .025], K.plain);
    m.box(0, 0, -8, 32, 34, 26, c, K.masonry); for (const s of [1, -1]) for (let i = -2; i <= 2; i++) m.box(i * 5.6, 20, -8 + s * 13, 1.8, 5, .3, [1, .75, .4], K.lamp);
    m.at(0, 34, -8, () => { const p = (x, z) => [x * 16.6, 0, z * 13.6], a = [-9, 13, 0], b = [9, 13, 0]; m.quad(p(-1, 1), p(1, 1), b, a, ROOF, K.tiles); m.quad(p(1, -1), p(-1, -1), a, b, ROOF, K.tiles); m.tri(p(1, 1), p(1, -1), b, ROOF, K.tiles); m.tri(p(-1, -1), p(-1, 1), a, ROOF, K.tiles); });
    m.tower(11, 0, -18, 6.2, 5.8, 58, c, K.masonry, 18); m.tower(11, 58, -18, 7, 7, 3, c, K.masonry, 18); m.at(11, 61, -18, () => m.lathe([[7, 0], [3, 12], [0, 25]], 18, [ROOF, K.tiles]));
    m.bar([11, 86, -18], [11, 93, -18], .12, .12, DARK, 0, 4); m.tri([11, 92.6, -18], [11, 89, -18], [17, 90.8, -17], GOLD, K.plain);
    m.solid(0, 24, -8, 17, 25, 14); m.solid(11, 45, -18, 7, 46, 7);
  });
  const roofs = (m, w, y, over, rise, col) => { const e = w / 2 + over, k = w / 2 * .62, p = (r, h, i) => { const a = (i + .5) * Math.PI / 2; return [Math.SQRT2 * r * Math.cos(a), h, Math.SQRT2 * r * Math.sin(a)]; };
    for (let i = 0; i < 4; i++) { m.quad(p(e, y + .9, i + 1), p(e, y + .9, i), p(e * .72, y + .55 * rise - .3, i), p(e * .72, y + .55 * rise - .3, i + 1), col, K.tiles); m.quad(p(e * .72, y + .55 * rise - .3, i + 1), p(e * .72, y + .55 * rise - .3, i), p(k, y + rise, i), p(k, y + rise, i + 1), col, K.tiles); }
    m.box(0, y, 0, 2 * e - 1.6, .7, 2 * e - 1.6, [.3, .05, .03], K.plain); };
  const pagoda = () => model(m => {
    m.box(0, -8, 0, 26, 9.5, 26, GREY, K.masonry, .94); let y = 1.5;
    for (let i = 0; i < 5; i++) {
      const w = 14.5 - 1.9 * i, h = 6.2 - .4 * i;
      m.box(0, y, 0, w, h, w, [.5, .07, .04], K.plain);
      for (const s of [1, -1]) for (const u of [-.28, 0, .28]) { m.box(u * w, y + 1.2, s * w / 2, w * .17, h - 2.4, .3, [1, .8, .5], K.lamp); m.box(s * w / 2, y + 1.2, u * w, .3, h - 2.4, w * .17, [1, .8, .5], K.lamp); }
      roofs(m, w, y + h, 3.4, 3.4, [.09, .13, .14]); y += h + 3.2;
    }
    m.bar([0, y, 0], [0, y + 13, 0], .32, .12, GOLD, K.gloss, 8); for (let i = 0; i < 6; i++) m.at(0, y + 2 + 1.4 * i, 0, () => m.lathe([[.3, 0], [1.2 - .12 * i, .2], [.3, .4]], 10, [GOLD, K.gloss]));
    m.solid(0, 22, 0, 9.5, 25, 9.5); m.solid(0, 54, 0, 3, 9, 3);
  });
  const torii = () => model(m => {
    const c = [.62, .1, .03];
    for (const s of [1, -1]) { m.bar([s * 15, -12, 0], [s * 13.6, 34, 0], 2, 1.6, c, K.gloss, 14); for (const z of [6, -6]) { m.bar([s * 15, -12, z], [s * 14.6, 17, z], 1, .85, c, K.gloss, 10); } m.box(s * 14.6, 12, 0, 1.1, 1.5, 15, c, K.gloss); m.tower(s * 15, -12, 0, 3, 2.7, 14, DARK, K.gloss, 14); m.solid(s * 14.5, 12, 0, 2.6, 26, 7); }
    m.box(0, 24, 0, 34, 2.4, 1.8, c, K.gloss); m.box(0, 26.4, 0, 2, 7.6, 1.2, DARK, K.plain);
    const top = i => [i * 5.4, 34 + .06 * i * i, 0];
    for (let i = -4; i < 4; i++) for (const [dy, h, d, k] of [[0, 2.6, 3, c], [2.6, 1, 4.4, DARK]]) { const a = top(i), b = top(i + 1), p = (q, y, z) => [q[0], q[1] + dy + y, z * d / 2];
      for (const z of [1, -1]) m.quad(p(a, 0, z), p(b, 0, z), p(b, h, z), p(a, h, z), k, K.gloss); m.quad(p(a, h, 1), p(b, h, 1), p(b, h, -1), p(a, h, -1), k, K.gloss); m.quad(p(a, 0, -1), p(b, 0, -1), p(b, 0, 1), p(a, 0, 1), k, K.gloss); }
    m.solid(0, 31, 0, 22, 8, 2.4);
    return {gate: [0, 11, 0, 12, 13, 5]};
  });
  // A ring of standing stones, some still carrying their lintels.
  const stones = () => model(m => {
    const col = [.42, .41, .38];
    const slab = (r, a, w, h, d, y = 0, lean = 0) => m.at(r * Math.sin(a), y, r * Math.cos(a), () => m.box(0, y ? 0 : -4, 0, w, y ? h : h + 4, d, col, K.rock, .86, .8), a, lean);
    for (let i = 0; i < 18; i++) { const a = i / 18 * 2 * Math.PI, wob = Math.sin(i * 7.3); if (i === 5 || i === 12) continue;
      slab(38, a, 5.4, 15 + wob, 3.2, 0, .03 * wob); m.solid(38 * Math.sin(a), 7, 38 * Math.cos(a), 3, 9, 3); if (i % 3 !== 2 && i !== 4 && i !== 11) slab(38, a + Math.PI / 18, 13.4, 2.6, 3.4, 14.8 + .5 * wob); }
    for (let i = 0; i < 5; i++) { const a = (i - 2) * .75; for (const s of [-.14, .14]) { slab(20, a + s, 5, 21, 3.4); m.solid(20 * Math.sin(a + s), 10, 20 * Math.cos(a + s), 3, 13, 3); } slab(20, a, 11.6, 3, 3.8, 20.6); }
    m.box(0, -.6, 0, 7, 1.8, 3.4, col, K.rock);
    return {gate: [0, 14, 0, 17, 14, 17]};
  });
  // A span of natural rock, big enough to fly through. Its stone is tintA: red in the desert, blue-white in the snow.
  const arch = () => model(m => {
    const N = 26, S = 14, at = i => { const u = i / N * Math.PI; return [-Math.cos(u) * 56, -14 + Math.sin(u) ** .8 * 84, 5 * Math.sin(3 * u)]; }, rnd = (i, j) => .5 + .5 * Math.sin(i * 12.9 + (j % S) * 78.2 + 3 * Math.sin(i * 4.1 + (j % S) * 2.3));
    const ring = (i, j) => { const c = at(i), n = unit(sub(at(Math.min(N, i + 1)), at(Math.max(0, i - 1)))), up = unit(cross([0, 0, 1], n)), g = j / S * 2 * Math.PI, thick = 10.5 + 9 * Math.abs(Math.cos(i / N * Math.PI)) ** 2, r = thick * (.8 + .32 * rnd(i, j)); return c.map((v, k) => v + up[k] * Math.cos(g) * r * .85 + [0, 0, 1][k] * Math.sin(g) * r * 1.1); };
    for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) m.quad(ring(i, j), ring(i + 1, j), ring(i + 1, j + 1), ring(i, j + 1), ONE, K.rock + 0);
    for (const [x, z, r, h] of [[-74, 14, 11, 26], [72, -16, 13, 34], [84, 10, 8, 18]]) { m.at(x, -8, z, () => m.lathe([[r * 1.3, 0], [r, h * .4], [r * .8, h * .8], [r * .5, h], [0, h + 2]], 11, [ONE, K.rock], true)); m.solid(x, h / 2 - 6, z, r, h / 2 + 2, r); }
    m.solid(-57, 20, 0, 17, 40, 15); m.solid(57, 20, 0, 17, 40, 15); m.solid(0, 72, 0, 44, 11, 13);
    return {gate: [0, 26, 0, 30, 30, 12], tinted: true};
  });
  const pyramids = () => model(m => {
    const c = [.62, .47, .28];
    for (const [x, z, s] of [[0, 0, 1], [-150, 110, .82], [-250, 210, .46]]) { m.box(x, -12, z, 196 * s, 118 * s + 12, 196 * s, c, K.masonry, .02);
      for (let k = 0; k < 9; k++) m.solid(x, (k + .5) * 11.8 * s, z, 98 * s * (1 - k / 9), 6 * s, 98 * s * (1 - k / 9)); }
    m.at(150, 0, 60, () => { m.box(0, -3, -4, 17, 12, 46, c, K.rock, .8, .95); m.box(-6, -3, 26, 5, 7, 22, c, K.rock); m.box(6, -3, 26, 5, 7, 22, c, K.rock); m.box(0, 6, 15, 12, 7, 11, c, K.rock, .9); m.ball(0, 17, 17, 5.4, 6.4, 5.4, c, K.rock, 14); m.at(0, 12, 15.6, () => m.lathe([[8.2, 0], [7.4, 7], [4.8, 11.4], [0, 12]], 12, [c, K.rock], true)); m.solid(0, 10, 4, 10, 15, 26); });
  });
  const lone = f => () => model(m => { const c = [.62, .47, .28]; f(m, c); });
  const pyramid = lone((m, c) => { m.box(0, -16, 0, 200, 142, 200, c, K.masonry, .015); m.box(0, 110, 0, 23, 15, 23, [.7, .62, .48], K.plain, .02); for (let k = 0; k < 9; k++) m.solid(0, (k + .5) * 13.6, 0, 100 * (1 - k / 9), 7, 100 * (1 - k / 9)); });
  const sphinx = lone((m, c) => m.at(0, 0, -6, () => { m.box(0, -3, -4, 17, 12, 46, c, K.rock, .8, .95); m.box(-6, -3, 26, 5, 7, 22, c, K.rock); m.box(6, -3, 26, 5, 7, 22, c, K.rock); m.box(0, 6, 15, 12, 7, 11, c, K.rock, .9); m.ball(0, 17, 17, 5.4, 6.4, 5.4, c, K.rock, 14); m.at(0, 12, 15.6, () => m.lathe([[8.2, 0], [7.4, 7], [4.8, 11.4], [0, 12]], 12, [c, K.rock], true)); m.solid(0, 10, -2, 10, 15, 26); }));
  // Rufus himself, sitting, 60 m of him, on a plinth somebody clearly thought he deserved.
  const statue = () => model(m => {
    const g = [.56, .34, .05], b = (x, y, z, rx, ry, rz) => m.ball(x, y, z, rx, ry, rz, g, K.gloss, 18), both = f => { f(1); f(-1); };
    m.box(0, -10, 0, 44, 16, 50, GREY, K.masonry, .92); m.box(0, 6, 0, 36, 8, 42, STONE, K.masonry, .95);
    m.at(0, 14, 0, () => {
      b(0, 12, -6, 11, 13, 11); b(0, 22, 0, 9, 12, 9); b(0, 30, 3.4, 7, 7, 7);
      both(s => { b(s * 9, 6, -2, 5.4, 6.5, 9); b(s * 8.5, 1.8, 7, 3.4, 2, 5); m.bar([s * 4.8, 22, 6], [s * 5, 1.5, 11], 3.2, 2.6, g, K.gloss, 14); b(s * 5, 1.6, 12.6, 3, 1.9, 4); });
      b(0, 39, 5.4, 8.4, 8, 8.2); b(0, 36.4, 13.4, 4.6, 3.8, 5.4); both(s => { b(s * 2.2, 35.4, 14.6, 3, 2.6, 3.6); b(s * 8.4, 36, 3, 2.4, 7, 4.4); b(s * 3.6, 43, 11.2, 2.5, 1.2, 1.7); m.ball(s * 3.8, 40.4, 12.2, 1.6, 1.7, 1.2, DARK, K.gloss, 12); });
      m.ball(0, 38.2, 18.4, 1.9, 1.5, 1.3, DARK, K.gloss, 12); b(0, 46, 4.4, 3, 2.4, 3); m.ball(0, 31.6, 15.6, 1.7, .6, 3, [.7, .2, .22], K.gloss, 10);
      m.sweep([[0, 6, -16], [2, 7, -22], [4, 12, -25], [4, 18, -24]], i => 2.6 - .3 * i, g, K.gloss, 10); m.at(0, 29.5, 3.2, () => m.lathe([[8, 0], [8.4, 1.2], [8, 2.4]], 20, [RED, K.gloss]));
      m.ball(0, 27.4, 10.6, 1.6, 1.9, .6, GOLD, K.gloss, 10);
    });
    m.solid(0, 2, 0, 20, 14, 23); m.solid(0, 32, 0, 13, 20, 16); m.solid(0, 54, 8, 10, 10, 13);
  });
  const windmill = () => model(m => {
    m.at(0, -4, 0, () => m.lathe([[8.6, 0], [7.4, 9], [5, 27], [0, 27]], 8, [WHITE, K.masonry], true)); m.at(0, 12, 0, () => m.lathe([[9.6, 0], [9.6, .6], [6, .6]], 16, [WOOD, 0], true));
    m.at(0, 23, 0, () => m.lathe([[5.4, 0], [4.4, 3.6], [0, 6]], 12, [[.1, .16, .13], K.tiles])); m.bar([0, 25, 0], [0, 25, 7.4], .5, .4, WOOD, 0, 8);
    m.box(0, 0, 7.6, 2.2, 4, .8, [.05, .1, .07], 0); for (const a of [.9, -.9, 2.6]) m.at(0, 15.5, 0, () => m.box(0, 0, 5.9, 1.4, 2, .6, [1, .8, .5], K.lamp), a);
    m.solid(0, 14, 0, 8.5, 17, 8.5);
    return {hub: [0, 25, 7.6]};
  });
  const sails = () => model(m => { for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), p = (r, w, z = 0) => [c * r - s * w, s * r + c * w, z]; m.bar(p(0, 0), p(17, 0), .3, .18, WOOD, 0, 5); m.quad(p(3.4, .2, .1), p(16.6, .2, .1), p(16.6, 3.2, .5), p(3.4, 3.2, .5), WHITE, K.plain); for (let k = 0; k < 8; k++) m.bar(p(3.4 + 1.88 * k, .1, .2), p(3.4 + 1.88 * k, 3.3, .6), .08, .08, WOOD, 0, 3); m.bar(p(3.4, 3.2, .5), p(16.6, 3.2, .5), .09, .09, WOOD, 0, 3); } });

  // A suspension bridge along z, its middle over the origin and y=0 the water: o.span between the towers, o.side beyond
  // each, o.tower and o.deck above the water, o.ramp of approach viaduct at each end coming down to o.foot.
  const suspension = o => () => model(m => {
    const {span, side, tower: H, deck: D, width: W, color: c, sag = .9, style = 'steel', ramp = 300, foot = 12, truss = 7} = o, half = span / 2, mat = K.steel, low = D + truss + (style === 'stone' ? 6 : 3);
    const cable = z => { const a = Math.abs(z); return a < half ? low + (H - low) * (a / half) ** 2 : H - (H - D - truss) * (a - half) / side * (2 - sag + (sag - 1) * (a - half) / side); }, end = half + side, rail = W / 2;
    // the deck: a roadway over an open truss
    m.box(0, D + truss - 1.2, 0, W, 1.2, 2 * end, [.09, .09, .1], K.plain); m.box(0, D, 0, W, .5, 2 * end, c, mat);
    for (const s of [1, -1]) {
      m.box(s * rail, D, 0, .7, .9, 2 * end, c, mat); m.box(s * rail, D + truss - .6, 0, .8, 1.5, 2 * end, c, mat);
      const step = truss * 1.7, n = Math.round(2 * end / step); for (let i = 0; i < n; i++) { const a = -end + 2 * end * i / n, b = a + 2 * end / n; m.bar([s * rail, D, a], [s * rail, D + truss, (a + b) / 2], .28, .28, c, mat, 4); m.bar([s * rail, D + truss, (a + b) / 2], [s * rail, D, b], .28, .28, c, mat, 4); }
      const pts = []; for (let i = 0; i <= 72; i++) { const z = -end + 2 * end * i / 72; pts.push([s * rail, cable(z), z]); } for (const z of [-half, half]) pts.push([s * rail, H, z]); pts.sort((a, b) => a[2] - b[2]); m.sweep(pts, .5, style === 'stone' ? [.4, .38, .34] : c, mat, 6);
      const gap = span > 900 ? 18 : 14; for (let z = -end + gap; z < end; z += gap) if (Math.abs(Math.abs(z) - half) > 5) m.bar([s * rail, D + truss, z], [s * rail, cable(z), z], .13, .13, c, mat, 3);
      if (style === 'stone') for (const t of [-half, half]) for (const dir of [-1, 1]) for (let k = 1; k <= 7; k++) m.bar([s * rail, H - 2, t], [s * rail, D + truss, t + dir * k * 17], .1, .1, [.4, .38, .34], mat, 3);
      // the approaches step down on piers
      for (const e of [1, -1]) { const pz = i => e * (end + ramp * i / 6), py = i => D + (foot - D) * (i / 6) ** 1.1; for (let i = 0; i < 6; i++) { m.quad([rail, py(i) + truss, pz(i)], [-rail, py(i) + truss, pz(i)], [-rail, py(i + 1) + truss, pz(i + 1)], [rail, py(i + 1) + truss, pz(i + 1)], [.1, .1, .11], K.plain);
        m.quad([s * rail, py(i) + truss * .35, pz(i)], [s * rail, py(i + 1) + truss * .35, pz(i + 1)], [s * rail, py(i + 1) + truss + 1, pz(i + 1)], [s * rail, py(i) + truss + 1, pz(i)], c, mat); if (i) m.box(s * rail * .8, -14, pz(i), 3.4, py(i) + truss * .5 + 14, 4.6, STONE, K.masonry); } }
    }
    for (const t of [-half, half]) {
      if (style === 'stone') { // two pointed arches in a wall of granite
        const L = [.46, .4, .31], x = W / 2 + 3.4; m.box(0, -14, t, W + 13, D + truss + 13.5, 17, L, K.masonry, .95);
        for (const [px, w] of [[-x, 6.6], [0, 5.6], [x, 6.6]]) { m.box(px, D + truss, t, w, H - D - truss - 4, 13.4, L, K.masonry, .96); }
        const top = H - 9.5, r = x / 2 - 3.1; for (const s of [1, -1]) for (let k = 0; k < 8; k++) { const y = top - 14 + 14 * (k / 8), y2 = top - 14 + 14 * ((k + 1) / 8), w = r * (1 - (k / 8) ** 1.7), w2 = r * (1 - ((k + 1) / 8) ** 1.7); for (const e of [1, -1]) for (const z of [6.4, -6.4]) m.quad([s * x / 2 + e * w, y, t + z], [s * x / 2 + e * (r + .6), y, t + z], [s * x / 2 + e * (r + .6), y2, t + z], [s * x / 2 + e * w2, y2, t + z], L, K.masonry); for (const e of [1, -1]) m.quad([s * x / 2 + e * w, y, t + 6.4], [s * x / 2 + e * w, y, t - 6.4], [s * x / 2 + e * w2, y2, t - 6.4], [s * x / 2 + e * w2, y2, t + 6.4], L, K.masonry); }
        m.box(0, top, t, 2 * x + 6.6, 5.5, 13.4, L, K.masonry); m.box(0, H - 4, t, 2 * x + 9, 4, 16, L, K.masonry);
        for (const px of [-x, 0, x]) m.solid(px, H / 2 - 5, t, 3.6, H / 2 + 5, 8);
      } else { // two shafts that step in as they climb, tied by portals over the road and crossed braces under it
        const x = rail + 2.2, w0 = H > 200 ? 9.5 : 6, steps = [[-14, D + truss], [D + truss, .52 * H], [.52 * H, .72 * H], [.72 * H, .88 * H], [.88 * H, H]];
        for (const s of [1, -1]) { steps.forEach(([a, b], i) => m.box(s * x, a, t, w0 * (.72 - .06 * i), b - a, w0 * (1.5 - .15 * i), c, mat)); m.solid(s * x, H / 2 - 5, t, w0 * .4, H / 2 + 8, w0 * .8); }
        for (const y of [.52, .72, .88, .985]) { m.box(0, y * H - 6, t, 2 * x, 6.5, w0 * .85, c, mat); m.solid(0, y * H - 3, t, x, 4, 4); }
        for (let y = 6; y + 22 < D; y += 24) for (const s of [1, -1]) m.bar([-x * s, y, t], [x * s, y + 22, t], 1, 1, c, mat, 4);
        m.box(0, -14, t, W + 26, 18, w0 * 3.4, [.42, .4, .36], K.masonry, .9); m.at(0, H, t, () => { for (const s of [1, -1]) m.ball(s * x, 1, 0, 1, 1, 1, RED, K.beacon, 8); });
      }
      for (const s of [1]) for (const e of [1, -1]) m.box(0, -14, Math.sign(t) * end, W + 6, D + 13 + truss * .4, 15, STONE, K.masonry);
    }
    for (let k = -4; k <= 4; k++) m.solid(0, D + truss / 2, k * end / 4.5, W / 2 + 1, truss / 2 + 1, end / 9 + 1);
    return {gate: [0, D / 2, 0, W, D / 2, half - 16], over: [0, D + truss + 24, 0, W, 22, half]};
  });
  // The Queensboro: a cantilever truss on four towers.
  const cantilever = () => model(m => {
    const c = [.42, .37, .29], W = 26, D = 38, T = [-426, -66, 126, 426], end = 566, top = z => { let y = 0; for (const t of T) y = Math.max(y, 66 - .32 * Math.abs(z - t)); return D + 14 + Math.max(y, 0); };
    m.box(0, D, 0, W, 1.4, 2 * end, [.1, .1, .11], K.plain); m.box(0, D + 8, 0, W, .8, 2 * end, c, K.steel);
    for (const s of [1, -1]) { const n = 74, z = i => -end + 2 * end * i / n; m.box(s * W / 2, D - 1, 0, 1, 1.6, 2 * end, c, K.steel);
      for (let i = 0; i < n; i++) { m.bar([s * W / 2, top(z(i)), z(i)], [s * W / 2, top(z(i + 1)), z(i + 1)], .6, .6, c, K.steel, 5); m.bar([s * W / 2, D, z(i)], [s * W / 2, top(z(i)), z(i)], .3, .3, c, K.steel, 4); m.bar(i % 2 ? [s * W / 2, D, z(i)] : [s * W / 2, top(z(i)), z(i)], i % 2 ? [s * W / 2, top(z(i + 1)), z(i + 1)] : [s * W / 2, D, z(i + 1)], .34, .34, c, K.steel, 4); }
      for (const t of T) { m.box(s * W / 2, D, t, 3, 74, 5, c, K.steel, .7); m.bar([s * W / 2, D + 74, t], [s * W / 2, D + 92, t], .9, .1, c, K.steel, 6); m.solid(s * W / 2, D + 40, t, 3, 48, 5); } }
    for (const t of T) { m.box(0, -14, t, W + 8, D + 13.5, 14, STONE, K.masonry, .94); m.box(0, D + 66, t, W, 4, 3, c, K.steel); }
    for (let k = -5; k <= 5; k++) m.solid(0, D + 8, k * 103, W / 2 + 1, 10, 53);
    return {gate: [0, 18, -246, W, 18, 166], over: [0, D + 40, 0, W, 60, 520]};
  });

  const empire = () => model(m => {
    const c = [.55, .5, .42], b = (y, w, d, h) => { m.box(0, y, 0, w, h, d, c, K.windows); m.box(0, y + h, 0, w - .6, .5, d - .6, GREY, 0); m.solid(0, y + h / 2, 0, w / 2, h / 2, d / 2); };
    b(-4, 129, 57, 29); b(25, 96, 50, 55); b(80, 78, 46, 24); b(104, 63, 41, 216); m.box(0, 104, 0, 50, 198, 43.6, c, K.windows); m.box(0, 104, 0, 65.4, 186, 27, c, K.windows);
    m.box(0, 320, 0, 38, 10, 30, c, K.windows); m.box(0, 330, 0, 20, 12, 20, [.6, .6, .6], K.windows);
    m.at(0, 342, 0, () => m.lathe([[7.4, 0], [6.6, 26], [5.4, 32], [3, 38], [1.4, 41], [1.1, 60], [.7, 78], [.2, 101], [0, 101]], 16, (i, j) => j < 2 ? [[1, .9, .7], K.lamp] : [[.5, .5, .52], K.steel]));
    m.ball(0, 443, 0, 1, 1, 1, RED, K.beacon, 8); m.solid(0, 390, 0, 8, 56, 8);
  });
  const chrysler = () => model(m => {
    const c = [.62, .6, .56], b = (y, w, d, h) => { m.box(0, y, 0, w, h, d, c, K.windows); m.solid(0, y + h / 2, 0, w / 2, h / 2, d / 2); };
    b(-4, 61, 61, 62); b(58, 50, 50, 40); b(98, 33, 33, 142); m.box(0, 98, 0, 37, 110, 20, c, K.windows); m.box(0, 98, 0, 20, 110, 37, c, K.windows);
    const s = [.75, .77, .8]; let y = 240; // the crown: tiers of steel arches, each narrower, with lit triangles in them
    for (let i = 0; i < 7; i++) { const r = 16.4 * (1 - i / 7.6) ** .85, h = 7.4 - .2 * i; m.box(0, y, 0, 2 * r, h, 2 * r, s, K.gloss, .84);
      for (let q = 0; q < 4; q++) m.at(0, y, 0, () => { const N = 12, a = k => [Math.cos(k / N * Math.PI) * r * .94, Math.sin(k / N * Math.PI) * r * .95, r + .15 - .1 * r * Math.sin(k / N * Math.PI)]; for (let k = 0; k < N; k++) { m.tri([0, 0, r + .1], a(k), a(k + 1), s, K.gloss); if (k % 2 && r > 4) { const p = a(k), q2 = a(k + 1), f = (v, u) => [v[0] * u, v[1] * u, v[2] + .3]; m.tri(f(p, .72), f(q2, .72), f(a(k + .5), .95), [1, .85, .55], K.lamp); } } }, q * Math.PI / 2); y += h; }
    m.bar([0, y - 4, 0], [0, 319, 0], 2.2, .1, s, K.gloss, 8); m.solid(0, 268, 0, 13, 34, 13); m.solid(0, 305, 0, 3, 16, 3);
  });
  const freedom = () => model(m => {
    const c = [.3, .36, .4], w = 31, top = 417, p = (i, y) => { const a = (i + .5) * Math.PI / 2; return [w * Math.SQRT2 * Math.cos(a), y, w * Math.SQRT2 * Math.sin(a)]; }, u = i => { const a = i * Math.PI / 2; return [w * Math.cos(a), top, w * Math.sin(a)]; };
    m.box(0, -4, 0, 62, 61, 62, c, K.glass); for (let i = 0; i < 4; i++) { m.tri(p(i - 1, 57), p(i, 57), u(i), c, K.glass); m.tri(p(i, 57), u(i + 1), u(i), c, K.glass); } m.quad(u(0), u(3), u(2), u(1), GREY, 0);
    m.at(0, 417, 0, () => m.lathe([[17, 0], [17, 3], [16, 3]], 24, [[.7, .7, .7], K.steel], true)); m.bar([0, 417, 0], [0, 541, 0], 2.4, .3, [.7, .7, .72], K.steel, 8); m.ball(0, 541, 0, 1.2, 1.2, 1.2, RED, K.beacon, 8);
    m.solid(0, 205, 0, 31, 212, 31); m.solid(0, 480, 0, 4, 64, 4);
  });
  const liberty = () => model(m => {
    const g = [.25, .46, .38], s = STONE, C = K.copper;
    for (let i = 0; i < 11; i++) { const a = i / 11 * 2 * Math.PI; m.at(0, -3, 0, () => m.box(0, 0, 26, 25, 13, 22, s, K.masonry, .9), a); } m.at(0, -3, 0, () => m.lathe([[38, 0], [36, 13], [0, 13]], 11, [s, K.masonry], true));
    m.box(0, 10, 0, 27, 6, 27, s, K.masonry, .9); m.box(0, 16, 0, 20, 27, 20, s, K.masonry, .82); m.box(0, 43, 0, 19, 4, 19, s, K.masonry);
    m.at(0, 47, 0, () => { // the robe falls in folds; tablet in the left arm, torch in the right
      const fold = (r, y, k) => { const n = 40, pts = []; for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI, w = 1 + k * Math.sin(a * 11 + y * .16) * (.6 + .4 * Math.sin(a * 3)); pts.push([r * w * Math.cos(a), y, r * .86 * w * Math.sin(a)]); } return pts; };
      const rows = [[6.6, 0, .07], [5.9, 6, .08], [5.2, 14, .08], [4.7, 20, .06], [4.4, 24, .05], [4.5, 28, .03], [3.9, 31, .02], [1.6, 33, 0]].map(v => fold(...v)); for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < 40; i++) m.quad(rows[j][i + 1], rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], g, C);
      m.ball(0, 36, .3, 2, 2.7, 2.2, g, C, 14); m.ball(0, 36.6, -.8, 2.3, 2.4, 2.1, g, C, 12); m.at(0, 37.8, 0, () => m.lathe([[2.5, 0], [2.7, 1], [2.3, 1]], 14, [g, C], true));
      for (let i = -3; i <= 3; i++) { const a = i * .42; m.bar([2.2 * Math.sin(a), 38.6, 1.6 * Math.cos(a) * .6], [6.2 * Math.sin(a), 38.6 + 4.6 * Math.cos(a), 1.4], .3, .04, g, C, 5); }
      m.bar([-3.4, 30, 0], [-5.4, 36, .6], 1.7, 1.3, g, C, 10); m.bar([-5.4, 36, .6], [-5.7, 43.4, 1], 1.2, .8, g, C, 10); m.at(-5.7, 43.4, 1, () => m.lathe([[.5, 0], [.9, 1.4], [1.7, 2], [1.7, 2.7], [.8, 2.7]], 12, [g, C], true)); m.at(-5.7, 45.9, 1, () => m.lathe([[.7, 0], [1.1, .9], [.5, 2.1], [0, 3]], 10, [GOLD, K.treat]));
      m.bar([3.6, 30, .4], [5.2, 24.6, 2.2], 1.6, 1.3, g, C, 10); m.bar([5.2, 24.6, 2.2], [3.4, 25.4, 5], 1.2, .9, g, C, 8); m.at(4.8, 23.6, 4.2, () => m.box(0, 0, 0, 3.6, 7, .9, g, C), .5, -.2);
    });
    m.solid(0, 4, 0, 38, 8, 38); m.solid(0, 28, 0, 11, 20, 11); m.solid(0, 66, 0, 7, 21, 7); m.solid(-5.6, 86, 1, 2.6, 9, 2.6);
  });
  const redeemer = () => model(m => {
    const c = [.62, .61, .57], C = K.rock; m.box(0, -10, 0, 16, 11, 16, GREY, K.masonry, .9); m.box(0, 1, 0, 8, 8, 8, [.3, .29, .28], K.masonry, .85);
    const fold = (rx, rz, y) => { const n = 30, p = []; for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI, w = 1 + .07 * Math.sin(a * 9); p.push([rx * w * Math.cos(a), y, rz * w * Math.sin(a)]); } return p; };
    const rows = [[4.2, 3.6, 9], [3.5, 3, 15], [3.2, 2.6, 22], [3.4, 2.6, 28], [3.6, 2.2, 31.5], [1.4, 1.4, 34]].map(v => fold(...v)); for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < 30; i++) m.quad(rows[j][i + 1], rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], c, C);
    m.ball(0, 36, .3, 1.5, 2, 1.7, c, C, 12); m.ball(0, 36, -.5, 1.8, 2, 1.5, c, C, 12); for (const s of [1, -1]) { m.bar([s * 2, 31, 0], [s * 12, 31.2, 0], 1.6, 1.15, c, C, 10); m.bar([s * 12, 31.2, 0], [s * 14.4, 31.2, .1], .6, .4, c, C, 8); for (let k = 0; k < 5; k++) { const x = s * (3.4 + 1.8 * k); for (const z of [.5, -.5]) m.quad([x, 31, z], [x + s * 1.8, 31, z], [x + s * 1.8, 26.4 + .5 * k + .5, z], [x, 26 + .5 * k, z], c, C); } }
    m.solid(0, 18, 0, 5, 20, 5); m.solid(0, 30.5, 0, 15, 3, 2);
  });
  // Sugarloaf: a bare granite dome, steep to the sea, green at the foot and along the crown, with the cable car's station on top.
  const sugarloaf = () => model(m => {
    const N = 40, rows = [[0, 1.5], [40, 1.28], [90, 1.1], [150, .98], [215, .86], [275, .72], [325, .55], [362, .36], [385, .17], [394, 0]], p = (i, j) => { const a = i / N * 2 * Math.PI, [y, r] = rows[j], w = 1 + .05 * Math.sin(3 * a + y * .011) + .035 * Math.sin(7 * a + 1.7) + .02 * Math.sin(13 * a + y * .03); return [r * w * 185 * Math.cos(a) - .11 * y, y - 14, r * w * 140 * Math.sin(a)]; };
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < N; i++) { const v = Math.sin(i * 2.7 + j * 5.1) * .5 + .5, green = j === 0 || j === 1 && v > .35 || j > 6 && v > .3; m.quad(p(i + 1, j), p(i, j), p(i, j + 1), p(i + 1, j + 1), green ? [.05 + .02 * v, .1 + .03 * v, .03] : [.2 + .05 * v, .17 + .04 * v, .145 + .03 * v], K.rock); }
    m.box(-42, 376, 0, 34, 7, 18, WHITE, K.plain); m.box(-42, 383, 0, 38, 1.2, 22, GREY, K.plain);
    m.solid(-5, 50, 0, 205, 70, 155); m.solid(-15, 160, 0, 175, 60, 132); m.solid(-28, 265, 0, 140, 60, 106); m.solid(-40, 350, 0, 88, 42, 66);
  });
  const watchtower = () => model(m => { const c = [.42, .3, .2]; m.at(0, -8, 0, () => m.lathe([[7.4, 0], [6.4, 12], [5.6, 28], [5.9, 30], [5.9, 31.6], [0, 31.6]], 20, [c, K.masonry], true)); m.at(-12, -8, 0, () => m.lathe([[10, 0], [9.6, 13], [0, 13.4]], 18, [c, K.masonry], true)); for (let i = 0; i < 7; i++) m.at(0, 16 + (i % 2) * 2, 0, () => m.box(0, 0, 5.9, 1.2, 1.7, .5, [1, .75, .4], K.lamp), i * .9); m.solid(0, 10, 0, 7, 15, 7); m.solid(-12, 2, 0, 10, 6, 10); });
  const church = () => model(m => { // a stave church: dark tarred timber, roof over roof over roof
    const c = [.13, .07, .035], r = [.08, .06, .05], ridge = (y, w, d, h) => { const p = (x, z) => [x * w / 2, y, z * d / 2], a = [0, y + h, d / 2], b = [0, y + h, -d / 2]; m.quad(p(1, 1), p(1, -1), b, a, r, K.tiles); m.quad(p(-1, -1), p(-1, 1), a, b, r, K.tiles); m.tri(p(-1, 1), p(1, 1), a, c, 0); m.tri(p(1, -1), p(-1, -1), b, c, 0); };
    m.box(0, -6, 0, 17, 6.6, 23, GREY, K.masonry); m.box(0, 0, 0, 13, 6, 19, c, 0); ridge(6, 18, 23, 6); m.box(0, 9, 0, 7.6, 8, 14, c, 0); ridge(16.5, 10.6, 17, 8.4); m.box(0, 22, 0, 4.4, 6, 4.4, c, 0); ridge(28, 6.4, 6.4, 5); m.box(0, 32, 0, 2.4, 3, 2.4, c, 0); m.at(0, 35, 0, () => m.lathe([[2.4, 0], [.5, 5], [0, 12]], 4, [r, K.tiles], true), Math.PI / 4);
    for (const z of [8.5, -8.5]) m.bar([0, 24.4, z], [0, 27.4, z + Math.sign(z) * 2.2], .25, .1, c, 0, 4); for (const s of [1, -1]) for (const z of [-5, 0, 5]) m.box(s * 3.8, 12.4, z, .3, 2, 1.4, [1, .75, .4], K.lamp); m.solid(0, 12, 0, 8.5, 14, 11); m.solid(0, 36, 0, 3, 11, 3);
  });
  const longship = () => model(m => {
    const c = [.24, .13, .06], N = 16, hull = i => { const u = i / N * 2 - 1, w = 4.2 * (1 - u * u) ** .6 + .15, y = 1.2 + 5 * Math.abs(u) ** 3.4; return {z: u * 19, w, y}; };
    for (let i = 0; i < N; i++) { const a = hull(i), b = hull(i + 1); for (const s of [1, -1]) { m.quad([s * a.w, a.y + 1.6, a.z], [s * a.w * .7, a.y * .5 - .8, a.z], [s * b.w * .7, b.y * .5 - .8, b.z], [s * b.w, b.y + 1.6, b.z], c, 0); m.quad([s * a.w * .7, a.y * .5 - .8, a.z], [0, a.y * .5 - 1.8, a.z], [0, b.y * .5 - 1.8, b.z], [s * b.w * .7, b.y * .5 - .8, b.z], c, 0); if (i > 2 && i < N - 3) m.at(s * (a.w + .25), a.y + 1.3, a.z, () => m.ball(0, 0, 0, .25, 1, 1, i % 2 ? RED : GOLD, 0, 10)); } m.quad([a.w * .9, a.y + .4, a.z], [-a.w * .9, a.y + .4, a.z], [-b.w * .9, b.y + .4, b.z], [b.w * .9, b.y + .4, b.z], WOOD, 0); }
    m.sweep([[0, 6, 19], [0, 9, 21], [0, 11.6, 20.6], [0, 12.4, 22.4]], i => .7 - .1 * i, c, 0, 8); m.sweep([[0, 6, -19], [0, 9.6, -20.6], [0, 11.6, -19]], i => .6 - .12 * i, c, 0, 8);
    m.bar([0, 0, 0], [0, 19, 0], .4, .25, WOOD, 0, 8); m.bar([-7.4, 17.6, .3], [7.4, 17.6, .3], .22, .22, WOOD, 0, 6);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) { const p = (u, v) => [-7 + 1.75 * u, 17.4 - 2.4 * v, .5 + 2.4 * Math.sin(v / 5 * Math.PI) * (1 - ((u - 4) / 5) ** 2)]; m.quad(p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j), i % 2 ? WHITE : RED, K.plain); }
    m.solid(0, 8, 0, 6, 10, 20);
  });
  const coit = () => model(m => { m.box(0, -6, 0, 17, 14, 17, WHITE, K.plain); m.at(0, 8, 0, () => m.lathe([[5.6, 0], [5.2, 42], [5.6, 42.5], [5.6, 53], [4.6, 53], [4.6, 56], [0, 56]], 20, [[.7, .68, .62], K.plain], true)); for (let i = 0; i < 10; i++) m.at(0, 52, 0, () => m.box(0, 0, 5.2, 1.6, 6, 1, [.06, .06, .07], 0), i * Math.PI / 5); m.solid(0, 28, 0, 6.5, 36, 6.5); });
  const palace = () => model(m => { // the rotunda of the Palace of Fine Arts, and the curve of columns behind it
    const c = [.6, .42, .28], D = [.5, .26, .16]; for (let i = 0; i < 8; i++) m.at(0, 0, 0, () => { m.box(0, -4, 17, 8, 30, 6, c, K.masonry); for (const s of [1, -1]) m.bar([s * 5, -2, 20.6], [s * 5, 22, 20.6], 1.1, 1, c, 0, 10); }, (i + .5) * Math.PI / 4);
    m.at(0, 24, 0, () => m.lathe([[22, 0], [22.6, 4], [19.5, 4.4], [19, 11], [20, 11.6]], 8, [c, K.masonry], true), Math.PI / 8); m.at(0, 35.4, 0, () => m.lathe([[18, 0], [16.6, 6], [12.6, 11], [6.6, 14], [0, 15]], 28, [D, 0]));
    for (let i = -7; i <= 7; i++) if (Math.abs(i) > 1) { const a = i * .17, R = 62; for (const k of [0, 7]) m.at(-(R + k) * Math.sin(a), -3, 40 - (R + k) * Math.cos(a), () => { m.bar([0, 0, 0], [0, 18, 0], 1.1, 1, c, 0, 10); }); m.at(-(R + 3.5) * Math.sin(a), 15, 40 - (R + 3.5) * Math.cos(a), () => m.box(0, 0, 0, 12, 3, 10, c, K.masonry), a); }
    m.solid(0, 39, 0, 21, 13, 21); for (let i = 0; i < 8; i++) { const a = (i + .5) * Math.PI / 4; m.solid(19 * Math.sin(a), 11, 19 * Math.cos(a), 5, 14, 5); }
  });

  const ORANGE = [.56, .1, .04], SILVER = [.42, .45, .48], BLUE = [.2, .3, .42];
  const models = {
    gores: balloon(i => i % 4 < 2), bands: balloon((i, j) => j % 4 < 2), swirl: balloon((i, j) => (i + 2 * j) % 8 < 4), blimp, treat, bird, lighthouse, castle, pagoda, torii, stones, arch, pyramids, statue, windmill, sails,
    golden: suspension({span: 1280, side: 343, tower: 227, deck: 66, width: 27, color: ORANGE, truss: 7.6, ramp: 260, foot: 45}),
    bay: suspension({span: 704, side: 353, tower: 158, deck: 60, width: 24, color: SILVER, truss: 9, ramp: 30, foot: 58}),
    brooklyn: suspension({span: 486, side: 284, tower: 84, deck: 39, width: 26, color: [.46, .38, .28], truss: 5, style: 'stone', ramp: 330, foot: 4}),
    manhattan: suspension({span: 448, side: 221, tower: 98, deck: 40, width: 36, color: BLUE, truss: 7.5, ramp: 440, foot: 4}),
    williamsburg: suspension({span: 488, side: 181, tower: 102, deck: 40, width: 36, color: [.4, .38, .36], truss: 11, ramp: 440, foot: 2}),
    pyramid, sphinx, cantilever, empire, chrysler, freedom, liberty, redeemer, sugarloaf, watchtower, church, longship, coit, palace
  };
  const made = new Map();
  return {MAT, vertex, fragment, names: Object.keys(models), build(name) { if (!made.has(name)) made.set(name, models[name]()); return made.get(name); }};
})();
