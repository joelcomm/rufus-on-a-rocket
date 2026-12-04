(() => {
 const canvas=document.querySelector('canvas'), orbit=document.querySelector('#orbit');
 const pointers=new Map();
 let yaw,pitch,radius,auto,last=0,time=0;
 const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
 function setAuto(value){auto=value;orbit.textContent=auto?'Pause orbit':'Resume orbit';}
 function reset(){yaw=.33;pitch=.22;radius=16;setAuto(!matchMedia('(prefers-reduced-motion: reduce)').matches);}
 reset(); orbit.onclick=()=>setAuto(!auto);document.querySelector('#reset').onclick=reset;
 function separation(){const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y);}
 function zoom(factor){radius=clamp(radius*factor,10,32);}
 canvas.onpointerdown=e=>{canvas.focus();canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});setAuto(false);};
 canvas.onpointermove=e=>{
   const previous=pointers.get(e.pointerId);if(!previous)return;
   const oldGap=pointers.size===2?separation():0;
   pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(oldGap>0){zoom(oldGap/Math.max(1,separation()));}
   else{yaw-=(e.clientX-previous.x)*.006;pitch=clamp(pitch+(e.clientY-previous.y)*.005,.04,1.28);}
 };
 canvas.onlostpointercapture=e=>pointers.delete(e.pointerId);
 canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-300,300)*.0015));},{passive:false});
 canvas.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-'].includes(e.key))return;
   e.preventDefault();setAuto(false);
   if(e.key==='ArrowLeft')yaw-=.08;if(e.key==='ArrowRight')yaw+=.08;
   if(e.key==='ArrowUp')pitch=clamp(pitch+.06,.04,1.28);if(e.key==='ArrowDown')pitch=clamp(pitch-.06,.04,1.28);
   if(e.key==='+'||e.key==='=')zoom(.92);if(e.key==='-')zoom(1.08);
 };
 function start(){
   const engine=Merlin.renderer(canvas,observatory());
   function frame(now){
     if(canvas.getContext('webgl2').isContextLost())return;
     const dt=Math.min(.09,(now-last)/1000);last=now;time+=dt;if(auto)yaw+=dt*.045;
     const distance=radius*Math.max(1,.95*canvas.clientHeight/canvas.clientWidth);
     const reach=distance*Math.cos(pitch);
     engine.draw({eye:[reach*Math.sin(yaw),2.3+distance*Math.sin(pitch),reach*Math.cos(yaw)],target:[0,2.3,0]},
       atmospheres[document.querySelector('#light').value],time,Math.min(1,1380/(canvas.clientWidth*Math.min(devicePixelRatio,1.5))));
     requestAnimationFrame(frame);
   }
   requestAnimationFrame(frame);
 }
 function launch(){try{start();}catch(error){document.querySelector('#error').textContent=error.message;}}
 canvas.addEventListener('webglcontextlost',e=>e.preventDefault());
 canvas.addEventListener('webglcontextrestored',launch);launch();
})();
