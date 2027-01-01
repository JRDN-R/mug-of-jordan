// Both the individual systems and the Portrait reveal use these WebGL 2
// programs. The scanned head retains its own skin lighting and expressions.
(function lighting(S) {
  'use strict';
  const common = `#version 300 es
precision highp float;
precision highp int;
${S.constants}
${S.gaze}
uniform mat3 uRot;
uniform vec3 uCenter;
uniform vec2 uLook;
uniform float uExtent;
uniform int uKind;
const vec3 KEY=vec3(-.51037,.63199,.58313);
vec3 lightFrame(vec3 p){
  vec3 right=normalize(vec3(KEY.z,0.,-KEY.x));
  return vec3(dot(p,right),dot(p,cross(KEY,right)),-dot(p,KEY));
}
`;
  const attributes = `
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec4 aData;
vec3 position(inout vec3 n){
  vec3 p=aPosition/192.;
  if(uKind==GLOBE || uKind==SCLERAL || uKind==RECTUS){
    float signX=sign(p.x);
    vec3 pole=vec3(signX*25.454-.12,-.91,61.21+.39*signX);
    mat3 g=gaze(uLook);
    float w=uKind==RECTUS ? smoothstep(54.,68.,p.z)*.71 : 1.;
    p=mix(p,pole+g*(p-pole),w); n=mix(n,g*n,w);
  }
  return p;
}`;
  S.shadowVert=common+attributes+`
void main(){
  vec3 n=aNormal;
  gl_Position=vec4(lightFrame(uRot*(position(n)-uCenter))/uExtent,1.);
}`;
  S.shadowFrag=`#version 300 es
precision highp float;
void main(){}
`;
  S.studyVert=common+attributes+`
uniform vec3 uPivot;
uniform float uDist;
uniform vec2 uScale,uShift;
uniform mat3 uLightRot;
uniform vec4 uDataScale;
out vec3 vP,vNormal,vView,vLight;
out vec4 vM;
void main(){
  vec3 n=aNormal,h=position(n);
  vec3 p=uRot*(h*.001-uPivot);
  float d=uDist-p.z;
  gl_Position=vec4(p.xy*uScale+uShift*d,-p.z*2.,d);
  vP=aPosition/192.; vNormal=uRot*n; vView=vec3(-p.xy,d); vM=aData*uDataScale;
  vLight=lightFrame(uLightRot*(h-uCenter));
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
uniform bool uFlow,uNearSide;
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
  vec3 local=lightFrame(n);
  vec2 slope=local.xy/max(.45,-local.z);
  float pitch=2.*uExtent/(float(textureSize(uLightMap,0).x)*uTile.z);
  float bias=.048+pitch*(.83+min(1.6,length(slope))*.56);
  float radius=clamp(uExtent*.0076,.31,1.24);
  vec2 arm=vec2(.92,.39);
  float sum=0.;
  // In Portrait the six systems have separate tiles in the same shadow atlas.
  int taps=uTile.w<.75 ? 8 : 15;
  for(int i=0;i<taps;++i){
    vec2 delta=radius*arm*sqrt((float(i)+.45)/float(taps));
    vec3 q=.5+(vLight+vec3(delta,dot(delta,slope)-bias))*(.5/uExtent);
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
float boxLight(vec3 r,vec3 axis,vec2 wh,float blur){
  vec3 s=normalize(cross(vec3(0.,1.,0.),axis)),t=cross(axis,s);
  vec2 loc=vec2(dot(r,s),dot(r,t));
  vec2 edge=abs(loc)-wh;
  float diff=max(edge.x,edge.y);
  float value=(1.-smoothstep(-blur,blur,diff))*smoothstep(.1,.6,dot(r,axis));
  float pane=1.-.58*bell((loc.x+.012)/.008)-.27*bell((loc.y-.027)/.009);
  return value*pane;
}
vec3 displayColor(vec3 c){
  c=max(vec3(0.),c);
  vec3 over=max(c-.79,vec3(0.));
  c=min(c,.79)+.21*over/(.21+over);
  return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));
}
void main(){
  vec3 v=normalize(vView), geom=vNormal*inversesqrt(max(1.e-12,dot(vNormal,vNormal)));
  if(dot(geom,geom)<.01)geom=v;
  if(dot(geom,v)<0.)geom=-geom;
  Tissue m=tissue(vP,geom,v);
  vec3 n=relief(geom,m.height);
  vec3 base=normalize(mix(n,geom,.28));
  float nv=sat(dot(n,v)), shadow=visibility(geom);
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
    vec3 windowDir=normalize(vec3(-.46,.54,.748));
    float window=boxLight(env,windowDir,vec2(.123,.173),.018);
    float card=boxLight(env,normalize(vec3(.79,.29,.606)),vec2(.053,.13),.036);
    float reflection=.47*smoothstep(.37,.9,sky)+.61*window+.23*card;
    gloss=gloss*.26+vec3(.947,.98,1.)*(shadow*window*1.17+card*.39+reflection*fresnel*.91);
    color*=1.-.69*fresnel;
  }
  color+=gloss*m.wet*sq(1.-.91*occ);
  float opacity=smoothstep(-142.,-109.,vP.y);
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
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aTangent;
layout(location=2) in vec4 aData;
uniform mat3 uRot;
uniform vec3 uPivot;
uniform vec2 uScale,uShift,uPixel;
uniform vec4 uDataScale;
uniform float uDist,uTime,uPPM;
uniform bool uDots;
out vec4 vTrace;
void main(){
  vec3 p=uRot*(aPosition*(.001/192.)-uPivot);
  float d=uDist-p.z;
  gl_Position=vec4(p.xy*uScale+uShift*d,-p.z*2.-.00055,d);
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
uniform float uReveal,uContext,uPPM,uDist,uWeight;
out vec4 frag;
float depthMM(vec2 pos){return uDist*1000./(1.5-texture(uDepth,pos).r);}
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
  if(surface.a>.28){
    float z=depthMM(uv);
    float occlusion=z<940.?contact(z):0.;
    surface.rgb*=1.-vec3(.803,.976,1.021)*occlusion;
  }
  // In Portrait, stack a single resolved, premultiplied surface per system.
  if(uWeight>0.){frag=surface*uWeight;return;}
  float falloff=smoothstep(.09,.81,length((uv-.5)*vec2(1.,1.07)));
  vec3 bg=mix(vec3(1.,.996,.973),vec3(.892,.915,.911),falloff);
  vec4 face=texture(uHead,uv);
  bool eye=face.a>.104 && face.a<.116;
  float skin=eye ? 1. : clamp((face.a-.16)/.84,0.,1.);
  vec3 original=mix(bg,face.rgb,skin);
  float lum=dot(face.rgb,vec3(.235,.626,.139));
  vec3 guide=mix(vec3(lum),face.rgb,.31);
  vec3 surround=mix(bg,guide,uContext*skin);
  // The resolved color is premultiplied. Do not print eyes, skin or other
  // systems through the selected structure, including at subpixel edges.
  vec3 study=surface.rgb+surround*(1.-surface.a);
  frag=vec4(mix(original,study,uReveal),1.);
}`;
})(globalThis[Symbol.for('cranial.study')]);
