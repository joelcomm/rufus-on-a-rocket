// Merlin 3D · signed-distance scene compiler and WebGL 2 renderer.
// Extended for Rufus on a Rocket: organic primitives, smooth blends, live (animated) placements,
// material finishes, custom world shaders, data textures, asynchronous GPU probes and a temporal
// pipeline (jittered samples blended over time, motion blur, GPU frame timing), and triangle meshes
// drawn into the ray-marched picture, which cast shadows on it.
const Merlin = (() => {
  // A string is passed through as a live GLSL expression, e.g. 'sin(clock*9.)*.2'.
  const number = value => {
    if (typeof value === 'string') return '(' + value + ')';
    if (!Number.isFinite(value)) throw Error("Scene coordinates must be finite");
    return Number(value).toFixed(5);
  };
  const vec = (...v) => 'vec3(' + v.map(number).join(',') + ')';
  const primitive = (expression, material) => ({expression, material});
  const sphere = (radius, mat) => primitive('length(p)-'+number(radius),mat);
  const box = (size, mat, bevel=0) => primitive('boxDist(p,'+vec(...size)+')-'+number(bevel),mat);
  const cylinder = (r,h,mat) => primitive('capped(vec2(length(p.xz)-'+number(r)+',abs(p.y)-'+number(h)+'))',mat);
  const torus = (r,t,mat) => primitive('length(vec2(length(p.xy)-'+number(r)+',p.z))-'+number(t),mat);
  const ellipsoid = (radii, mat) => primitive('ellipsoidDist(p,'+vec(...radii)+')',mat);
  const capsule = (a,b,r,mat) => primitive('capsuleDist(p,'+vec(...a)+','+vec(...b)+')-'+number(r),mat);
  const group = (...children) => ({op:'nearer',children});
  const blend = (k,...children) => ({op:'blendShape',k,children});
  const cut = (a,b) => ({op:'cutShape',children:[a,b]});
  const place = (shape,x,y,z,yaw=0,roll=0,pitch=0) => ({shape,offset:[x,y,z],yaw,roll,pitch});
  const hide = (shape,when) => ({hidden:shape,when});
  const helpers =
    'float ellipsoidDist(vec3 p,vec3 r){float a=length(p/r),b=length(p/(r*r));return a*(a-1.)/max(b,1e-6);}\n'+
    'float capsuleDist(vec3 p,vec3 a,vec3 b){vec3 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.));}\n'+
    'vec2 blendShape(vec2 a,vec2 b,float k){float h=clamp(.5+.5*(b.x-a.x)/k,0.,1.);return vec2(mix(b.x,a.x,h)-k*h*(1.-h),h>.5?a.y:b.y);}\n';
  function compile(root,materials) {
    const functions=[], compiled=new Map();
    function emit(node) {
      if(compiled.has(node)) return compiled.get(node);
      let statements;
      if(node.shape) {
        const child=emit(node.shape);
        statements='p-='+vec(...node.offset)+';p.xz=spin('+number(-1)+'*'+number(node.yaw)+')*p.xz;p.xy=spin('+number(-1)+'*'+number(node.roll)+')*p.xy;'+
          (node.pitch?'p.yz=spin('+number(-1)+'*'+number(node.pitch)+')*p.yz;':'')+'return '+child+'(p);';
      } else if(node.hidden) {
        statements='vec2 r='+emit(node.hidden)+'(p);r.x+=100.*'+number(node.when)+';return r;';
      } else if(node.children) {
        if(!node.children.length) throw Error('Empty scene group');
        const calls=node.children.map(child=>emit(child)+'(p)');
        const tail=node.op==='blendShape'?','+number(node.k)+')':')';
        statements='return '+calls.reduce((a,b)=>node.op+'('+a+','+b+tail)+';';
      } else {
        if(!materials[node.material]) throw Error('Unknown material '+node.material);
        statements='return vec2('+node.expression+','+number(node.material)+');';
      }
      const name='node'+functions.length;
      functions.push('vec2 '+name+'(vec3 p){'+statements+'}');
      compiled.set(node,name);
      return name;
    }
    const last=emit(root);
    const table=(name,row)=>'vec4 '+name+'(float id){'+materials.map((m,i)=>'if(id<'+number(i+.5)+')return '+row(m)+';').join('')+'return vec4(1.); }';
    return helpers+functions.join('\n')+'\nvec2 scene(vec3 p){return '+last+'(p);}\n'+
      table('pigment',m=>'vec4('+vec(...m.color)+','+number(m.glow||0)+')')+'\n'+
      table('finish',m=>'vec4('+number(m.gloss||0)+','+number(m.fur||0)+','+number(m.silver||0)+','+number(m.flag||0)+')');
  }
  // ---- temporal pipeline: the scene is drawn small, in linear light, with a different sub-pixel offset
  // each frame; those samples are gathered into a full-size history, so detail finer than the drawn
  // pixels builds up over a few frames. The picture then gains glare around bright things, is exposed
  // to suit what is in view, and is toned for the screen.
  // The passes rebuild where a pixel was last frame from its distance (alpha; negative for the
  // mover, a body that travels with the camera) and the two cameras.
  const cameras=
    'uniform vec2 res;uniform vec3 eye,cr,cu,cf,peye,pr,pu,pf,mpos,pmpos;uniform float zoom,pzoom;uniform mat3 mrot,pmrot;\n'+
    'bool before(vec2 px,float depth,out vec2 puv){vec2 uv=(2.*px-res)/res.y;vec3 P=eye+normalize(cf*zoom+cr*uv.x+cu*uv.y)*abs(depth);\n'+
    ' if(depth<0.)P=pmpos+pmrot*(transpose(mrot)*(P-mpos));\n'+
    ' vec3 v=P-peye;float z=dot(v,pf);puv=(vec2(dot(v,pr),dot(v,pu))*pzoom/max(z,1e-4)*res.y+res)/(2.*res);\n'+
    ' return z>0.&&all(greaterThan(puv,vec2(0)))&&all(lessThan(puv,vec2(1)));}\n'+
    // Catmull-Rom in five bilinear taps: keeps resampled pictures crisp.
    'vec3 crisp(sampler2D s,vec2 uv){vec2 size=vec2(textureSize(s,0)),p=uv*size,c=floor(p-.5)+.5,f=p-c;\n'+
    ' vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2,t0=(c-1.)/size,t3=(c+2.)/size,t12=(c+w2/w12)/size;\n'+
    ' vec4 a=vec4(texture(s,vec2(t12.x,t0.y)).rgb,1.)*(w12.x*w0.y)+vec4(texture(s,vec2(t0.x,t12.y)).rgb,1.)*(w0.x*w12.y)+vec4(texture(s,t12).rgb,1.)*(w12.x*w12.y)\n'+
    '  +vec4(texture(s,vec2(t3.x,t12.y)).rgb,1.)*(w3.x*w12.y)+vec4(texture(s,vec2(t12.x,t3.y)).rgb,1.)*(w12.x*w3.y);\n'+
    ' return max(a.rgb/a.a,0.);}\n'+
    // Bright light is squashed into 0..1 wherever colours are compared or averaged, so one glint cannot outweigh its neighbours.
    'vec3 squash(vec3 c){return c/(1.+max(c.r,max(c.g,c.b)));}\nvec3 swell(vec3 c){return c/max(1.-max(c.r,max(c.g,c.b)),1e-3);}\n';
  const head='#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;out vec4 o;';
  // jit: this frame's sample offset · low: size of the drawn scene. A pixel leans on the new frame by how close a sample fell to it.
  const temporal=head+'uniform sampler2D cur,hist;uniform float fresh;uniform vec2 jit,low;\n'+cameras+
    'void main(){vec2 q=gl_FragCoord.xy*low/res-jit;ivec2 top=ivec2(low)-1,ic=clamp(ivec2(floor(q)),ivec2(0),top);\n'+
    ' vec2 off=(vec2(ic)+.5-q)*res/low;vec4 c=texelFetch(cur,ic,0);\n'+
    ' vec3 m1=vec3(0),m2=vec3(0);float depth=c.a,ws=0.;\n'+
    // What the new frame allows at this pixel: the mean and spread of the nine drawn samples around it, each
    // weighted by its distance, so the limits slide smoothly from pixel to pixel instead of changing at the edge of each sample.
    ' for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ivec2 t=ic+ivec2(i,j);vec2 d=max(1.5-abs(vec2(t)+.5-q),0.);float w=d.x*d.y;\n'+
    '  vec4 s=texelFetch(cur,clamp(t,ivec2(0),top),0);vec3 v=squash(s.rgb);m1+=w*v;m2+=w*v*v;ws+=w;\n'+
    '  if(abs(i)+abs(j)<2&&abs(s.a)<abs(depth))depth=s.a;}\n'+                   // follow whatever is in front
    ' vec3 mu=m1/ws,sd=sqrt(max(m2/ws-mu*mu,0.)),lo=mu-1.5*sd,hi=mu+1.5*sd;\n'+
    ' vec3 now=squash(max(texture(cur,q/low).rgb,0.));\n'+
    ' vec2 puv;bool seen=before(gl_FragCoord.xy,depth,puv)&&fresh<.5;\n'+
    ' vec3 r=seen?mix(clamp(squash(crisp(hist,puv)),lo,hi),now,mix(.03,.3,exp(-2.*dot(off,off)))):now;\n'+
    ' r=swell(clamp(r,0.,.999));o=vec4(mix(r,vec3(0),isnan(r)),c.a);}';
  // ---- meshes in the marched picture. The sun's view of them is drawn into a shadow map; compose then goes over
  // the drawn scene, which says at each pixel how far away it is: that is enough to lay the meshes' shadows on it
  // and to darken its creases and corners. The meshes are drawn into the result, hidden wherever the scene is nearer.
  const sunlit='uniform highp sampler2DShadow casts;uniform vec3 lx,ly,lz,lo;uniform float span;\n'+
    'float sunlight(vec3 P){if(span<=0.)return 1.;vec3 v=(P-lo)/span,q=vec3(dot(v,lx),dot(v,ly),dot(v,lz)*.25);if(any(greaterThan(abs(q),vec3(.98))))return 1.;\n'+
    ' vec3 s=q*.5+.5;float e=.7/2048.,a=0.;s.z-=.00012;for(int i=0;i<4;i++)a+=texture(casts,s+vec3((float(i&1)*2.-1.)*e,(float(i>>1)*2.-1.)*e,0.));\n'+
    ' return mix(.25*a,1.,smoothstep(.8,.97,max(abs(q.x),abs(q.y))));}\n';
  const compose=head+'uniform sampler2D cur;uniform vec2 jit,low;uniform vec3 sunColor;\n'+cameras+sunlit+
    'vec3 ray(vec2 px){vec2 uv=(2.*(px+jit)-low)/low.y;return normalize(cf*zoom+cr*uv.x+cu*uv.y);}\n'+
    'vec3 spot(ivec2 i){i=clamp(i,ivec2(0),ivec2(low)-1);return eye+ray(vec2(i)+.5)*abs(texelFetch(cur,i,0).a);}\n'+
    'void main(){ivec2 ic=ivec2(gl_FragCoord.xy);vec4 c=texelFetch(cur,ic,0);float z=abs(c.a);\n'+
    ' if(z<4e4){vec3 P=eye+ray(gl_FragCoord.xy)*z;\n'+
    '  float bright=dot(sunColor,vec3(.33)),lit=bright>.02?sunlight(P):1.;c.rgb*=mix(mix(vec3(1),vec3(.36,.44,.56),min(1.,.35+bright)),vec3(1),lit);\n'+
    '  if(c.a>0.&&z<520.){\n'+                                                    // the normal, from whichever neighbours lie on the same surface
    '   vec3 a=spot(ic+ivec2(1,0))-P,b=P-spot(ic-ivec2(1,0)),u=spot(ic+ivec2(0,1))-P,d=P-spot(ic-ivec2(0,1));\n'+
    '   vec3 n=normalize(cross(dot(a,a)<dot(b,b)?a:b,dot(u,u)<dot(d,d)?u:d));if(dot(n,P-eye)>0.)n=-n;\n'+
    '   float R=1.2+.02*z,pr=min(R*zoom*low.y/(2.*z),.12*low.y),oc=0.,spin=6.2831853*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+7.31*(jit.x+.5));\n'+
    '   if(pr>1.5){for(int i=0;i<8;i++){float f=(float(i)+.5)/8.,g=spin+2.4*float(i);vec3 v=spot(ic+ivec2(pr*sqrt(f)*vec2(cos(g),sin(g))))-P;float vv=dot(v,v);\n'+
    '     oc+=max(dot(v,n)/sqrt(vv+1e-4)-.12-.0006*z,0.)*smoothstep(4.*R*R,.6*R*R,vv);}\n'+
    '    c.rgb*=1.-.8*smoothstep(520.,300.,z)*min(.24*oc,.8);}}}\n'+
    ' o=c;}';
  // Glare: the brightest parts of the picture, a quarter size, then halved and halved again and summed back up.
  const first=head+'uniform sampler2D img,meter;uniform vec2 size;\n'+
    'void main(){vec2 uv=gl_FragCoord.xy/size,px=1./vec2(textureSize(img,0));vec4 a=vec4(0);float lg=0.;\n'+
    ' for(int i=0;i<4;i++){vec3 s=min(texture(img,uv+px*(vec2(i&1,i>>1)*2.-1.)).rgb,vec3(64.));float w=1./(1.+max(s.r,max(s.g,s.b)));\n'+
    '  a+=vec4(s*w,w);lg+=log2(max(dot(s,vec3(.2126,.7152,.0722)),1e-4));}\n'+
    ' vec3 c=a.rgb/a.a*texelFetch(meter,ivec2(0),0).r;float br=max(c.r,max(c.g,c.b)),soft=clamp(br-.6,0.,1.);\n'+
    ' o=vec4(c*max(soft*soft*.25,br-1.1)/max(br,1e-4),lg*.25);}';                // alpha: how bright the view is, for the exposure
  const halve=head+'uniform sampler2D img;uniform vec2 size;\n'+
    'void main(){vec2 uv=gl_FragCoord.xy/size,px=1./vec2(textureSize(img,0));\n'+
    ' o=.5*texture(img,uv)+.125*(texture(img,uv+px)+texture(img,uv-px)+texture(img,uv+vec2(px.x,-px.y))+texture(img,uv-vec2(px.x,-px.y)));}';
  const widen=head+'uniform sampler2D img;uniform vec2 size;\n'+
    'void main(){vec2 uv=gl_FragCoord.xy/size,h=.5/vec2(textureSize(img,0));\n'+
    ' o=(texture(img,uv+vec2(-2.*h.x,0))+texture(img,uv+vec2(2.*h.x,0))+texture(img,uv+vec2(0,2.*h.y))+texture(img,uv+vec2(0,-2.*h.y))\n'+
    '  +2.*(texture(img,uv+h)+texture(img,uv-h)+texture(img,uv+vec2(h.x,-h.y))+texture(img,uv-vec2(h.x,-h.y))))/12.;}';
  // Exposure eases toward whatever brings the view's average brightness partway back to a middle key.
  const metering=head+'uniform sampler2D img,prev;uniform float rate,fresh;\n'+
    'void main(){float l=0.,w=0.;for(int j=0;j<5;j++)for(int i=0;i<5;i++){vec2 uv=(vec2(i,j)+.5)/5.;float k=1.2-length(uv-.5);l+=k*texture(img,uv).a;w+=k;}\n'+
    ' float want=clamp(pow(.3/exp2(l/w),.5),.58,1.45),was=texelFetch(prev,ivec2(0),0).r;\n'+
    ' o=vec4(fresh>.5||!(was>0.)?want:mix(was,want,rate));}';
  // effects: optional GLSL defining vec3 effects(vec3 colour,vec3 eye,vec3 ray,float distance), drawn over the finished picture.
  const present=effects=>head+'uniform sampler2D img,glare,meter;uniform float shutter,sharp;\n'+cameras+
    (effects||'vec3 effects(vec3 c,vec3 ro,vec3 rd,float t){return c;}')+'\n'+
    'float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\n'+
    'void main(){vec2 uv=gl_FragCoord.xy/res,puv,px=1./res,v=vec2(0);vec4 at=texelFetch(img,ivec2(gl_FragCoord.xy),0);float depth=at.a,n=hash(gl_FragCoord.xy),len=0.;\n'+
    ' vec3 c=at.rgb;\n'+
    ' if(depth>0.&&before(gl_FragCoord.xy,depth,puv)){v=(uv-puv)*shutter;len=length(v*res);v*=min(1.,.045*res.y/max(len,1e-4));}\n'+
    ' if(len<4.){vec3 s=squash(c),e=squash(texture(img,uv+vec2(px.x,0)).rgb),w=squash(texture(img,uv-vec2(px.x,0)).rgb),u=squash(texture(img,uv+vec2(0,px.y)).rgb),d=squash(texture(img,uv-vec2(0,px.y)).rgb);\n'+
    '  c=swell(clamp(s+sharp*(s-.25*(e+w+u+d)),min(s,min(min(e,w),min(u,d))),max(s,max(max(e,w),max(u,d)))));}\n'+   // sharpen, without ringing past the neighbours; when the scene is drawn very small, soften instead, which hides its grain
    ' if(len>1.5){vec4 a=vec4(0);\n'+                                           // motion blur along each pixel's own path; the mover stays sharp
    '  for(int i=0;i<6;i++){vec4 s=texture(img,uv+v*((float(i)+n)/6.-.5));a+=vec4(s.rgb,1.)*step(0.,s.a);}\n'+
    '  if(a.a>0.)c=mix(c,a.rgb/a.a,smoothstep(1.5,4.,len));}\n'+
    ' c=c*texelFetch(meter,ivec2(0),0).r+.12*texture(glare,uv).rgb;\n'+
    ' c=c*(2.51*c+.03)/(c*(2.43*c+.59)+.14);vec2 ndc=(2.*gl_FragCoord.xy-res)/res.y;\n'+
    ' c=pow(clamp(c,0.,1.),vec3(.4545));float lum=dot(c,vec3(.2126,.7152,.0722));\n'+                        // the grade: deeper shadows, richer colour, a little warmth in the light
    ' c=clamp(mix(vec3(lum),c,1.16),0.,1.);c=mix(c,c*c*(3.-2.*c),.42)*mix(vec3(.985,.995,1.02),vec3(1.012,1.,.985),lum)*(1.-.05*dot(ndc,ndc));\n'+
    ' c=effects(c,eye,normalize(cf*zoom+cr*ndc.x+cu*ndc.y),depth);\n'+
    ' o=vec4(c+(n-.5)/255.,1.);}';
  const unit=v=>{const n=Math.hypot(v[0],v[1],v[2]);return [v[0]/n,v[1]/n,v[2]/n];};
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const halton=(i,b)=>{let f=1,r=0;for(;i>0;i=Math.floor(i/b)){f/=b;r+=f*(i%b);}return r;};
  const offsets=Array.from({length:32},(_,i)=>[halton(i+1,2)-.5,halton(i+1,3)-.5]);

  // options.effects: see present above · options.shader: a custom world shader · options.temporal: that shader writes distance to alpha
  // and reads jit, so the temporal pipeline can be used where the GPU allows it.
  function renderer(canvas,world,options={}) {
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});
    if(!gl) throw Object.assign(Error('Enable WebGL 2 or open this scene in a WebGL 2 browser.'),{code:'nocontext'});
    // a compile or link that fails because the context went away says so, instead of handing back an empty log
    const failed=log=>gl.isContextLost()?Object.assign(Error('The WebGL context was lost while the shaders were compiling.'),{code:'lost'}):Error(log);
    const blank='#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
    function build(fragment,vertex=blank) {
      const program=gl.createProgram();
      for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
        const shader=gl.createShader(type);
        gl.shaderSource(shader,code);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw failed(gl.getShaderInfoLog(shader));
        gl.attachShader(program,shader);gl.deleteShader(shader);
      }
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw failed(gl.getProgramInfoLog(program));
      const locations=new Map();
      const locate=name=>{
        if(!locations.has(name)) locations.set(name,gl.getUniformLocation(program,name));
        return locations.get(name);
      };
      // Numbers become floats, Int32Array integers, 9 floats a mat3, anything else a float vector.
      function apply(values) {
        for(const name in values) {
          const at=locate(name), v=values[name];
          if(!at) continue;
          if(typeof v==='number') gl.uniform1f(at,v);
          else if(v instanceof Int32Array) gl['uniform'+v.length+'iv'](at,v);
          else if(v.length===9) gl.uniformMatrix3fv(at,false,v);
          else gl['uniform'+v.length+'fv'](at,v);
        }
      }
      return {program,locate,apply};
    }
    const scene=build((options.shader||MerlinShader).replace('/*SCENE*/',compile(world.root,world.materials)));
    const {locate,apply}=scene;
    gl.useProgram(scene.program);     // the scene program stays current between calls
    const floats=options.temporal&&(gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float'));
    const post=floats?{blend:build(temporal),show:build(present(options.effects)),first:build(first),compose:build(compose),halve:build(halve),widen:build(widen),meter:build(metering),
      drawn:{w:0},made:{w:0},history:[{w:0},{w:0}],levels:[0,1,2,3,4].map(()=>({w:0})),expo:[{w:0},{w:0}],flip:0,count:0,last:null,then:0}:null;
    // Makes a pass's program current, points its samplers at texture units and its output at a target.
    function pass(p,samplers,target,w,h,values) {
      gl.useProgram(p.program);
      for(const k in samplers) gl.uniform1i(p.locate(k),samplers[k]);
      gl.bindFramebuffer(gl.FRAMEBUFFER,target?target.target:null);gl.viewport(0,0,w,h);
      if(values) p.apply(values);
    }
    const bind=(t,unit)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t.tex);};
    // Float render target on a texture unit, reallocated only when its size changes.
    function fit(t,unit,w,h) {
      gl.activeTexture(gl.TEXTURE0+unit);
      if(!t.tex) {
        t.tex=gl.createTexture();t.target=gl.createFramebuffer();
        gl.bindTexture(gl.TEXTURE_2D,t.tex);
        for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])
          gl.texParameteri(gl.TEXTURE_2D,k,v);
      }
      gl.bindTexture(gl.TEXTURE_2D,t.tex);
      if(t.w!==w||t.h!==h) {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,w,h,0,gl.RGBA,gl.HALF_FLOAT,null);
        gl.bindFramebuffer(gl.FRAMEBUFFER,t.target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t.tex,0);
        t.w=w;t.h=h;
      }
    }
    // Meshes: options.props is their pair of shaders, {vertex, fragment}; the fragment shader is given sunlight() above.
    const frame='uniform vec3 eye,cr,cu,cf;uniform float zoom;uniform vec2 low,jit;uniform vec3 at;uniform mat3 turn;uniform float phase;layout(location=0)in vec3 pos;layout(location=1)in vec3 nrm;layout(location=2)in vec4 col;\n';
    const solid=post&&options.props?build(head+sunlit+options.props.fragment,'#version 300 es\nprecision highp float;\n'+frame+options.props.vertex+
      'void main(){vec3 v=place()-eye;float z=dot(v,cf);vec2 n=vec2(dot(v,cr),dot(v,cu))*zoom*low.y/low-2.*jit/low*z;gl_Position=vec4(n,1.00005*z-1.60004,z);}'):null;
    const caster=solid?build('#version 300 es\nprecision mediump float;void main(){}','#version 300 es\nprecision highp float;\n'+frame+'uniform vec3 lx,ly,lz,lo;uniform float span;\n'+options.props.vertex+
      'void main(){vec3 v=(place()-lo)/span;gl_Position=vec4(dot(v,lx),dot(v,ly),dot(v,lz)*.25,1);}'):null;
    const shadows=solid&&{size:2048,tex:gl.createTexture(),target:gl.createFramebuffer()}, depths=solid&&gl.createRenderbuffer();
    if(shadows) {
      gl.activeTexture(gl.TEXTURE14);gl.bindTexture(gl.TEXTURE_2D,shadows.tex);
      gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,shadows.size,shadows.size);
      for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE],[gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE],[gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL]])
        gl.texParameteri(gl.TEXTURE_2D,k,v);
      gl.bindFramebuffer(gl.FRAMEBUFFER,shadows.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,shadows.tex,0);
      gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    }
    const NONE=[0,0,0], ONE=[1,1,1];
    function drawMeshes(list,program) {
      let held=null;
      for(const p of list) {
        if(p.mesh!==held){gl.bindVertexArray(p.mesh.vao);held=p.mesh;}
        program.apply({at:p.pos,turn:p.rot,phase:p.phase||0,tintA:p.tintA||ONE,tintB:p.tintB||ONE});
        gl.drawArrays(gl.TRIANGLES,0,p.mesh.count);
      }
      gl.bindVertexArray(null);
    }
    // Finishes the drawn scene: shadows, creases and the meshes. Returns nothing; the result is on unit 13.
    function furnish(props,environment,extras,w,h,views) {
      const near=solid?props.filter(p=>p.shadow!==false&&Math.hypot(p.pos[0]-views.eye[0],p.pos[2]-views.eye[2])<1500+p.mesh.radius*(p.size||1)):[];
      const bright=extras.sunColor[0]+extras.sunColor[1]+extras.sunColor[2]>.08, sky=environment.sun;
      const lz=sky.map(v=>-v), lx=unit(cross(Math.abs(sky[1])>.99?[1,0,0]:[0,1,0],lz)), ly=cross(lz,lx), span=near.length&&bright&&sky[1]>.03?650:0;
      let lo=[0,1,2].map(i=>views.eye[i]+views.cf[i]*(i===1?0:380));
      if(span) {
        const o=views.whole, t=2*span/shadows.size, dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], far=[lo[0]+o[0],lo[1],lo[2]+o[1]];   // the map moves in whole texels, or its edges would crawl
        const dx=dot(far,lx)%t, dy=dot(far,ly)%t;lo=lo.map((v,i)=>v-lx[i]*dx-ly[i]*dy);
        gl.useProgram(caster.program);gl.bindFramebuffer(gl.FRAMEBUFFER,shadows.target);gl.viewport(0,0,shadows.size,shadows.size);
        gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);
        caster.apply({lx,ly,lz,lo,span,clock:views.clock});drawMeshes(near,caster);
        gl.disable(gl.DEPTH_TEST);
      }
      const light={lx,ly,lz,lo,span};
      const grown=post.made.w!==w||post.made.h!==h;
      fit(post.made,13,w,h);
      if(grown&&solid) {
        gl.bindRenderbuffer(gl.RENDERBUFFER,depths);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,w,h);
        gl.bindFramebuffer(gl.FRAMEBUFFER,post.made.target);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depths);
      }
      pass(post.compose,{cur:4,casts:14},post.made,w,h,{...views,...light,low:[w,h],sunColor:extras.sunColor});
      gl.drawArrays(gl.TRIANGLES,0,3);
      if(!solid||!props.length) return;
      pass(solid,{cur:4,casts:14},post.made,w,h,{...views,...light,low:[w,h],...environment,...extras});
      gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);
      drawMeshes(props,solid);
      gl.disable(gl.DEPTH_TEST);
    }
    // GPU time of the last finished frame, where the browser can measure it.
    const timer=gl.getExtension('EXT_disjoint_timer_query_webgl2');
    let query=null,measured=null;
    function clockIn() {
      if(!timer) return false;
      if(query) {
        if(!gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)) return false;
        if(!gl.getParameter(timer.GPU_DISJOINT_EXT)) measured=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6;
        gl.deleteQuery(query);
      }
      query=gl.createQuery();gl.beginQuery(timer.TIME_ELAPSED_EXT,query);
      return true;
    }
    const textures=new Map();
    let probing=null;
    return {
      // camera: {eye,target} plus optional up, zoom (focal length), origin (world xz of the local
      // origin), mover ({pos,rot} of a body riding with the camera) and shutter (motion blur, 0..1).
      // scale is the share of the screen's pixels, per axis, that the scene is drawn at.
      draw(camera,environment,time,scale=1,extras) {
        const timing=clockIn(), area=canvas.clientWidth*canvas.clientHeight||1;
        const ratio=Math.min(devicePixelRatio,2,Math.max(1,Math.sqrt(2.4e6/area)));   // the screen pass itself is kept affordable on very large windows
        const fw=Math.max(1,Math.round(canvas.clientWidth*ratio)), fh=Math.max(1,Math.round(canvas.clientHeight*ratio));
        const w=Math.max(1,Math.round(fw*scale)), h=Math.max(1,Math.round(fh*scale)), cw=post?fw:w, ch=post?fh:h;
        if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
        const up=camera.up||[0,1,0], zoom=camera.zoom||1.9, jit=post?offsets[post.count++&31]:[0,0];
        if(post){fit(post.drawn,4,w,h);gl.bindFramebuffer(gl.FRAMEBUFFER,post.drawn.target);}
        gl.viewport(0,0,w,h);gl.uniform2f(locate('res'),w,h);
        gl.uniform3fv(locate('eye'),camera.eye);gl.uniform3fv(locate('target'),camera.target);
        for(const k of ['sun','water','fog','zenith']) gl.uniform3fv(locate(k),environment[k]);
        gl.uniform1f(locate('clock'),time);
        apply({camUp:up,zoom,jit,direct:post?0:1});
        if(extras) apply(extras);
        gl.drawArrays(gl.TRIANGLES,0,3);
        if(post) {
          const o=camera.origin||[0,0], abs=p=>[p[0]+o[0],p[1],p[2]+o[1]], rel=p=>[p[0]-o[0],p[1],p[2]-o[1]];
          const cf=unit([0,1,2].map(i=>camera.target[i]-camera.eye[i])), cr=unit(cross(cf,up)), cu=cross(cr,cf);
          const mover=camera.mover||{pos:[0,0,0],rot:[1,0,0,0,1,0,0,0,1]};
          const now={eye:abs(camera.eye),cr,cu,cf,zoom,mpos:abs(mover.pos),mrot:Float32Array.from(mover.rot)}, was=post.last||now;
          const views={jit,whole:o,clock:time,res:[cw,ch],eye:camera.eye,cr,cu,cf,zoom,mpos:mover.pos,mrot:now.mrot,
            peye:rel(was.eye),pr:was.cr,pu:was.cu,pf:was.cf,pzoom:was.zoom,pmpos:rel(was.mpos),pmrot:was.mrot};
          furnish(camera.props||[],environment,extras,w,h,views);
          const out=post.history[post.flip], old=post.history[1-post.flip], fresh=old.w?0:1;
          fit(out,6,cw,ch);fit(old,5,old.w||1,old.h||1);                 // the old frame stays on unit 5 for reading
          pass(post.blend,{cur:13,hist:5},out,cw,ch,{fresh,low:[w,h],...views});
          gl.drawArrays(gl.TRIANGLES,0,3);
          // glare and exposure, on small copies of the picture (units 8 to 10 are scratch)
          const lv=post.levels, size=i=>[Math.max(1,cw>>(i+2)),Math.max(1,ch>>(i+2))], meterWas=post.expo[1-post.flip], meterNow=post.expo[post.flip];
          const clockNow=performance.now(), rate=1-Math.exp(-Math.min(.1,(clockNow-post.then)/1000)*1.6);post.then=clockNow;
          fit(meterWas,9,1,1);fit(lv[0],10,...size(0));
          pass(post.first,{img:6,meter:9},lv[0],...size(0),{size:size(0)});
          gl.drawArrays(gl.TRIANGLES,0,3);
          for(let i=1;i<lv.length;i++) {
            fit(lv[i],10,...size(i));bind(lv[i-1],8);
            pass(post.halve,{img:8},lv[i],...size(i),{size:size(i)});
            gl.drawArrays(gl.TRIANGLES,0,3);
          }
          fit(meterNow,10,1,1);bind(lv[lv.length-1],8);bind(meterWas,9);
          pass(post.meter,{img:8,prev:9},meterNow,1,1,{rate,fresh});
          gl.drawArrays(gl.TRIANGLES,0,3);
          gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
          for(let i=lv.length-2;i>=0;i--) {
            bind(lv[i+1],8);
            pass(post.widen,{img:8},lv[i],...size(i),{size:size(i)});
            gl.drawArrays(gl.TRIANGLES,0,3);
          }
          gl.disable(gl.BLEND);
          bind(lv[0],8);bind(meterNow,9);
          pass(post.show,{img:6,glare:8,meter:9},null,cw,ch,{shutter:camera.shutter||0,sharp:-.3+.8*Math.min(1,Math.max(0,(scale-.26)/.24)),clock:time,sun:environment.sun,fog:environment.fog,zenith:environment.zenith,...views});
          if(extras) post.show.apply(extras);
          gl.drawArrays(gl.TRIANGLES,0,3);
          post.flip=1-post.flip;post.last=now;
          gl.useProgram(scene.program);
        }
        if(timing) gl.endQuery(timer.TIME_ELAPSED_EXT);
      },
      // Uploads a mesh for camera.props: 20 bytes a vertex (three floats of position, three signed bytes of normal and
      // one spare, four bytes of colour, the last of them its material). radius: how far it reaches from its origin.
      mesh({data,count,radius}) {
        const vao=gl.createVertexArray();gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);
        gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.BYTE,true,20,12);
        gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.UNSIGNED_BYTE,true,20,16);
        gl.bindVertexArray(null);gl.bindBuffer(gl.ARRAY_BUFFER,null);
        return {vao,count,radius};
      },
      get meshes(){return !!solid;},
      // Milliseconds the GPU spent on a recent frame, reported once each; null when there is nothing new.
      gpuTime(){const ms=measured;measured=null;return ms;},
      // Uploads size×size RGBA floats as a data texture bound to a sampler.
      field(name,unit,size,data) {
        gl.activeTexture(gl.TEXTURE0+unit);
        if(!textures.has(name)) {
          textures.set(name,gl.createTexture());
          gl.bindTexture(gl.TEXTURE_2D,textures.get(name));
          for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])
            gl.texParameteri(gl.TEXTURE_2D,k,v);
        }
        gl.bindTexture(gl.TEXTURE_2D,textures.get(name));
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,size,size,0,gl.RGBA,gl.FLOAT,data);
        gl.uniform1i(locate(name),unit);
      },
      // Uploads a picture whose bytes are data (an ImageBitmap decoded without colour management) and
      // binds it to a sampler. smooth: blend between texels when sampled. False if it is too big for this GPU.
      image(name,unit,picture,smooth) {
        if(Math.max(picture.width,picture.height)>gl.getParameter(gl.MAX_TEXTURE_SIZE)) return false;
        gl.activeTexture(gl.TEXTURE0+unit);
        textures.set(name,gl.createTexture());
        gl.bindTexture(gl.TEXTURE_2D,textures.get(name));
        for(const [k,v] of [[gl.TEXTURE_MIN_FILTER,smooth?gl.LINEAR:gl.NEAREST],[gl.TEXTURE_MAG_FILTER,smooth?gl.LINEAR:gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])
          gl.texParameteri(gl.TEXTURE_2D,k,v);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB8,gl.RGB,gl.UNSIGNED_BYTE,picture);
        gl.uniform1i(locate(name),unit);
        return true;
      },
      // Runs the shader over a tiny off-screen grid and hands the bytes to done() a frame or
      // two later without stalling. Returns false while the previous probe is still in flight.
      probe(width,height,extras,done) {
        if(!probing) {
          probing={target:gl.createFramebuffer(),pixels:gl.createTexture(),pack:gl.createBuffer(),bytes:new Uint8Array(width*height*4),sync:null};
          gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,probing.pixels);
          gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,width,height);
          gl.bindFramebuffer(gl.FRAMEBUFFER,probing.target);
          gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,probing.pixels,0);
          gl.bindFramebuffer(gl.FRAMEBUFFER,null);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER,probing.pack);
          gl.bufferData(gl.PIXEL_PACK_BUFFER,width*height*4,gl.STREAM_READ);
          gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
        }
        const s=probing;
        if(s.sync) {
          const state=gl.clientWaitSync(s.sync,0,0);
          if(state===gl.TIMEOUT_EXPIRED) return false;
          gl.deleteSync(s.sync);s.sync=null;
          if(state!==gl.WAIT_FAILED) {
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER,s.pack);
            gl.getBufferSubData(gl.PIXEL_PACK_BUFFER,0,s.bytes);
            gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
            s.done(s.bytes);
          }
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,s.target);
        gl.viewport(0,0,width,height);
        apply(extras);
        gl.drawArrays(gl.TRIANGLES,0,3);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER,s.pack);
        gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
        gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        s.sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);s.done=done;
        gl.flush();
        return true;
      },
      dispose(){gl.deleteProgram(scene.program);}
    };
  }
  return {sphere,box,cylinder,torus,ellipsoid,capsule,group,blend,cut,place,hide,renderer};
})();
