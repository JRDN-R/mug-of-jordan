// One resident set of surfaces, used by both the studies and the close-up
// Portrait. Local scripts and blob workers share the scan and fitted anatomy.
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

  // Repeatable object-space detail for anatomical surfaces.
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

  // Record the nearest wall of the refined cranium in directions from inside
  // the vault. A thin shell of a 3D texture gives continuous filtering across
  // cube edges. This is a fit constraint, not an extra occluder: only the
  // actual triangles can hide anything and holes remain open.
  function vaultProfile(gl,vertices){
    const n=100, mid=(n-1)*.5, walls=new Uint8Array(n*n*n).fill(255);
    const [cx,cy,cz]=S.vaultCenter;
    for(let i=0;i<vertices.length;i+=10){
      const x=vertices[i]/192-cx,y=vertices[i+1]/192-cy,z=vertices[i+2]/192-cz;
      const radius=Math.hypot(x,y,z);
      if(radius<15)continue;
      const scale=(mid-1)/Math.max(Math.abs(x),Math.abs(y),Math.abs(z));
      const k=Math.round(mid+x*scale)+n*Math.round(mid+y*scale)+n*n*Math.round(mid+z*scale);
      const distance=Math.round(radius*2);
      // A one-texel footprint bridges the spacing between sampled vertices.
      for(let t=-n*n;t<=n*n;t+=n*n)for(let j=k+t-n;j<=k+t+n;j+=n){
        for(let a=j-1;a<=j+1;a++)walls[a]=Math.min(walls[a],distance);
      }
    }
    const texture=gl.createTexture(),target=gl.TEXTURE_3D;
    gl.activeTexture(gl.TEXTURE6);gl.bindTexture(target,texture);
    gl.texImage3D(target,0,gl.R8,n,n,n,0,gl.RED,gl.UNSIGNED_BYTE,walls);
    gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    return texture;
  }

  S.open = function open(options) {
    const {gl,cv,dist,fit,link,quad,camera,activeTex,createTexture,clear,msaa,
           portrait,selected,other,input,eye,torch}=options;
    const high=!(navigator.deviceMemory<=4 || (matchMedia('(pointer:coarse)').matches && (navigator.hardwareConcurrency||4)<8));
    const models=new Map(), studies=new Map();
    const shadow=link(S.shadowVert,S.shadowFrag), surface=link(S.studyVert,S.studyFrag);
    const pulse=link(S.pulseVert,S.pulseFrag), finish=link(quad,S.finishFrag);
    const field=noiseVolume(gl);
    const tileSize=Math.min(high?1024:640,Math.floor(gl.getParameter(gl.MAX_TEXTURE_SIZE)/3));
    const lightMap=createTexture(), lightFB=gl.createFramebuffer();
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,tileSize*3,tileSize*2,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER,lightFB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,lightMap,0);
    gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);
    const valid=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(!valid)throw Error('Unable to allocate a shadow map.');

    let vault;
    function upload({name,vertices,faces,lo,hi,scale}) {
      const [tag,material]=name.split(':'), kind=S.kinds[material];
      if(material==='vault')vault=vaultProfile(gl,vertices);
      const points=material==='synapse', signal=material==='arbor'||points;
      if(!kind&&!signal)throw Error('Unknown tissue: '+name);
      const vao=gl.createVertexArray(), vertex=gl.createBuffer();
      gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vertex);
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
      // Mesh.pack: position in 1/192 mm, normalized normal/tangent, and four
      // normalized signed channels with per-batch ranges. No CPU copy retained.
      for(let slot=0;slot<3;++slot){
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot,slot===2?4:3,gl.SHORT,slot!==0,20,slot*6);
      }
      if(!points){
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,faces,gl.STATIC_DRAW);
      }
      gl.bindVertexArray(null);
      const count=points?vertices.length/10:faces.length;
      const type=faces.BYTES_PER_ELEMENT===2?gl.UNSIGNED_SHORT:gl.UNSIGNED_INT;
      const nearSide=['myoface','myoneck','surfaceA','surfaceV'].includes(tag);
      const moving=['globe','scleral','rectus'].includes(material);
      const fluid=material==='blood'||material==='drop';
      if(material==='drop')lo[1]-=44; // include the fall beyond the cut in projected bounds
      const cranial=tag==='mantle'||tag==='hind'||material==='piaA'||material==='piaV'?1:
        tag==='artery'||tag==='vein'?2:0;
      return {tag,material,kind,signal,points,lo,hi,scale,vao,count,type,nearSide,moving,cranial,fluid};
    }
    function checkGPU(stage){
      const err=gl.getError();
      if(err===gl.OUT_OF_MEMORY)throw Error('Not enough graphics memory. Close other 3D tabs and reload.');
      if(err!==gl.NO_ERROR)throw Error(`WebGL error ${err} while ${stage}.`);
    }

    // Keep the cortex and its vascular surface in the same worker. A second
    // worker processes the other systems on larger devices. Send only one job
    // per worker at a time so large uncompressed models do not queue in RAM.
    let composite,preloading;
    async function buildAll(progress,slides){
      const lanes=high && navigator.hardwareConcurrency>=4 ? [[1,3],[4,2,5,6]] : [[4,2,5,6,1,3]];
      const url=URL.createObjectURL(new Blob([workerSource(fit)],{type:'text/javascript'}));
      let aborted=false;
      async function lane(ids){
        let worker,local;
        try{
          try{worker=new Worker(url);}catch{ /* Restricted file: viewer. */ }
          for(const id of ids){
            let reply;
            if(worker){
              try{
                reply=await new Promise((resolve,reject)=>{
                  worker.onmessage=e=>resolve(e.data);
                  worker.onerror=e=>{e.preventDefault();reject(Error(e.message));};
                  worker.onmessageerror=reject;
                  worker.postMessage({id,high,sources:input[id]});
                });
              }catch{
                worker.terminate();worker=null;
              }
            }
            if(!worker){
              // The fallback still builds the *detailed* meshes at startup.
              await new Promise(resolve=>setTimeout(resolve,16));
              if(!local){local={fit};for(const register of S.generators)register(local);}
              if(id===3&&!local.corticalSurface)local.build(1,high,input[1]);
              reply={meshes:local.build(id,high,input[id])};
            }
            if(aborted)return;
            if(reply.error)throw Error(reply.error);
            if(!reply.meshes.length)throw Error('Missing anatomy in system '+id);
            models.set(id,reply.meshes.map(upload));
            checkGPU('preloading system '+id);
            progress(id,models.size);
          }
        }finally{if(worker)worker.terminate();}
      }
      try{await Promise.all(lanes.map(lane));}
      catch(e){aborted=true;throw e;}
      finally{URL.revokeObjectURL(url);}
      input.length=0;
      // Do not borrow globes or vessels here: each has its own pass. The
      // weights act on premultiplied coverage, not on individual triangles.
      composite=[[5,1],[1,.89],[6,.73],[2,.84],[3,.71],[4,.96]].map(([layer,weight],i)=>
        ({layer,...makeScene(models.get(layer),weight,i)}));
      // Prepare and validate every menu selection before unlocking the UI.
      for(let layer=1;layer<slides.length;++layer){
        slides[layer].forEach((slide,zone)=>isolated({layer,zone,tags:slide[1]}));
      }
    }
    function preload(slides,progress){return preloading??=buildAll(progress,slides);}

    function makeScene(group,weight=0,tile=0){
      const body=group.filter(m=>!m.signal), signals=group.filter(m=>m.signal);
      if(!body.length)throw Error('Empty structure selection.');
      const span=[0,1,2].map(k=>[Math.min(...body.map(m=>m.lo[k])),Math.max(...body.map(m=>m.hi[k]))]);
      const center=span.map(([a,b])=>(a+b)*.5);
      const extent=3+.5*Math.hypot(...span.map(([a,b])=>b-a));
      const eyes=body.some(m=>m.moving);
      const x=tile%3,y=Math.floor(tile/3),s=weight?1:2;
      const viewport=[x*tileSize,y*tileSize,s*tileSize,s*tileSize];
      return {body,signals,center,extent,eyes,weight,viewport,tile:[x/3,y/2,s/3,s/2]};
    }
    function isolated({layer,zone,tags}){
      const key=layer+':'+zone;
      if(!studies.has(key)){
        const filters=tags.split(' ');
        // Keep layers independent. Only the explicit Neuro > Supply study
        // borrows vessels, so switching Vessels or Vision off removes them.
        const source=layer===1&&zone===3?3:layer;
        const group=models.get(source).filter(m=>!zone||filters.includes(m.tag));
        studies.set(key,makeScene(group));
      }
      return studies.get(key);
    }
    // Assemble one unweighted scene. The focus filter applies only to its own
    // system. Outside-first submission saves fragment work; depth, not the
    // order in which buttons were pressed, decides the visible surface.
    function specimen(view){
      const key='specimen:'+view.selection;
      if(!studies.has(key)){
        const group=[];
        for(const id of [6,5,4,2,3,1]){
          if(!view.layers.has(id))continue;
          if(view.zone&&id===view.layer){
            const focus=isolated(view);
            group.push(...focus.body,...focus.signals);
          }else group.push(...models.get(id));
        }
        const scene=makeScene(group);
        scene.enclosed=scene.body.some(m=>m.material==='vault');
        studies.set(key,scene);
      }
      return studies.get(key);
    }
    function bindVault(prog){
      gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_3D,vault);gl.uniform1i(prog.Vault,6);
    }
    function issue(m,prog,scene){
      gl.bindVertexArray(m.vao);
      gl.uniform1i(prog.Cranial,scene.enclosed?m.cranial:0);
      if(prog!==shadow)gl.uniform4fv(prog.DataScale,m.scale);
      if(m.signal)gl.uniform1i(prog.Dots,m.points?1:0);
      else gl.uniform1i(prog.Kind,m.kind);
      if(m.points)gl.drawArrays(gl.POINTS,0,m.count);
      else gl.drawElements(gl.TRIANGLES,m.count,m.type,0);
    }
    function setLight(prog,scene,view,look=view.look){
      let {center,extent}=scene, lamp=[0,0,0];
      if(view.realistic){
        // Keep the emitter at the torch's resting position as the model
        // rotates. Neither panning nor focusing changes the incident light.
        const [x,y,z]=center,r=lightRot;
        lamp=torch.map((t,i)=>t-r[i]*x-r[i+3]*y-r[i+6]*z);
        const d=Math.hypot(...lamp);
        // Tight perspective frustum for smaller studies. The full head and
        // neck fit in a wider cone aimed at the atlas origin.
        if(extent<d*.75)extent=extent/Math.sqrt(d*d-extent*extent);
        else{center=[0,0,0];lamp=torch;extent=1.35;}
      }
      bindVault(prog);
      gl.uniform1i(prog.Realistic,view.realistic?1:0);gl.uniform3fv(prog.Lamp,lamp);
      gl.uniform3fv(prog.Center,center);gl.uniform1f(prog.Extent,extent);gl.uniform2fv(prog.Look,look);
    }
    function bindField(prog){
      gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_3D,field);gl.uniform1i(prog.Field,4);
    }
    // A full square for a study or six independent tiles for the reveal. Reuse
    // the light-space transforms through zoom, pan and small idle movements.
    let lightKey='',lightRot,lightLook,lastScene='';
    function shadows(scenes,view){
      const key=(view.realistic?'specimen:':'')+(view.selection||'portrait');
      const tolerance=view.layer ? .00001 : .047;
      const changed=key!==lightKey||view.rot.some((x,i)=>Math.abs(x-lightRot[i])>tolerance);
      const gazeChanged=changed||view.look.some((x,i)=>Math.abs(x-lightLook[i])>.19);
      if(!changed && (!gazeChanged || !scenes.some(s=>s.eyes)))return;
      if(changed){lightRot=view.rot;lightKey=key;}
      lightLook=view.look;
      gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);
      gl.bindFramebuffer(gl.FRAMEBUFFER,lightFB);gl.useProgram(shadow.pr);
      gl.uniformMatrix3fv(shadow.Rot,false,lightRot);
      if(changed)gl.clear(gl.DEPTH_BUFFER_BIT);
      for(const scene of scenes){
        if(!changed&&!scene.eyes)continue;
        gl.viewport(...scene.viewport);
        if(!changed){
          gl.enable(gl.SCISSOR_TEST);gl.scissor(...scene.viewport);gl.clear(gl.DEPTH_BUFFER_BIT);gl.disable(gl.SCISSOR_TEST);
        }
        setLight(shadow,scene,view,lightLook);
        // The cached map contains the solid anatomy, not the drop templates.
        for(const m of scene.body)if(!m.fluid)issue(m,shadow,scene);
      }
      gl.viewport(0,0,cv.width,cv.height);
    }
    function resolve(from,to,rect=[0,0,cv.width,cv.height]){
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,from.fb);gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,to.fb);
      gl.blitFramebuffer(...rect,...rect,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
      if(from===msaa)gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER,[gl.DEPTH_ATTACHMENT,gl.COLOR_ATTACHMENT0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER,to.fb);
    }
    // Bound the expensive resolve and contact shading to the on-screen tissue
    // in each Portrait pass. Allow for moving attachments, sparks and AO taps.
    function inFrame(m,view,rect){
      const {lo,hi}=m,{rot:r,pivot:p,ppm,shift}=view;
      const x=(lo[0]+hi[0])*.5-p[0],y=(lo[1]+hi[1])*.5-p[1],z=(lo[2]+hi[2])*.5-p[2];
      const a=(hi[0]-lo[0])*.5+2,b=(hi[1]-lo[1])*.5+2,c=(hi[2]-lo[2])*.5+2;
      const d=dist*1000,depth=d-(r[2]*x+r[5]*y+r[8]*z);
      const spread=Math.abs(r[2])*a+Math.abs(r[5])*b+Math.abs(r[8])*c;
      const near=Math.max(1,depth-spread),far=depth+spread;
      for(let i=0;i<2;++i){
        const t=r[i]*x+r[i+3]*y+r[i+6]*z, w=Math.abs(r[i])*a+Math.abs(r[i+3])*b+Math.abs(r[i+6])*c;
        const size=i?cv.height:cv.width,origin=(1+shift[i])*size*.5;
        const left=Math.max(0,Math.floor(origin+(t-w)*ppm*d/(t<w?near:far))-44);
        const right=Math.min(size,Math.ceil(origin+(t+w)*ppm*d/(t>-w?near:far))+44);
        if(right<=left)return false;
        rect[i]=Math.min(rect[i],left);rect[i+2]=Math.max(rect[i+2],right);
      }
      return true;
    }
    function paint(scene,view){
      const rect=[cv.width,cv.height,0,0];
      const visible=scene.body.filter(m=>(!m.fluid||(view.layer&&view.flow))&&
        (view.realistic||inFrame(m,view,rect)));
      if(scene.weight&&!visible.length)return null;
      const target=msaa?.ready?msaa:selected;
      gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);
      clear(target);camera(surface,view.rot,view.px,view.shift,view.pivot);setLight(surface,scene,view);
      activeTex(3,eye);gl.uniform1i(surface.Eye,3);
      bindField(surface);activeTex(5,lightMap);gl.uniform1i(surface.LightMap,5);
      gl.uniformMatrix3fv(surface.LightRot,false,lightRot);gl.uniform4fv(surface.Tile,scene.tile);
      gl.uniform1f(surface.Time,view.time);gl.uniform1i(surface.Flow,view.flow?1:0);
      gl.uniform1i(surface.Dark,view.dark?1:0);
      for(const m of visible){
        gl.uniform1i(surface.NearSide,scene.weight&&m.nearSide?1:0);
        issue(m,surface,scene);
      }
      if(target!==selected)resolve(target,selected,scene.weight?rect:undefined);
      return rect;
    }
    function activity(scene,view){
      gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);
      camera(pulse,view.rot,view.px,view.shift,view.pivot);
      bindVault(pulse);gl.uniform1i(pulse.Realistic,view.realistic?1:0);
      gl.uniform1f(pulse.Time,view.time);gl.uniform1f(pulse.PPM,view.ppm);gl.uniform2f(pulse.Pixel,1/cv.width,1/cv.height);
      gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.colorMask(true,true,true,false);
      for(const m of scene.signals)issue(m,pulse,scene);
      gl.colorMask(true,true,true,true);gl.disable(gl.BLEND);gl.depthMask(true);
    }
    function present(view,color,weight=0,shaded=false){
      gl.bindFramebuffer(gl.FRAMEBUFFER,weight?other.fb:null);
      gl.bindVertexArray(null);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.useProgram(finish.pr);
      activeTex(0,portrait.color);gl.uniform1i(finish.Head,0);
      activeTex(1,color);gl.uniform1i(finish.Selected,1);
      activeTex(2,selected.depth);gl.uniform1i(finish.Depth,2);
      gl.uniform1f(finish.PPM,view.ppm);gl.uniform1f(finish.Dist,dist);gl.uniform2f(finish.Pixel,1/cv.width,1/cv.height);
      gl.uniform1f(finish.Reveal,view.reveal);gl.uniform1f(finish.Weight,weight);
      gl.uniform1f(finish.PortraitOpacity,view.portraitOpacity??0);
      gl.uniform1i(finish.Shaded,shaded?1:0);gl.uniform1i(finish.Realistic,view.realistic?1:0);
      gl.uniform1f(finish.Torch,view.dark?view.pulse:0);
      if(weight){gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);}
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.disable(gl.BLEND);
    }
    function draw(view){
      if(!view.realistic&&view.layers.size>1){
        const scenes=composite.filter(s=>view.layers.has(s.layer)).map(s=>{
          if(!view.zone||s.layer!==view.layer)return s;
          // Preserve the system's shadow tile when focusing a subset of it.
          const {weight,viewport,tile}=s;
          return {...isolated(view),weight,viewport,tile};
        });
        // With no moving tissue we can vary the light on the resolved
        // image without rerendering every mesh in the stack.
        const animated=view.flow||scenes.some(s=>s.eyes||(view.signals&&s.signals.length));
        const key=view.key+'|'+view.flow+'|'+view.signals;
        if(animated||lastScene!==key){
          renderAnatomy(view,scenes);
          lastScene=key;
        }
        present(view,other.color,0,true);
        return view.dark||animated;
      }
      // One shadow map, one depth clear and one resolve for the entire
      // specimen. Optional signals test against that same combined depth.
      const scene=view.realistic?specimen(view):isolated(view), key=view.key+'|'+view.flow;
      if(lastScene!==key||(!view.realistic&&scene.eyes)||view.flow){
        shadows([scene],view);paint(scene,view);lastScene=key;
      }
      const flash=view.signals&&scene.signals.length>0;
      if(flash){resolve(selected,other);activity(scene,view);}
      present(view,flash?other.color:selected.color);
      return view.dark||scene.eyes||flash||view.flow;
    }
    function renderAnatomy(view,scenes=composite){
      lastScene='';shadows(scenes,view);clear(other);
      // Independent depth for each system, then one blend per visible surface.
      // Never apply opacity per triangle, or the densest tissue wins.
      for(const scene of scenes){
        const bounds=paint(scene,view);
        if(!bounds)continue;
        const [x,y,right,top]=bounds;
        gl.enable(gl.SCISSOR_TEST);gl.scissor(x,y,right-x,top-y);
        if(view.signals&&scene.signals.length)activity(scene,view);
        present(view,selected.color,scene.weight);
        gl.disable(gl.SCISSOR_TEST);
      }
    }
    async function warmup(){
      // Run the actual depth, lighting, activity and resolve passes behind the
      // loader, then yield while the GPU finishes instead of stalling a click.
      const px=dist*Math.min(cv.clientWidth/.175,cv.clientHeight/.276);
      renderAnatomy({layer:0,zone:0,rot:[1,0,0,0,1,0,0,0,1],pivot:[2,-15,0],px,shift:[0,0],
        look:[0,0],time:0,ppm:px*cv.width/(cv.clientWidth*dist*1000),flow:true,signals:true,reveal:1,portraitOpacity:0});
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      const sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
      gl.flush();
      if(sync){
        try{
          while(gl.clientWaitSync(sync,0,0)===gl.TIMEOUT_EXPIRED){
            await new Promise(resolve=>setTimeout(resolve,12));
          }
        }finally{gl.deleteSync(sync);}
      }
      checkGPU('preparing the detailed portrait');
    }
    return {preload,warmup,draw,renderAnatomy};
  };
})(globalThis[Symbol.for('cranial.study')]);
