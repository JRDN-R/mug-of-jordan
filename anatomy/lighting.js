// Both the individual systems and the Portrait reveal use these WebGL 2
// programs. The scanned head retains its own skin lighting and expressions.
(function lighting(S) {
  'use strict';
  // Fixed 100 mm near plane, infinite far plane. Zoom only changes focal
  // length. Even with the pivot on a peripheral landmark the entire head fits
  // between the planes. Contact shading must invert this same projection.
  S.cameraDepth=`
const float CAMERA_NEAR=.1;
float clipZ(float d){return d-2.*CAMERA_NEAR;}
float distanceMM(float depth){return CAMERA_NEAR*1000./max(.00001,1.-depth);}
`;
  const common = `#version 300 es
precision highp float;
precision highp int;
${S.constants}
${S.gaze}
uniform mat3 uRot;
uniform vec3 uCenter,uLamp;
uniform vec2 uLook;
uniform float uExtent;
uniform int uKind;
uniform bool uRealistic;
const vec3 KEY=vec3(-.51037,.63199,.58313);
const float LIGHT_NEAR=8.;
vec3 lightFrame(vec3 p){
  vec3 axis=uRealistic?normalize(uLamp):KEY;
  vec3 right=normalize(vec3(axis.z,0.,-axis.x));
  return vec3(dot(p,right),dot(p,cross(axis,right)),-dot(p,axis));
}
`;
  S.vaultCenter=[.8,30,-10];
  const registration=`
uniform highp sampler3D uVault;
uniform int uCranial;
// Constrain only the independently generated intracranial surfaces. Use the
// same fit for the pial tree, neural activity and their cast shadows.
vec3 registered(vec3 p){
  if(uCranial==0)return p;
  vec3 r=p-vec3(${S.vaultCenter.join(',')});
  float major=max(max(abs(r.x),abs(r.y)),abs(r.z));
  float scale=.5-1.5/float(textureSize(uVault,0).x);
  float wall=127.5*textureLod(uVault,.5+r*(scale/max(.01,major)),0.).r;
  float radius=length(r);
  // Soft limit with a small clearance. Leave the cord and exiting branches
  // unconstrained at the skull base, and leave unmeasured rays alone.
  float w=uCranial==2?smoothstep(1.,14.,p.y):smoothstep(-44.,-25.,p.y);
  float excess=max(0.,radius+2.6-wall);
  float inset=excess*excess/(excess+1.4);
  return p-r*(w*inset/max(1.,radius));
}`;
  const attributes = `
${registration}
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aData;
vec3 position(inout vec3 n){
  vec3 p=registered(aPosition/192.);
  if(uKind==GLOBE || uKind==SCLERAL || uKind==RECTUS){
    vec3 pole=eyeCenter(p.x);
    mat3 g=gaze(uLook);
    float w=uKind==RECTUS ? smoothstep(54.,68.,p.z)*.71 : 1.;
    p=mix(p,pole+g*(p-pole),w); n=mix(n,g*n,w);
  }
  return p;
}`;
  S.shadowVert=common+attributes+`
void main(){
  vec3 n=aNormal;
  vec3 q=lightFrame(uRot*(position(n)-uCenter)-uLamp);
  gl_Position=uRealistic?vec4(q.xy/uExtent,q.z-2.*LIGHT_NEAR,q.z):vec4(q/uExtent,1.);
}`;
  S.shadowFrag=`#version 300 es
precision highp float;
void main(){}
`;
  S.studyVert=common+attributes+S.cameraDepth+`
uniform vec3 uPivot;
uniform float uDist;
uniform vec2 uScale,uShift;
uniform mat3 uLightRot;
uniform vec4 uDataScale;
uniform float uTime;
uniform bool uFlow;
out vec3 vP,vNormal,vView,vLight;
out vec4 vM;
// Pendant fluid stretches under its weight, pinches off and falls. The same
// model-space attachment survives rotation, close focus and a paused clock.
vec3 drain(vec3 p,vec4 data,inout vec3 n){
  vec3 origin=p-data.xyz;
  bool vein=data.w<0.;
  float reach=abs(data.w);
  float period=vein?1.396:1.071;
  float phase=fract(uTime/period+(origin.x<0.?.36:.04)+(origin.z<-15.?.48:vein?.21:0.));
  float grow=smoothstep(.02,.66,phase);
  float pinch=smoothstep(.48,.68,phase)-smoothstep(.68,.80,phase);
  vec3 scale;
  if(uKind==BLOOD){
    float tip=smoothstep(.3,.91,-data.y/reach);
    float width=1.-.61*pinch*tip;
    scale=vec3(width,.66+.34*(grow-smoothstep(.68,.81,phase)),width);
  }else{
    float dt=max(0.,phase-.68)*period;
    float fall=dt*(16.+545.*dt);
    float size=smoothstep(.015,.57,phase)*(1.-smoothstep(19.,32.,fall));
    float stretch=1.+.55*pinch;
    scale=size*vec3(inversesqrt(stretch),stretch,inversesqrt(stretch));
    origin.y-=reach*(.66+.34*grow)+.87*length(data.xyz)*scale.y*grow+fall;
  }
  n/=max(scale,vec3(.001));
  return origin+scale*data.xyz;
}
void main(){
  vec3 n=aNormal,h=position(n);
  vM=aData*uDataScale;
  bool liquid=uKind==BLOOD || uKind==DROP;
  if(liquid)h=drain(h,vM,n);
  if(uRealistic && uFlow && (uKind==ARTERY || uKind==PIAA)){
    // A small pressure wave follows the transit times of the arterial tree.
    float age=fract((uTime-vM.x)/1.071+.14)-.14;
    h+=n*(.036*vM.y*exp(-age*age*85.));
  }
  vec3 p=uRot*(h*.001-uPivot);
  float d=uDist-p.z;
  gl_Position=vec4(p.xy*uScale+uShift*d,clipZ(d),d);
  vP=liquid?h:aPosition/192.; vNormal=uRot*n; vView=vec3(-p.xy,d);
  vLight=uLightRot*(h-uCenter)-uLamp;
}`;
  S.studyFrag=common+`
precision highp sampler3D;
precision highp sampler2DShadow;
in vec3 vP,vNormal,vView,vLight;
in vec4 vM;
uniform sampler3D uField;
uniform sampler2DShadow uLightMap;
uniform vec4 uTile;
uniform float uTime;
uniform bool uFlow,uNearSide,uDark;
out vec4 frag;
${S.materialSource}

// Project a scalar displacement into the actual tangent plane (including
// rotated eyes). Derivative filtering keeps the pore relief stable on zoom.
vec3 relief(vec3 n,float h){
  vec3 a=-1000.*dFdx(vView), b=-1000.*dFdy(vView);
  vec3 r=cross(b,n), s=cross(n,a);
  float det=dot(a,r);
  vec3 g=(r*dFdx(h)+s*dFdy(h))*sign(det)/max(.000001,abs(det));
  return normalize(n-g/(1.+length(g)*.66));
}
float visibility(vec3 n) {
  vec3 local=lightFrame(n), p=lightFrame(vLight);
  // The torch is a nearby source, not an orthographic sun. Filter on the
  // receiver plane in mm, then project each depth into the shadow map.
  float span=uRealistic?uExtent*p.z:uExtent;
  float tilt=uRealistic?dot(local.xy,p.xy)/p.z:0.;
  vec2 slope=local.xy/max(.45,-local.z-tilt);
  float pitch=2.*span/(float(textureSize(uLightMap,0).x)*uTile.z);
  float bias=.048+pitch*(.83+min(1.6,length(slope))*.56);
  float radius=clamp(span*(uRealistic?.0054:.0076),.31,1.24);
  vec2 arm=vec2(.92,.39);
  float sum=0.;
  // In Portrait the six systems have separate tiles in the same shadow atlas.
  int taps=uTile.w<.75 ? 8 : 15;
  for(int i=0;i<taps;++i){
    vec2 delta=radius*arm*sqrt((float(i)+.45)/float(taps));
    float z=p.z+dot(delta,slope)-bias;
    vec3 q=vec3(.5+(p.xy+delta)*(.5/span),uRealistic?1.-LIGHT_NEAR/z:.5+.5*z/span);
    q.xy=uTile.xy+clamp(q.xy,.001,.999)*uTile.zw;
    sum+=texture(uLightMap,q);
    arm=mat2(-.73737,.67549,-.67549,-.73737)*arm;
  }
  return sum/float(taps);
}
vec3 diffuse(float cosine,float amount){
  vec3 width=amount*vec3(.48,.279,.21)+.045;
  vec3 x=(vec3(cosine)+width)/(1.+width);
  return .5*(x+sqrt(x*x+.009));
}
// Dielectric GGX with correlated Smith masking. The finite light size is
// included in alpha; a second film lobe gives moist surfaces their wet edge.
float specular(vec3 n,vec3 v,vec3 l,float rough,float source){
  vec3 h=normalize(v+l);
  float nl=sat(dot(n,l)),nv=max(.025,dot(n,v)),nh=sat(dot(n,h));
  float a2=sq(rough*rough)+source*source;
  float D=a2/(3.141593*sq(nh*nh*(a2-1.)+1.));
  float V=.5/max(.0001,nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2));
  float F=.038+.962*pow(1.-sat(dot(v,h)),5.);
  return nl*D*V*F;
}
vec3 displayColor(vec3 c){
  c=max(vec3(0.),c);
  vec3 over=max(c-.79,vec3(0.));
  c=min(c,.79)+.21*over/(.21+over);
  return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));
}
// Warm, finite side light against a dark room. A broad cool reflection above
// the specimen picks out moist ridges without lifting every shadow to grey.
vec3 specimenLight(Tissue m,vec3 base,vec3 n,vec3 v,float shadow){
  vec3 lamp=-normalize(vLight);
  float energy=30500./(dot(vLight,vLight)+7100.);
  vec3 soft=normalize(vec3(.12,.39,1.)),rim=normalize(vec3(.71,.65,-.52));
  float facing=sat(dot(base,soft)),nv=sat(dot(n,v)),occ=sat(m.cavity);
  vec3 ambient=mix(vec3(.014,.009,.007),vec3(.026,.030,.041),.5+.5*base.y);
  ambient+=vec3(.096,.087,.085)*pow(facing,1.62);
  ambient+=vec3(.088,.106,.142)*pow(sat(dot(base,rim)),2.8);
  vec3 incident=energy*vec3(1.,.595,.349)*diffuse(dot(base,lamp),m.scatter*.84);
  vec3 bounce=vec3(.054,.016,.011)*m.scatter*(1.-shadow);
  vec3 light=ambient+incident*(shadow+bounce);
  vec3 color=m.pigment*light*(1.-occ*vec3(.78,.89,.93));

  // A broad reflection from the tissue and a second, tighter one from its
  // moisture film. Keep glints out of the primary light's cast shadows.
  float rough=clamp(m.roughness,.135,.86);
  float film=.72*specular(n,v,lamp,rough,.128)+.28*specular(n,v,lamp,.63*rough,.049);
  vec3 gloss=vec3(1.,.75,.53)*film*energy*shadow;
  gloss+=vec3(.147,.161,.186)*specular(n,v,soft,rough,.137);
  gloss+=vec3(.24,.27,.33)*specular(n,v,rim,rough,.108);
  vec3 env=reflect(-v,n);
  float fresnel=.021+.979*pow(1.-nv,5.);
  gloss+=vec3(.118,.138,.163)*fresnel*sq(sat(.44+.56*env.y));
  if(uKind==GLOBE){
    // The iris texture already contains the original corneal reflection.
    float iris=smoothstep(7.7,8.41,vM.z)*(1.-smoothstep(4.75,5.16,length(vM.xy)));
    gloss*=1.-.89*iris;
  }
  return color+gloss*m.wet*sq(1.-.76*occ);
}
void main(){
  vec3 v=normalize(vView), geom=vNormal*inversesqrt(max(1.e-12,dot(vNormal,vNormal)));
  if(dot(geom,geom)<.01)geom=v;
  if(dot(geom,v)<0.)geom=-geom;
  Tissue m=tissue(vP,geom,v);
  vec3 n=relief(geom,m.height);
  vec3 base=normalize(mix(n,geom,.28));
  float nv=sat(dot(n,v)), shadow=visibility(geom);
  if(uRealistic){
    // No neck fade or view-dependent removal of the far cheek/scalp.
    frag=vec4(displayColor(specimenLight(m,base,n,v,shadow)),1.);
    return;
  }
  vec3 fill=normalize(vec3(.78,.17,.54)), rim=normalize(vec3(.68,.63,-.56));
  float occ=sat(m.cavity), scatter=m.scatter;
  vec3 occlusion=1.-occ*mix(vec3(.84),vec3(.662,.821,.872),scatter);
  vec3 ambient=mix(vec3(.159,.104,.087),vec3(.217,.246,.291),.54+.46*base.y);
  vec3 transmission=vec3(.058,.019,.012)*scatter;
  vec3 sunlight=mix(vec3(.115)+transmission,vec3(1.),shadow);
  vec3 light=ambient+vec3(.986,.916,.826)*sunlight*diffuse(dot(base,KEY),scatter);
  light+=vec3(.221,.246,.289)*diffuse(dot(base,fill),scatter*.83);
  light+=vec3(.473,.527,.619)*pow(sat(dot(base,rim)),2.21);
  light+=vec3(.21,.133,.092)*pow(sat(dot(base,vec3(-.926,-.17,-.334))),2.22);
  light+=transmission*sq(1.-nv);
  vec3 color=m.pigment*light*occlusion;
  float rough=clamp(m.roughness,.115,.89);
  float film=.81*specular(n,v,KEY,rough,.157)+.19*specular(n,v,KEY,rough*.48,.054);
  vec3 gloss=shadow*film*vec3(1.,.967,.928)*1.43;
  gloss+=vec3(.285,.32,.381)*specular(n,v,fill,rough,.166);
  gloss+=vec3(.684,.758,.844)*specular(n,v,rim,rough,.195);
  vec3 env=reflect(-v,n);
  float sky=.5+.5*env.y;
  float fresnel=.027+.973*pow(1.-nv,4.8);
  gloss+=mix(vec3(.055,.032,.026),vec3(.32,.361,.425),sky)*fresnel;
  if(uKind==GLOBE){
    // The scan already contains catchlights. Retain only a soft film
    // highlight at grazing angles, without a second artificial reflection.
    float iris=smoothstep(7.7,8.41,vM.z)*(1.-smoothstep(4.75,5.16,length(vM.xy)));
    color=mix(color,m.pigment*mix(.48,1.,shadow),.75*iris);
    gloss*=.22*(1.-.93*iris);
  }
  color+=gloss*m.wet*sq(1.-.91*occ);
  if(uDark){
    // Keep the tissues distinct under a gentler version of the side light.
    float warm=sat(dot(base,normalize(vec3(-.87,.02,.54))))*mix(.48,1.,shadow);
    color*=vec3(.54,.52,.53)+vec3(.61,.36,.14)*warm;
  }
  // Keep the roots and their liquid continuous below the neck vignette.
  bool outlet=uKind==ARTERY || uKind==VEIN || uKind==BLOOD || uKind==DROP;
  float opacity=outlet?1.:smoothstep(-142.,-109.,vP.y);
  // In the composite, keep the far cheek and scalp from printing through
  // the near side of the head. Isolated views still show the complete tree.
  if(uNearSide){
    vec3 dir=transpose(uRot)*vec3(0.,0.,1.);
    float depth=dot(dir.xz,vP.xz+vec2(0.,6.));
    opacity*=mix(smoothstep(-51.,-32.,depth),1.,smoothstep(.79,.87,abs(dir.y)));
    if(opacity<.002)discard;
  }
  frag=vec4(displayColor(color)*opacity,opacity);
}`;

  // Each branch carries the arrival time of the action potential. Billboards
  // have separate white-hot cores and diffuse tails, depth-tested against the
  // convolutions. The same timebase drives the terminal synapse flashes.
  S.pulseVert=`#version 300 es
precision highp float;
${S.cameraDepth}
${registration}
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aTangent;
layout(location=2) in vec4 aData;
uniform mat3 uRot;
uniform vec3 uPivot;
uniform vec2 uScale,uShift,uPixel;
uniform vec4 uDataScale;
uniform float uDist,uTime,uPPM;
uniform bool uDots,uRealistic;
out vec4 vTrace;
void main(){
  vec3 p=uRot*(registered(aPosition/192.)*.001-uPivot);
  float d=uDist-p.z;
  // No overlay depth bias in the specimen: even fine vessels can occlude it.
  gl_Position=vec4(p.xy*uScale+uShift*d,clipZ(d)-(uRealistic?0.:.000094),d);
  vec4 trace=aData*uDataScale;
  float seed=trace.y;
  float period=4.27+2.94*fract(seed*1.61);
  float age=mod(uTime+seed-trace.x+.174,period)-.174;
  float energy=abs(trace.z);
  float head=exp(-pow(abs(age)*27.,2.));
  float start=smoothstep(-.049,.001,age);
  float tail=start*exp(-max(0.,age)*7.6);
  float echo=.34*exp(-pow(abs(age-.147)*38.,2.))*step(.59,fract(seed*4.618));
  float intensity=energy*(.92*head+.71*tail+echo);
  float pp=uPPM*uDist/d;
  if(!uDots){
    vec3 dir=uRot*aTangent;
    vec2 xy=dir.xy+p.xy*dir.z/d;
    vec2 side=normalize(vec2(-xy.y,xy.x)+vec2(.00001));
    float size=clamp(pp*energy*(.39+.19*head),1.36,9.);
    gl_Position.xy+=side*(sign(trace.z)*size)*2.*uPixel*d;
    gl_PointSize=1.;
  }else gl_PointSize=clamp((5.+pp*2.33)*(energy+.48*head),3.,82.);
  vTrace=vec4(sign(trace.z),intensity,fract(trace.w+.18*trace.x),head);
}`;
  S.pulseFrag=`#version 300 es
precision highp float;
in vec4 vTrace;
uniform bool uDots;
out vec4 frag;
void main(){
  if(vTrace.y<.008)discard;
  float d=uDots?2.*length(gl_PointCoord-.5):abs(vTrace.x);
  if(d>1.)discard;
  float h=vTrace.z;
  vec3 hue=h<.33 ? vec3(.12,.786,1.14) : h<.57 ? vec3(.523,.188,1.04) : h<.79 ? vec3(1.01,.546,.102) : vec3(.09,.95,.658);
  float glow=exp(-d*d*(uDots?5.4:4.6)),core=exp(-d*d*(uDots?67.:24.));
  float envelope=min(1.,vTrace.y);
  float aura=glow*envelope*(uDots?.57:.87);
  float arc=core*envelope*(.69+.31*vTrace.w);
  vec3 light=mix(hue*aura,vec3(1.,.995,.97),arc);
  frag=vec4(light,min(.93,.79*aura+.51*arc));
}`;

  S.finishFrag=`#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
uniform sampler2D uHead,uSelected;
uniform highp sampler2D uDepth;
uniform vec2 uPixel;
uniform float uReveal,uPortraitOpacity,uPPM,uDist,uWeight;
uniform bool uShaded,uRealistic;
uniform float uTorch;
out vec4 frag;
${S.cameraDepth}
float depthMM(vec2 pos){return distanceMM(texture(uDepth,pos).r);}
float slope(float a,float b){return abs(a)<abs(b)?a:b;}
float contact(float z){
  float pitch=z/(uDist*1000.*uPPM);
  vec2 dx=vec2(uPixel.x,0.),dy=vec2(0.,uPixel.y);
  vec3 n=normalize(vec3(slope(depthMM(uv+dx)-z,z-depthMM(uv-dx)),
                        slope(depthMM(uv+dy)-z,z-depthMM(uv-dy)),pitch));
  vec2 dir=vec2(.89443,.44721);
  float ao=0.;
  int taps=uWeight>0. ? 8 : 16;
  for(int i=0;i<taps;++i){
    float r=(float(i)+.5)/float(taps);
    float pixels=1.35+min(39.,8.17/pitch)*r*r;
    vec3 delta=vec3(dir*(pitch*pixels),z-depthMM(uv+dir*pixels*uPixel));
    float dist=length(delta);
    float hemisphere=dot(n,delta)/max(.001,dist);
    ao+=max(0.,hemisphere-.084)*(1.-smoothstep(1.8,12.,dist));
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
  }
  return clamp(ao*(1.072/float(taps)),0.,.5);
}
void main(){
  vec4 surface=texture(uSelected,uv);
  // Only the illustration stack has already been shaded per layer. The
  // specimen uses the nearest depth across all systems for contact shadows.
  if(!uShaded && surface.a>.28){
    float z=depthMM(uv);
    float occlusion=z<1000.?contact(z):0.;
    surface.rgb*=1.-vec3(.803,.976,1.021)*occlusion*(uRealistic?1.27:1.);
  }
  // Intermediate illustration passes must not accumulate copies of the skin.
  if(uWeight>0.){frag=surface*uWeight;return;}
  float falloff=smoothstep(.09,.81,length((uv-.5)*vec2(1.,1.07)));
  bool night=uTorch>0.;
  vec3 bg=night?vec3(0.):mix(vec3(1.,.996,.973),vec3(.892,.915,.911),falloff);
  if(uRealistic)surface.rgb*=1.+(uTorch-1.)*vec3(.39,.28,.18);
  else if(night)surface.rgb*=1.+(uTorch-1.)*(1.-uv.x)*vec3(.48,.34,.21);
  vec3 result=mix(bg,surface.rgb+bg*(1.-surface.a),uReveal);
  // The depth-tested scan is premultiplied, including eyes and silhouette
  // coverage. Apply its opacity exactly once over the resolved anatomy.
  if(uPortraitOpacity>0.){
    vec4 skin=texture(uHead,uv)*uPortraitOpacity;
    result=skin.rgb+result*(1.-skin.a);
  }
  frag=vec4(result,1.);
}`;
})(globalThis[Symbol.for('cranial.study')]);
