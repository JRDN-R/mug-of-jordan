// J-Dog, in the original Y-up coordinate frame. The USDZ uses stored ZIP
// members. Its first part stops just before the first PNG, so a browser can
// read every original texel without downloading or parsing the USDC.
(function scan(S) {
  'use strict';
  const parts=[10429184,11264000,11264000,11259972];
  const maps=[
    ['Face', 10429184,16584952],
    ['Crown',27014208,13587198],
    ['Neck', 40601472, 3615329]
  ];
  async function asset(path) {
    const response=await fetch(path);
    if(!response.ok)throw Error('Could not load '+path+' ('+response.status+').');
    return response;
  }
  async function part(i){
    const path='models/J-Dog.usdz.00'+(i+1);
    const blob=await (await asset(path)).blob();
    if(blob.size!==parts[i])throw Error('Incomplete scan data. Reload to try again.');
    return blob;
  }
  S.unpack=async path=>{
    const response=await asset(path);
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  };

  // Concatenation preserves the complete USDZ, including archive alignment.
  const download=document.querySelector('#source');
  download.onclick=async()=>{
    download.disabled=true;
    download.textContent='Preparing USDZ…';
    try{
      const blobs=await Promise.all(parts.map((_,i)=>part(i)));
      const url=URL.createObjectURL(new Blob(blobs,{type:'model/vnd.usdz+zip'}));
      const a=document.createElement('a');
      a.download='J-Dog.usdz';a.href=url;
      document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      download.textContent='Download original USDZ (44 MB)';
    }catch(e){
      download.textContent='Download failed. Try again';
      console.warn(e);
    }finally{download.disabled=false;}
  };

  S.loadScan=async function({gl,link,attr,activeTex,createTexture,input,progress}){
    const textures={};
    const filter=gl.getExtension('EXT_texture_filter_anisotropic');
    async function loadMaps(){
      let done=0;
      const blobs=await Promise.all([1,2,3].map(async i=>{
        const blob=await part(i);
        progress('Loading the scan · '+(++done)+' of 3');
        return blob;
      }));
      const data=new Blob(blobs);
      // Decode sequentially to limit transient memory on mobile.
      for(const [name,offset,length] of maps){
        const start=offset-parts[0];
        const url=URL.createObjectURL(data.slice(start,start+length,'image/png'));
        try{
          const image=new Image();
          image.src=url;await image.decode();
          const tex=createTexture();
          gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,image);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
          if(filter)gl.texParameterf(gl.TEXTURE_2D,filter.TEXTURE_MAX_ANISOTROPY_EXT,
            Math.min(4,gl.getParameter(filter.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
          gl.generateMipmap(gl.TEXTURE_2D);
          textures[name]=tex;
        }finally{URL.revokeObjectURL(url);}
      }
    }
    const head=[];
    async function loadMesh(){
      const data=await S.unpack('models/J-Dog.mesh');
      let offset=0;
      function take(Type,n){
        const a=new Type(data,offset,n);offset+=a.byteLength;return a;
      }
      // Preserve the original float32 values. At seams a point can occur
      // more than once, once for each face-varying UV on the USD mesh.
      const contour=new Float32Array(190348*3);
      let k=0;
      for(const [texture] of maps){
        const [n,size]=take(Uint32Array,2);
        const positions=take(Float32Array,n*3);
        const vao=gl.createVertexArray();gl.bindVertexArray(vao);
        attr(positions,0,3,gl.FLOAT);
        attr(take(Float32Array,n*3),1,3,gl.FLOAT);
        attr(take(Float32Array,n*2),2,2,gl.FLOAT);
        attr(take(Uint8Array,n*4),7,4,gl.UNSIGNED_BYTE);
        const indices=take(Uint32Array,size);
        for(let j=1;j<size;j++)indices[j]+=indices[j-1];
        attr(indices,-1);gl.bindVertexArray(null);
        head.push({texture,vao,size});
        // Fit the superficial vessels to this scan in the atlas frame.
        for(let j=0;j<positions.length;j+=3){
          contour[k++]=(positions[j]*706+.48)*220;
          contour[k++]=((positions[j+1]*1000-214.5)*.706-.93)*220;
          contour[k++]=(positions[j+2]*706+2.75)*220;
        }
      }
      if(offset!==data.byteLength||k!==contour.length)throw Error('Invalid J-Dog mesh.');
      input[3].push({xyz:contour});
    }
    await Promise.all([loadMesh(),loadMaps()]);

    // Project the *current* scan once. The left iris crosses UV islands.
    // A depth-tested orthographic pass joins them without painting new eyes.
    // Coordinates on the plane are millimetres relative to (0,214.5,0).
    const projection=link(`#version 300 es
      layout(location=0) in vec3 aPosition;
      layout(location=2) in vec2 aUV;
      out vec2 uv;
      void main(){
        vec3 p=aPosition*1000.-vec3(0.,214.5,0.);
        gl_Position=vec4(p.xy/vec2(67.5,30.),-p.z/160.,1.);
        uv=aUV;
      }`,`#version 300 es
      precision highp float;
      uniform highp sampler2D uMap;
      in vec2 uv;
      out vec4 color;
      void main(){color=textureLod(uMap,uv,0.);}`);
    const eye=createTexture(),fb=gl.createFramebuffer(),depth=gl.createRenderbuffer();
    gl.texStorage2D(gl.TEXTURE_2D,12,gl.SRGB8_ALPHA8,2160,960);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,eye,0);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,2160,960);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
      throw Error('Could not project the scanned eyes.');
    gl.viewport(0,0,2160,960);gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.useProgram(projection.pr);gl.uniform1i(projection.Map,0);
    activeTex(0,textures.Face);gl.bindVertexArray(head[0].vao);
    gl.drawElements(gl.TRIANGLES,head[0].size,gl.UNSIGNED_INT,0);
    gl.bindVertexArray(null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.deleteRenderbuffer(depth);gl.deleteFramebuffer(fb);gl.deleteProgram(projection.pr);
    activeTex(0,eye);gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    return {head,textures,eye};
  };
})(globalThis[Symbol.for('cranial.study')]);
