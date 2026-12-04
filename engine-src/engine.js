// Merlin 3D · signed-distance scene compiler and WebGL 2 renderer.
const Merlin = (() => {
  const number = value => {
    if (!Number.isFinite(value)) throw Error("Scene coordinates must be finite");
    return Number(value).toFixed(5);
  };
  const vec = (...v) => 'vec3(' + v.map(number).join(',') + ')';
  const primitive = (expression, material) => ({expression, material});
  const sphere = (radius, mat) => primitive('length(p)-'+number(radius),mat);
  const box = (size, mat, bevel=0) => primitive('boxDist(p,'+vec(...size)+')-'+number(bevel),mat);
  const cylinder = (r,h,mat) => primitive('capped(vec2(length(p.xz)-'+number(r)+',abs(p.y)-'+number(h)+'))',mat);
  const torus = (r,t,mat) => primitive('length(vec2(length(p.xy)-'+number(r)+',p.z))-'+number(t),mat);
  const group = (...children) => ({op:'nearer',children});
  const cut = (a,b) => ({op:'cutShape',children:[a,b]});
  const place = (shape,x,y,z,yaw=0,roll=0) => ({shape,offset:[x,y,z],yaw,roll});
  function compile(root,materials) {
    const functions=[], compiled=new Map();
    function emit(node) {
      if(compiled.has(node)) return compiled.get(node);
      let statements;
      if(node.shape) {
        const child=emit(node.shape);
        statements='p-='+vec(...node.offset)+';p.xz=spin('+number(-node.yaw)+')*p.xz;p.xy=spin('+number(-node.roll)+')*p.xy;return '+child+'(p);';
      } else if(node.children) {
        if(!node.children.length) throw Error('Empty scene group');
        const calls=node.children.map(child=>emit(child)+'(p)');
        statements='return '+calls.reduce((a,b)=>node.op+'('+a+','+b+')')+';';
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
    return functions.join('\n')+'\nvec2 scene(vec3 p){return '+last+'(p);}\n'+
      'vec4 pigment(float id){'+materials.map((m,i)=>'if(id<'+number(i+.5)+')return vec4('+vec(...m.color)+','+number(m.glow||0)+');').join('')+'return vec4(1.); }';
  }
  function renderer(canvas,world) {
    const gl=canvas.getContext('webgl2',{alpha:false,antialias:false});
    if(!gl) throw Error('Enable WebGL 2 or open this scene in a WebGL 2 browser.');
    const vertex='#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}';
    const fragment=MerlinShader.replace('/*SCENE*/',compile(world.root,world.materials));
    const program=gl.createProgram();
    for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,code);gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const u=Object.fromEntries(['res','eye','target','clock','sun','water','fog','zenith'].map(k=>[k,gl.getUniformLocation(program,k)]));
    return {
      draw(camera,environment,time,scale=1) {
        const ratio=Math.min(devicePixelRatio,1.5)*scale;
        const w=Math.max(1,Math.round(canvas.clientWidth*ratio)), h=Math.max(1,Math.round(canvas.clientHeight*ratio));
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
        gl.viewport(0,0,w,h);gl.uniform2f(u.res,w,h);
        gl.uniform3fv(u.eye,camera.eye);gl.uniform3fv(u.target,camera.target);
        for(const k of ['sun','water','fog','zenith']) gl.uniform3fv(u[k],environment[k]);
        gl.uniform1f(u.clock,time);gl.drawArrays(gl.TRIANGLES,0,3);
      },
      dispose(){gl.deleteProgram(program);}
    };
  }
  return {sphere,box,cylinder,torus,group,cut,place,renderer};
})();
