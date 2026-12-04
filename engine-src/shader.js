const MerlinShader = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 res;
uniform vec3 eye,target,sun,water,fog,zenith;
uniform float clock;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){return .55*noise(p)+.28*noise(p*2.03)+.13*noise(p*4.1)+.04*noise(p*8.3);}
mat2 spin(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
float capped(vec2 q){return length(max(q,0.))+min(max(q.x,q.y),0.);}
float boxDist(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.);}
vec2 nearer(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 cutShape(vec2 a,vec2 b){return vec2(max(a.x,-b.x),a.y);}
/*SCENE*/
vec3 sky(vec3 d){
 float y=max(0.,d.y),s=max(0.,dot(d,normalize(sun)));
 vec3 col=mix(fog,zenith,1.-exp(-y*3.6));
 col+=vec3(1.,.55,.23)*(.24*pow(s,8.)+1.5*pow(s,420.)+2.*smoothstep(.9994,.9997,s));
 float angle=atan(d.z,d.x);
 for(int i=0;i<3;i++){float f=float(i);float ridge=.015+.085*fbm(vec2(cos(angle),sin(angle))*(6.+3.*f)+18.*f)-f*.021;
 col=mix(col,mix(fog,zenith,.38+.19*f),1.-smoothstep(ridge-.001,ridge+.001,d.y));}
 return col;
}
vec2 trace(vec3 o,vec3 d,float limit){
 float t=.025;
 for(int i=0;i<135;i++){
 vec2 h=scene(o+d*t);if(h.x<.0015+t*.00024)return vec2(t,h.y);
 t+=max(.001,h.x*.9);if(t>=limit)break;
 }return vec2(limit,-1.);
}
vec3 normalAt(vec3 p,float e){vec2 k=vec2(1,-1)*e;return normalize(k.xyy*scene(p+k.xyy).x+k.yyx*scene(p+k.yyx).x+k.yxy*scene(p+k.yxy).x+k.xxx*scene(p+k.xxx).x);}
vec3 surface(vec3 p,vec3 v,float id,float t){
 vec3 n=normalAt(p,.002+t*.00015),l=normalize(sun);
 vec4 mat=pigment(id);
 float shadow=1.,travel=.045;
 for(int i=0;i<23;i++){float h=scene(p+n*.025+l*travel).x;shadow=min(shadow,9.*h/travel);travel+=clamp(h,.03,1.8);if(h<.003||travel>18.)break;}
 float occ=clamp(.60+.40*scene(p+n*.35).x/.35,.4,1.);
 float grain=fbm(p.xz*3.+p.y*vec2(.6,1.5));
 vec3 c=mat.rgb*(.70+.42*grain)*((vec3(.22,.28,.34)+.19*max(n.y,0.))*occ+vec3(1.2,.87,.61)*max(dot(n,l),0.)*clamp(shadow,0.,1.));
 c+=vec3(1,.77,.45)*pow(max(dot(reflect(-l,n),v),0.),38.)*.3*max(shadow,0.)+mat.rgb*mat.a;
 return mix(c,fog,1.-exp(-.003*t));
}
float wave(vec2 p){return .027*sin(.8*p.x+2.2*p.y+clock)+.013*sin(2.2*p.x-3.9*p.y+clock*1.3)+.022*noise(p*3.+clock*.2);}
void main(){
 vec2 uv=(2.*gl_FragCoord.xy-res)/res.y;
 vec3 f=normalize(target-eye),r=normalize(cross(f,vec3(0,1,0))),d=normalize(f*1.9+r*uv.x+cross(r,f)*uv.y);
 float sea=d.y<-.0001?-eye.y/d.y:160.;sea=min(160.,sea);
 vec2 hit=trace(eye,d,sea);
 vec3 c;
 if(hit.y>=0.)c=surface(eye+d*hit.x,-d,hit.y,hit.x);
 else if(sea<159.99){
 vec3 p=eye+sea*d;vec2 e=vec2(.04,0);
 vec3 n=normalize(vec3(wave(p.xz-e.xy)-wave(p.xz+e.xy),.08,wave(p.xz-e.yx)-wave(p.xz+e.yx)));
 n=normalize(mix(n,vec3(0,1,0),smoothstep(20.,135.,sea)*.97));
 vec3 rd=reflect(d,n);rd.y=max(.015,rd.y);rd=normalize(rd);
 vec3 reflected=sky(rd);vec2 bounce=trace(p+vec3(0,.04,0),rd,45.);
 if(bounce.y>=0.) reflected=surface(p+vec3(0,.04,0)+rd*bounce.x,-rd,bounce.y,bounce.x);
 c=mix(water,reflected,.24+.72*pow(1.-max(0.,-dot(d,n)),3.));
 c+=vec3(1,.65,.34)*pow(max(dot(rd,normalize(sun)),0.),170.);
 c=mix(c,fog,1.-exp(-.006*sea));
 }else c=sky(d);
 c=pow(c/(.75+c),vec3(.4545));c+=(hash(gl_FragCoord.xy)-.5)/255.;
 outColor=vec4(c,1.);
}`;
