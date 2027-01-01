// Detail views are built only on demand. No imports, fetches, or external assets:
// classic script tags plus a self-contained worker also work from a file: URL.
(function study(S) {
  'use strict';
  function workerSource(fit) {
    return `'use strict';
      const K={};
      ${S.generators.map(fn=>`(${fn.toString()})(K);`).join('\n')}
      const smooth=K.smooth;
      K.fit=(${fit.toString()});
      self.onmessage=({data})=>{
        try {
          const meshes=K.build(data.id,data.high,data.sources);
          const transfer=[];
          for(const m of meshes) transfer.push(m.vertices.buffer,m.faces.buffer);
          self.postMessage({meshes},transfer);
        } catch(e) { self.postMessage({error:e.stack||String(e)}); }
      };`;
  }

  // Independent channels of repeatable, mip-filtered volume noise for fine
  // tissue structure. Object-space sampling avoids seams in the supplied banks.
  function noiseVolume(gl) {
    const texture=gl.createTexture(), target=gl.TEXTURE_3D;
    const pixels=new Uint8Array(64*64*64*4);
    let r=129611;
    for(let i=0;i<pixels.length;++i){
      r=(Math.imul(r,1664525)+1013904223)>>>0;
      pixels[i]=r>>>24;
    }
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(target,texture);
    gl.texImage3D(target,0,gl.RGBA8,64,64,64,0,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R]) gl.texParameteri(target,p,gl.REPEAT);
    gl.generateMipmap(target);
    return texture;
  }

  S.open = function open(options) {
    const {gl,cv,dist,fit,link,quad,camera,activeTex,createTexture,clear,msaa,
           portrait,selected,other,input,refresh,status}=options;
    const high=!(navigator.deviceMemory<=4 || (matchMedia('(pointer:coarse)').matches && (navigator.hardwareConcurrency||4)<8));
    const cache=new Map(), budget=(high?136:68)*1024*1024;
    const shadowSize=Math.min(high?2048:1280,gl.getParameter(gl.MAX_TEXTURE_SIZE));
    let resident=0, active=0, job=null, programs=null, field, light, local, source;
    let lastView='', lastScene='', arrival=0;
    function init() {
      if(programs)return;
      const shadow=link(S.shadowVert,S.shadowFrag), surface=link(S.studyVert,S.studyFrag);
      const pulse=link(S.pulseVert,S.pulseFrag), finish=link(quad,S.finishFrag);
      field=noiseVolume(gl);
      const texture=createTexture(), fb=gl.createFramebuffer();
      gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,shadowSize,shadowSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
      gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
      const valid=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      if(!valid)throw Error('Unable to allocate a shadow map.');
      light={texture,fb}; programs={shadow,surface,pulse,finish};
    }

    function upload({name,vertices,faces}) {
      const [tag,material]=name.split(':'), kind=S.kinds[material];
      const signal=material==='arbor'||material==='synapse';
      if(!kind&&!signal)throw Error('Unknown tissue: '+name);
      const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
      for(let i=0;i<vertices.length;i+=10)for(let j=0;j<3;++j){
        const x=vertices[i+j];lo[j]=Math.min(lo[j],x);hi[j]=Math.max(hi[j],x);
      }
      if(!Number.isFinite(lo[0]+lo[1]+lo[2]+hi[0]+hi[1]+hi[2]))throw Error('Invalid geometry: '+name);
      const vao=gl.createVertexArray(), vertex=gl.createBuffer();
      gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vertex);
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
      for(let slot=0;slot<3;++slot){
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot,slot===2?4:3,gl.FLOAT,false,40,slot*12);
      }
      const points=material==='synapse', index=points?null:gl.createBuffer();
      const compact=vertices.length/10<65536;
      if(index){
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,compact?new Uint16Array(faces):faces,gl.STATIC_DRAW);
      }
      gl.bindVertexArray(null);
      const count=points?vertices.length/10:faces.length;
      const type=compact?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT;
      return {tag,material,kind,signal,lo,hi,
        bytes:vertices.byteLength+faces.length*(compact?2:4),
        draw(prog){
          gl.bindVertexArray(vao);
          if(signal)gl.uniform1i(prog.Dots,points?1:0);
          else gl.uniform1i(prog.Kind,kind);
          if(points)gl.drawArrays(gl.POINTS,0,count);
          else gl.drawElements(gl.TRIANGLES,count,type,0);
        },
        free(){gl.deleteVertexArray(vao);gl.deleteBuffer(vertex);if(index)gl.deleteBuffer(index);}
      };
    }

    function store(id,meshes){
      init();
      if(!meshes.length)throw Error('Empty anatomy layer.');
      const required=meshes.reduce((s,m)=>s+m.vertices.byteLength+m.faces.byteLength,0);
      // Limit GPU residency rather than loading six dense systems alongside
      // the original full-resolution portrait on every device.
      while(cache.size && resident+required>budget){
        const oldest=cache.keys().next().value;
        for(const m of cache.get(oldest)){resident-=m.bytes;m.free();}
        cache.delete(oldest);
      }
      const group=meshes.map(upload);
      for(const m of group)resident+=m.bytes;
      cache.set(id,group);
    }
    function cancel(){
      if(!job)return;
      if(job.worker)job.worker.terminate();
      if(job.url)URL.revokeObjectURL(job.url);
      clearTimeout(job.timer);job=null;
    }
    function error(e){
      cancel();
      console.error('Detailed anatomy unavailable:',e);
      status.textContent='Using the basic model. Check the anatomy folder and WebGL support.';
      status.hidden=!active;refresh();
    }
    function choose(id,title){
      if(id===active)return;
      cancel();active=id;lastScene=lastView='';arrival=0;
      status.hidden=!id||cache.has(id);
      if(!id)return;
      if(cache.has(id)){
        const group=cache.get(id);cache.delete(id);cache.set(id,group);
        return;
      }
      if(S.generators.length!==5 || !S.studyFrag || !S.kinds){error(Error('Missing anatomy scripts.'));return;}
      status.textContent='Preparing '+title+'…';
      const current=job={};
      const finish=({meshes,error:message})=>{
        if(current!==job)return;
        cancel();
        try{
          if(message)throw Error(message);
          store(id,meshes);status.hidden=true;arrival=performance.now();refresh();
        }catch(e){error(e);}
      };
      function onPage(){
        if(current!==job)return;
        if(current.worker)current.worker.terminate();
        current.timer=setTimeout(()=>{
          if(current!==job)return;
          try{
            if(!local){local={fit};for(const register of S.generators)register(local);}
            finish({meshes:local.build(id,high,input[id])});
          }catch(e){error(e);}
        },36);
      }
      try{
        if(!source)source=workerSource(fit);
        current.url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
        const worker=current.worker=new Worker(current.url);
        worker.onmessage=e=>finish(e.data);
        worker.onerror=e=>{e.preventDefault();onPage();};
        worker.postMessage({id,high,sources:input[id]});
      }catch(e){onPage();}
    }

    function resolve(from,to){
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,from.fb);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,to.fb);
      gl.blitFramebuffer(0,0,cv.width,cv.height,0,0,cv.width,cv.height,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER,to.fb);
    }
    function draw(view){
      const {shadow,surface,pulse,finish}=programs;
      const {key,zone,tags,rot,px,shift,pivot,look,time,ppm,flow,signals,reveal,context}=view;
      const filters=tags.split(' ');
      const group=cache.get(active).filter(m=>!zone||filters.includes(m.tag)||
        (active===1&&zone===1&&(m.material==='piaA'||m.material==='piaV'))||
        (active===6&&zone===1&&m.tag==='orbit'));
      const body=group.filter(m=>!m.signal);
      const eyes=body.some(m=>m.material==='globe'||m.material==='rectus');
      const scene=key+'|'+flow;
      const changed=key!==lastView;
      const w=cv.width,h=cv.height;
      gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);
      if(changed || scene!==lastScene || eyes || flow){
        // Fit the shadow frustum to just the active tissue, not the skin.
        const span=[0,1,2].map(k=>[Math.min(...body.map(m=>m.lo[k])),Math.max(...body.map(m=>m.hi[k]))]);
        const center=span.map(([a,b])=>(a+b)*.5);
        const extent=3+.5*Math.hypot(...span.map(([a,b])=>b-a));
        function setLight(prog){
          gl.uniform3fv(prog.Center,center);gl.uniform1f(prog.Extent,extent);gl.uniform2fv(prog.Look,look);
        }
        if(changed||eyes){
          gl.bindFramebuffer(gl.FRAMEBUFFER,light.fb);gl.viewport(0,0,shadowSize,shadowSize);
          gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(shadow.pr);
          gl.uniformMatrix3fv(shadow.Rot,false,rot);setLight(shadow);
          for(const m of body)m.draw(shadow);
          gl.viewport(0,0,w,h);
        }
        const target=msaa&&msaa.ready ? msaa : selected;
        clear(target);camera(surface,rot,px,shift,pivot);setLight(surface);
        gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_3D,field);gl.uniform1i(surface.Field,4);
        activeTex(5,light.texture);gl.uniform1i(surface.LightMap,5);
        gl.uniform1f(surface.Time,time);gl.uniform1i(surface.Flow,flow?1:0);
        for(const m of body)m.draw(surface);
        if(target!==selected)resolve(target,selected);
        lastView=key;lastScene=scene;
      }
      if(signals){
        // Reuse the opaque surface and its depth. Never accumulate old traces;
        // the same clock instant produces the same image while paused.
        resolve(selected,other);
        camera(pulse,rot,px,shift,pivot);
        gl.uniform1f(pulse.Time,time);gl.uniform1f(pulse.PPM,ppm);gl.uniform2f(pulse.Pixel,1/w,1/h);
        // Preserve the hue of the discharge over pale tissue. Keep the
        // surface's coverage (including the antialiased silhouette) intact.
        gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.colorMask(true,true,true,false);
        for(const m of group)if(m.signal)m.draw(pulse);
        gl.colorMask(true,true,true,true);gl.disable(gl.BLEND);gl.depthMask(true);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindVertexArray(null);gl.disable(gl.DEPTH_TEST);
      gl.useProgram(finish.pr);
      activeTex(0,portrait.color);gl.uniform1i(finish.Head,0);
      activeTex(1,signals?other.color:selected.color);gl.uniform1i(finish.Selected,1);
      activeTex(2,selected.depth);gl.uniform1i(finish.Depth,2);
      gl.uniform1f(finish.PPM,ppm);gl.uniform1f(finish.Dist,dist);gl.uniform2f(finish.Pixel,1/w,1/h);
      gl.uniform1f(finish.Reveal,reveal);gl.uniform1f(finish.Context,context);
      gl.drawArrays(gl.TRIANGLES,0,3);
      return eyes||signals||flow;
    }
    return {choose,draw,get ready(){return active!==0&&cache.has(active);},
      get waiting(){return Boolean(job);},get arrival(){return arrival;}};
  };
})(globalThis[Symbol.for('cranial.study')]);
