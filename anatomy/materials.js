// Pigments are specified in sRGB, converted once for the lighting integral.
// All detail fields are sampled in model millimetres or local fibre coordinates.
(function materials(S) {
  'use strict';
  const names = ['cortex','folia','medulla','nerve','optic','artery','vein','piaA','piaV',
    'sinus','concha','airway','tonsil','cartilage','drum','labyrinth','gland','capillary',
    'vault','bone','enamel','disc','fibres','tongue','rectus','globe','scleral','blood','drop'];
  S.kinds = Object.fromEntries(names.map((name,i)=>[name,i+1]));
  S.constants = names.map((name,i)=>`const int ${name.toUpperCase()}=${i+1};`).join('\n');
  S.gaze = `
vec3 eyeCenter(float side){
  return side<0.?vec3(-25.80,-.34,61.32):vec3(25.56,-1.47,60.98);
}
mat3 gaze(vec2 look){
  vec2 a=look*vec2(.082,.06), c=cos(a), s=sin(a);
  return mat3(1.,0.,0.,0.,c.y,-s.y,0.,s.y,c.y)*mat3(c.x,0.,-s.x,0.,1.,0.,s.x,0.,c.x);
}`;
  // uEye is an orthographic projection of the supplied face, in linear RGB.
  S.eyeSource = `
uniform highp sampler2D uEye;
const vec3 SCLERA_WHITE=vec3(.772,.71,.685);
float sat(float a){return clamp(a,0.,1.);}
vec4 field(vec3 p){return texture(uField,p*(1./32.),-.18)*2.-1.;}
float lineAA(float x,float w){
  float a=.54*fwidth(x);
  return bell(x/(w+a))*(w/(w+a));
}
vec3 irisPigment(vec2 xy,float side){
  bool right=side>0.;
  vec2 center=right?vec2(35.52,-.77):vec2(-37.23,.83);
  vec2 radii=right?vec2(6.02,3.74):vec2(6.76,4.27);
  float radius=length(xy);
  vec2 q=xy/max(1.,radius);
  // Account for foreshortening of the photographed pupil within the iris.
  q.y*=1.+(right?.31:.18)*(1.-smoothstep(.22,.88,radius));
  float outward=q.x*side;
  // Keep the scan's catchlight but exclude the eyelashes above each iris.
  float lid=right ? .39-.28*outward-.26*outward*outward :
                    .24-.42*outward-.34*outward*outward;
  float highlight=1.-smoothstep(.08,.24,abs(q.x-(right?.09:.13)));
  lid+=highlight*(right?.18:.225);
  float hidden=smoothstep(lid-.18,lid,q.y);
  vec2 uv=.5+center/vec2(135.,60.);
  vec2 scale=radii/vec2(135.,60.);
  vec3 seen=texture(uEye,uv+q*scale).rgb;
  // Fill only the hidden arc from the visible lower half of this same eye.
  // At the outer corner some lashes extend past the equator, so use the
  // unobstructed nasal quadrant of the iris at the same radius there.
  vec2 arc=vec2(q.x,-abs(q.y));
  vec2 nasal=vec2(-side,-1.)*(mat2(.9,.436,-.436,.9)*abs(q));
  nasal*=1.-.065*smoothstep(.6,1.,radius);
  float outer=smoothstep(.19,.42,outward)*(1.-smoothstep(.23,.64,abs(q.y)));
  vec3 lower=mix(texture(uEye,uv+arc*scale).rgb,texture(uEye,uv+nasal*scale).rgb,outer);
  vec3 color=mix(seen,lower*mix(1.,.83,smoothstep(0.,.76,q.y)),hidden);
  color*=1.-.46*smoothstep(.82,1.,radius);
  return pow(max(color,vec3(0.)),vec3(1./2.2));
}`;
  S.materialSource = `
struct Tissue {
  vec3 pigment;
  float height;
  float roughness;
  float wet;
  float scatter;
  float cavity;
};
const mat3 TURN=mat3(0.,.8,.6, -.8,.36,-.48, -.6,-.48,.64);
float sq(float a){return a*a;}
float bell(float a){return exp(-a*a);}
${S.eyeSource}
vec3 sclera(vec3 p,vec4 wash,vec4 grain){
  float pink=.51*smoothstep(2.4,8.7,-p.z)+.17*smoothstep(7.,9.,abs(p.x));
  vec3 shade=mix(SCLERA_WHITE,vec3(.714,.505,.45),pink);
  float distanceToRim=length(p.xy)-5.07;
  shade=mix(shade,vec3(.55,.55,.535),.57*bell(distanceToRim/.53)*smoothstep(6.5,8.5,p.z));
  shade+=vec3(.018,.033,.043)*wash.b+.021*grain.r;
  return shade;
}
vec3 eyePigment(vec3 p,vec3 n,vec3 v,vec4 wash,vec4 grain){
  vec3 white=sclera(p,wash,grain);
  vec3 ray=transpose(uRot*gaze(uLook))*refract(-v,n,1./1.376);
  float rim=length(p.xy), cup=7.98+.22*bell((rim-2.79)/1.65);
  vec2 xy=p.xy+ray.xy*(cup-p.z)/min(-.21,ray.z);
  float limbus=smoothstep(7.7,8.41,p.z)*(1.-smoothstep(4.75,5.16,rim));
  return mix(white,irisPigment(xy/4.46,vM.w),limbus);
}

// Four territories meet at the bregma and lambda. Finer, interdigitating
// teeth are band-limited independently of the wider shadow in the joint.
float cranialJoints(vec3 p,vec4 mottled,vec4 fine){
  float x=abs(p.x-.55), y=p.y, z=p.z;
  float bregma=5.9+.145*(85.-y)+.0015*x*x;
  float lambda=61.8-1.32*x;
  float shear=.83*mottled.g+.34*fine.a+.19*field(p*2.67).g;
  float sagittal=p.x-.52+shear+.58*sin(z*1.21)+.49*sin(z*2.84+1.7*mottled.r);
  float coronal=z-bregma+1.9*mottled.b+shear+.53*sin(.9*x-.77*y+2.7*fine.r);
  float lambdoid=y-lambda+1.84*mottled.r+shear+.68*sin(2.24*x+2.22*fine.g);
  float squamous=y-18.4+.021*sq(z+10.)+.61*mottled.b+.63*shear;
  float s=lineAA(sagittal,.245)*smoothstep(51.,60.,y)*(1.-smoothstep(bregma-.5,bregma+1.,z));
  s=max(s,lineAA(coronal,.211)*smoothstep(1.,12.,y));
  s=max(s,lineAA(lambdoid,.265)*(1.-smoothstep(-40.,-34.,z))*smoothstep(-11.,-1.,y));
  s=max(s,lineAA(squamous,.238)*smoothstep(42.,53.,x)*smoothstep(-52.,-39.,z)*(1.-smoothstep(14.,23.,z)));
  float malar=y-6.3-.081*(z-55.)+shear*.32;
  s=max(s,.76*lineAA(malar,.178)*smoothstep(37.,44.,x)*smoothstep(42.,57.,z));
  return s;
}

// A discontinuous layer of serum and residual blood, in model space. The
// long axis of the drainage marks is Y, independent of the camera. The
// underlying surface stays opaque; absorption only changes reflected light.
void specimenFilm(inout Tissue m,vec3 p,vec3 n,vec4 wash,vec4 mottled,vec4 fine,float cleft){
  if(uKind==BLOOD || uKind==DROP)return;
  if(uKind==GLOBE || uKind==SCLERAL || uKind==ENAMEL){
    m.wet=max(m.wet,.77);
    m.roughness*=.82;
    return;
  }
  bool bone=uKind==BONE || uKind==VAULT;
  bool muscle=uKind==FIBRES || uKind==RECTUS;
  bool neural=uKind==CORTEX || uKind==FOLIA || uKind==MEDULLA;
  bool vessel=uKind==ARTERY || uKind==VEIN || uKind==PIAA || uKind==PIAV || uKind==CAPILLARY;
  bool pale=uKind==NERVE || uKind==OPTIC || uKind==CARTILAGE || uKind==DISC || uKind==LABYRINTH;
  vec4 track=field(p*vec3(.67,.074,.67)+.23*wash.brg+.046*mottled.rgb);
  float vertical=1.-sq(dot(n,uRot[1]));
  float runoff=smoothstep(.22,.63,track.r+.16*fine.g)*vertical;
  float recess=sat(m.cavity+cleft);
  float stain=.54*wash.g+.32*mottled.a+.12*fine.r+.34*runoff;
  // A thin, diffuse blush around a dark, more sharply bounded pool. Prefer
  // the sulci, bone sutures, mucosal pits and gaps between muscle bundles.
  float bed=stain+.66*recess+(muscle?.13:bone?-.17:pale?-.11:0.);
  float blush=smoothstep(.04,.56,bed);
  float pool=smoothstep(.43,.68,bed+.094*track.a);
  float drops=smoothstep(.48,.77,fine.b+.26*mottled.r)*blush;
  float depth=(.13*blush+.83*pool+.21*drops)*(vessel?.26:neural?.66:pale?.49:1.);
  // Wavelength-dependent attenuation in linear RGB. Thick deposits tend
  // toward deep claret rather than a flat red decal or a black cavity.
  vec3 fluid=mix(vec3(.173,.008,.005),vec3(.049,.0016,.003),sat(pool+.12*wash.b));
  m.pigment=mix(fluid,m.pigment,exp(-depth*vec3(1.84,7.8,6.1)));
  float moisture=sat((bone?.15:muscle?.52:pale?.46:.67)+.28*wash.a+.17*track.b+.45*blush+.36*pool);
  // Liquid levels the microrelief but has its own curved menisci and beads.
  m.height=m.height*(1.-.75*pool)+.049*pool+.021*blush+.051*drops;
  m.wet=mix(m.wet,1.,moisture);
  m.roughness=mix(m.roughness,.176+.034*track.b,moisture);
  m.cavity*=1.-.24*pool;
}

Tissue tissue(vec3 p,vec3 n,vec3 v){
  vec3 q=TURN*p;
  vec4 wash=field(q*.127);
  vec4 mottled=field(p*.45+.17*wash.xyz);
  vec4 fine=field(q*1.39+.35*mottled.yzw);
  vec4 grain=field(p*4.92);
  float grit=.49*fine.r+.51*grain.g;
  float hollow=sat(vM.x),cleft=0.;
  float nv=sat(dot(n,v));
  Tissue m=Tissue(vec3(.91,.777,.642),.021*grit,.52,.39,.38,hollow*.41);
  if(uKind==CORTEX){
    float fold=hollow;
    float network=lineAA(mottled.g+.115*fine.g,.037)*smoothstep(-.21,.47,wash.a+.23*fine.b);
    float pia=field(q*.84+.32*wash.xyz).r;
    float d=.58+.23*wash.b+.117*mottled.r+.077*vM.y+.046*fine.a;
    m.pigment=mix(vec3(.684,.366,.331),vec3(.949,.777,.689),sat(d));
    m.pigment+=vec3(.025,.041,.041)*grit+vec3(.02,-.012,-.026)*pia;
    m.pigment=mix(m.pigment,vec3(.541,.206,.175),.53*network);
    m.pigment=mix(m.pigment,vec3(.542,.226,.197),.6*smoothstep(.09,.97,fold));
    m.height=.049*pia+.044*grit+.044*mottled.b+.012*grain.r;
    m.cavity=.94*pow(fold,1.17); m.wet=.82+.115*wash.a;
    m.roughness=.306+.053*fine.b+.06*wash.g+.059*fold; m.scatter=.91;
  }else if(uKind==FOLIA){
    float leaf=.5+.5*cos(6.283185*vM.y+.24*fine.a);
    m.cavity=sat(.53*sq(leaf)+.37*pow(sat(vM.w),5.)+.21*hollow);
    m.pigment=mix(vec3(.904,.668,.568),vec3(.592,.323,.248),.68*leaf+.15*wash.a)+.04*fine.g;
    m.height=.042*leaf+.016*grit; m.roughness=.37; m.wet=.7; m.scatter=.87;
  }else if(uKind==MEDULLA || uKind==NERVE || uKind==OPTIC){
    vec3 axis=(uKind==OPTIC)?vec3(abs(p.x)-.281*p.z,p.y,p.z):p.xzy;
    vec4 fascicle=field(axis*vec3(2.13,2.13,.166)+.29*wash.xyz);
    float strand=.48*fascicle.g+.26*grain.r+.26*fine.r;
    m.pigment=mix(vec3(.781,.526,.337),vec3(.975,.878,.681),.64+.35*strand+.16*wash.g);
    if(uKind==MEDULLA) m.pigment=mix(m.pigment,vec3(.845,.585,.507),.48+.18*mottled.r);
    m.height=.026*strand+.013*fine.g; m.roughness=.365; m.wet=.61; m.scatter=.7;
  }else if(uKind==ARTERY || uKind==VEIN || uKind==PIAA || uKind==PIAV){
    bool ven=uKind==VEIN || uKind==PIAV;
    bool pia=uKind==PIAA || uKind==PIAV;
    float r=max(.021,vM.y), theta=ven?.83:1.;
    vec4 wall=field(vec3(vM.zw*r*2.78, vM.x*3.67));
    float mantle=.5+.17*wash.r+.24*mottled.g+.23*wall.g+.14*fine.r;
    // Oxygenated scarlet vs. deep deoxygenated claret, never diagram blue.
    vec3 core=ven?vec3(.302,.046,.065):vec3(.691,.095,.065);
    vec3 outer=ven?vec3(.553,.206,.186):vec3(.843,.325,.217);
    if(pia){core=mix(core,vec3(.492,.139,.115),.18);outer=mix(outer,vec3(.771,.412,.337),.22);}
    m.pigment=mix(core,outer,sat(.61*mantle+.42*sq(1.-nv)));
    if(uFlow){
      // vM.x is signed transit time. The packet leads at the centre of the
      // lumen and lags near the rim. The wall and wet highlights stay still.
      float period=ven?1.396:1.071;
      float beat=uTime+.044*sin(5.867*uTime)+.011*sin(11.734*uTime-.36);
      float delay=min(.174,.048*r)*(1.-nv*nv);
      float dt=(ven?uTime+.021*sin(uTime*2.48):beat)-vM.x-delay;
      float age=(fract(dt/period+.18)-.18)*period;
      float front=bell(age/(age<0.? .032:.148));
      float train=bell((age-.174)/.149)*.48+.23*bell((age-.377)/.055);
      vec4 cells=field(vec3(vM.zw*max(1.,r*2.91),dt*59.));
      float lumen=smoothstep(.34,.97,nv)*mix(.54,1.,smoothstep(.11,.93,r));
      float bolus=lumen*(front+train)*(.82+.16*cells.g+.15*cells.b);
      if(uRealistic){
        // Advect a continuous field along the signed branch times, with a
        // slower boundary layer. Keep the moving blood darker than the wall.
        vec4 stream=field(vec3(vM.zw*max(.7,r*.73),dt*5.8));
        float flux=sat(.42+.36*stream.r+.17*cells.g+.38*front+.19*train);
        vec3 low=ven?vec3(.159,.019,.038):vec3(.324,.031,.041);
        vec3 high=ven?vec3(.583,.089,.109):vec3(.868,.146,.088);
        m.pigment=mix(m.pigment,mix(low,high,flux),.88*lumen);
        m.pigment+=bolus*vec3(.158,.048,.021);
      }else m.pigment+=bolus*(ven ? vec3(.269,.096,.068) : vec3(.266,.193,.106));
      m.pigment*=1.-lumen*.192*bell((age+.047)/.039);
    }
    m.height=min(r*.12,.013)*(grit+.38*wall.a); m.roughness=.324+.045*wall.g;
    m.wet=.63*theta; m.scatter=.53; m.cavity=0.;
  }else if(uKind==BLOOD || uKind==DROP){
    // A smooth liquid surface, with deeper absorption through the centre.
    vec3 blood=vM.w<0.?vec3(.477,.035,.062):vec3(.706,.071,.048);
    m.pigment=blood*(.85+.21*(1.-nv)+.046*wash.g);
    m.height=.001*mottled.a; m.wet=1.; m.roughness=.146; m.scatter=.46; m.cavity=0.;
  }else if(uKind==VAULT || uKind==BONE){
    float joint=cranialJoints(p,mottled,fine);
    if(uKind!=VAULT)joint=0.;
    float pores=smoothstep(.33,.87,grain.r+.33*fine.b+.11*mottled.r);
    float old=sat(.33+.33*wash.b+.23*mottled.r+.171*fine.g+.45*hollow);
    m.pigment=mix(vec3(.966,.917,.828),vec3(.691,.492,.312),old);
    m.pigment+=vec3(.04,.042,.046)*grit;
    m.pigment*=1.-vec3(.27,.316,.344)*pores;
    m.pigment*=1.-vec3(.58,.68,.71)*joint;
    m.height=.056*mottled.a+.052*fine.g+.019*grain.b-.071*pores;
    m.cavity=sat(.76*hollow+.41*joint+.13*pores); m.roughness=.665+.062*fine.g;
    m.wet=.219; m.scatter=.19;
    if(uRealistic){
      // Damp periosteum with a cooler ivory surface and vascular foramina.
      m.pigment*=vec3(.768,.794,.826);
      m.wet=.165; m.roughness+=.044;
      m.pigment+=vec3(.014,-.033,-.029)*smoothstep(.14,.59,wash.r+.23*mottled.b);
      cleft=.44*joint+.24*pores;
    }
  }else if(uKind==ENAMEL){
    float crown=smoothstep(-.54,.68,vM.z+.059*wash.r);
    vec4 ridge=field(p*vec3(3.5,.19,3.5));
    m.pigment=mix(vec3(.788,.629,.412),vec3(.982,.948,.85),crown)+.024*ridge.b+.021*fine.g;
    m.pigment=mix(m.pigment,vec3(.64,.466,.312),.41*hollow);
    m.pigment+=vec3(-.026,-.008,.057)*smoothstep(.71,.98,vM.z);
    m.height=.008*ridge.a+.004*grit; m.wet=.42+.47*crown;
    m.roughness=mix(.54,.23,crown); m.scatter=.63; m.cavity=.58*hollow;
  }else if(uKind==FIBRES || uKind==RECTUS){
    // Two transverse material coordinates and one longitudinal coordinate.
    // Fine myofibrils travel in bundles, merging into fascia at the attachments.
    vec3 f=vM.xyz;
    vec4 bow=field(f*vec3(.28,.28,.071));
    vec3 path=vec3(f.xy+bow.rg*.39+.085*mottled.rg,f.z);
    vec4 bundle=field(path*vec3(.87,.87,.102));
    vec4 strand=field(path*vec3(4.43,4.43,.213)+.23*bundle.brg);
    vec4 filament=field(path*vec3(11.4,11.4,.46));
    float seam=lineAA(bundle.g+.084*strand.b,.071)*(.48+.41*bow.b);
    float level=.51+.24*wash.r+.28*bow.g+.23*bundle.r+.29*strand.g+.18*filament.a;
    float collagen=sat(vM.w+.16*seam+.07*strand.r+.09*bow.a);
    vec3 meat=mix(vec3(.326,.066,.054),vec3(.777,.289,.211),sat(level));
    meat+=vec3(.163,.101,.076)*seam;
    float fascia=smoothstep(.32,.95,collagen)+.115*smoothstep(.45,.96,mottled.b+.46*bow.r);
    m.pigment=mix(meat,vec3(.965,.859,.72)+.083*strand.r,sat(fascia*.9));
    m.height=.068*bundle.r+.019*strand.g+.008*filament.a;
    m.wet=.53+.17*collagen; m.roughness=.37+.05*bow.a-.075*collagen;
    m.cavity=.041*sat(-bundle.r); m.scatter=.81;
    if(uRealistic){
      // Dark red fascicles with fine, pale connective partitions following
      // the actual fibre coordinates. Fluid lodges beside the raised strands.
      float septum=sat(.63*seam+.28*smoothstep(.36,.73,strand.g+.28*bow.a));
      vec3 belly=mix(vec3(.282,.051,.059),vec3(.73,.254,.191),sat(level+.075*bow.b));
      vec3 tendon=vec3(.887,.792,.683)+.065*strand.r+.036*filament.r;
      m.pigment=mix(belly,tendon,sat(.91*fascia+.66*septum));
      m.height+=.024*septum+.009*filament.r;
      cleft=smoothstep(.08,.68,-bundle.r-.21*strand.g)*(.57-.41*collagen);
      m.cavity+=.21*cleft;
    }
  }else if(uKind==TONGUE){
    float dorsal=smoothstep(-.23,.69,vM.w);
    float papilla=field(q*2.89).g, bud=smoothstep(.3,.72,papilla);
    float groove=bell((p.x-.42+.42*mottled.r)/.57);
    m.pigment=mix(vec3(.653,.217,.195),vec3(.89,.507,.468),.54+.27*wash.b+.26*mottled.g);
    m.pigment+=dorsal*(vec3(.057,.107,.079)*(papilla+.6*bud)+.037*grain.g-.118*groove);
    m.height=.026*grit+.091*dorsal*(papilla+bud*.19); m.roughness=.322;
    m.wet=.93; m.scatter=.72;
  }else if(uKind==GLOBE){
    m.pigment=eyePigment(vM.xyz,n,v,wash,fine);
    m.height=.0016*grit+.0037*fine.g*(1.-smoothstep(7.,8.67,vM.z));
    m.wet=.4; m.roughness=.28; m.cavity=0.; m.scatter=.41;
  }else if(uKind==SCLERAL){
    vec3 pole=eyeCenter(p.x);
    m.pigment=mix(sclera(p-pole,wash,fine),vec3(.623,.218,.151),vM.y*.86);
    m.height=0.; m.wet=.29; m.roughness=.32; m.cavity=0.; m.scatter=.81;
  }else if(uKind==CAPILLARY){
    m.pigment=vec3(.62,.238,.181)+vec3(.14,.09,.08)*mottled.r;
    m.height=0.; m.wet=.36; m.roughness=.37; m.cavity=0.; m.scatter=.85;
  }else if(uKind==CARTILAGE || uKind==DISC || uKind==LABYRINTH || uKind==DRUM){
    float fib=field(p*vec3(.33,3.6,.41)).r;
    m.pigment=mix(vec3(.74,.568,.442),vec3(.94,.861,.747),.57+.16*wash.g+.24*fine.b);
    if(uKind==DRUM) m.pigment=mix(m.pigment,vec3(.63,.562,.536),.5);
    if(uKind==DISC) m.pigment+=.051*fib;
    m.height=.016*grit+.016*fib; m.wet=.53; m.roughness=.372;
    m.scatter=.55; m.cavity=.35*hollow;
  }else{
    // Lining of the air spaces, conchae and pharynx. Moist epithelium over a
    // mottled vascular bed. Tonsillar crypts and gland lobules have more relief.
    bool lobular=uKind==TONSIL || uKind==GLAND;
    float vascular=lineAA(mottled.g+.13*fine.a,.037)*smoothstep(-.2,.52,wash.r);
    float pits=smoothstep(.29,.69,fine.a+.22*mottled.b);
    float lightness=.53+.27*wash.g+.18*mottled.r+.132*grit;
    if(uKind==SINUS) lightness+=.11-.22*vM.y;
    if(uKind==CONCHA) lightness-=.12;
    m.pigment=mix(vec3(.638,.211,.182),vec3(.973,.722,.63),sat(lightness));
    if(uKind==GLAND)m.pigment+=vec3(.013,.092,.022);
    m.pigment*=1.-vec3(.131,.39,.38)*vascular;
    m.pigment*=1.-(lobular?.18:.045)*pits;
    m.height=.021*mottled.g+.028*fine.b+.012*grain.g-(lobular?.113:.02)*pits;
    m.roughness=.267+.056*wash.r+.036*grain.r; m.scatter=.87; m.wet=.92;
    m.cavity=.54*hollow+.12*pits;
    cleft=(lobular?.35:.13)*pits;
  }
  m.pigment=pow(clamp(m.pigment,vec3(.004),vec3(1.)),vec3(2.2));
  if(uRealistic)specimenFilm(m,p,n,wash,mottled,fine,cleft);
  return m;
}`;
})(globalThis[Symbol.for('cranial.study')]);
