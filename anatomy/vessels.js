// Vascular trees. Each control knot includes a lumen radius. Both trees are
// traced from the neck towards the periphery; the venous travel coordinate is
// negated, so a packet returns from a tributary into its parent, not vice versa.
globalThis[Symbol.for('cranial.study')].generators.push(function vessels(K) {
  'use strict';
  const {abs, atan2, hypot, PI, ceil, floor, sin, cos, min, max, sqrt} = Math;
  const {sub, add, mul, mad, len, lerp, unit, ortho, cross, clamp, mix, smooth, grain, noise, rng, tube, curve} = K;

  // Use the portrait's radial contour only to fit superficial twigs. The scan
  // itself is never displaced. Leave the authored deep routes unconstrained.
  function skinContour(xyz) {
    const nx=180, ny=92, field = new Float32Array(nx*ny), center=[.5,-2,-5];
    const az = (x,z) => nx*(.5+atan2(x,z)/(2*PI));
    const alt = (x,y,z) => (ny-1)*(.5+atan2(y,hypot(x,z))/PI);
    for (let i=0; i<xyz.length; i+=3) {
      const x=xyz[i]/220-.5,y=xyz[i+1]/220+2,z=xyz[i+2]/220+5;
      if (y < -86) continue;
      const k = Math.round(az(x,z))%nx+nx*Math.round(alt(x,y,z));
      field[k]=max(field[k],hypot(x,y,z));
    }
    const tmp = new Float32Array(field.length);
    for (let j=0; j<6; ++j) {
      for (let y=0; y<ny; ++y) for (let x=0; x<nx; ++x) {
        const k = y*nx+x;
        let s=field[k]*3, w=field[k] ? 3 : 0;
        for (let t=-1;t<=1;++t) for (let a=-1;a<=1;++a) {
          const v=field[(y+t)*nx+(x+nx+a)%nx];
          if(v){s+=v;++w;}
        }
        tmp[k]=s/(w||1);
      }
      field.set(tmp);
    }
    return (p,depth,weight=1) => {
      const v=sub(p,center), r=len(v), a=az(v[0],v[2]), b=alt(...v);
      const i=floor(a), j=min(ny-2,floor(b)), s=i%nx, t=(i+1)%nx;
      const row = y => mix(field[nx*y+s],field[nx*y+t],a-i);
      const target=mix(row(j),row(j+1),b-j);
      const amount=weight*smooth(-82,-47,p[1])*smooth(45,62,r);
      return target>45 ? mad(p,v,amount*clamp(target-depth-r,-8,8)/(r||1)) : p;
    };
  }

  K.vascular = function vascular(part, high, maps, skin) {
    const rand = rng(1993151), snap = skin && skinContour(skin);
    const venous = tag => tag==='vein'||tag==='surfaceV';
    const world = (x,y,z,r) => [...K.fit(x,y,z),r];

    // Only the six transected trunks at the base of the neck have exposed
    // outlets. Use the fitted centre and actual first-ring calibre, not the
    // nominal control knots. The signed length distinguishes venous blood.
    function outlet(tag,root,aspect,sides){
      const [x,y,z,r]=root, center=[x,y,z];
      const length=1.65+1.36*r, signed=venous(tag)?-length:length;
      // A meniscus inside the cut rim draws down into a tapered liquid neck.
      // Store displacement from the mouth so movement stays in model space.
      part(tag+':blood').grid(sides,22,(u,t)=>{
        const angle=2*PI*u;
        const width=r*(.245+.69*Math.exp(-5.8*t))*sqrt(1-t**8);
        const offset=[aspect*width*cos(angle),.65-t*(length+.65),width*sin(angle)];
        return [...add(center,offset),...offset,signed];
      },true);
      const size=.52+.34*r;
      K.ellipsoid(part(tag+':drop'),center,[size,size,size],p=>[...p,...sub(p,center),signed],sides,16);
    }

    // Return exact fork positions *and* arrival times at control knots. All
    // children can change calibre and velocity without resetting the pulse.
    function pipe(tag, parent, knots, opt={}) {
      const vein=venous(tag), pia=opt.pia, small=knots[0][3]<.38;
      const radius=knots[0][3], step=(high ? 1 : 1.4)*(small ? .65 : radius>1.4 ? .9 : .74);
      // Interpolate the course between a deep feeder and its first point on
      // the cortical surface. Keep chart knot indices independent of this span.
      let lead=[];
      if(parent){
        const start=[...parent.p,radius];
        lead=[start];
        const gap=len(sub(knots[0],start));
        if(pia && gap>3.2){
          const toward=unit(sub(knots[0],start));
          const exit=unit(add(toward,mul(parent.dir,.48)));
          const enter=knots.length>1 ? unit(sub(knots[1],knots[0])) : toward;
          const first=mad(start,exit,gap*.35), last=mad(knots[0],unit(add(toward,mul(enter,.5))),-gap*.29);
          lead=curve([start,[...first,radius],[...last,radius],knots[0]],step);
          lead.pop();
        }
      }
      const controls=parent ? [...lead,...knots] : knots;
      const line=opt.raw ? controls : curve(controls,step);
      const mat=pia ? (vein?'piaV':'piaA') : (vein?'vein':'artery');
      const mesh=part(tag+':'+mat);
      const times=new Float32Array(line.length), end=line.length-1;
      times[0]=parent ? parent.time : 0;
      const seed=rand(0,31);
      for (let i=0; i<=end; ++i) {
        let p=line[i].slice(0,3);
        if (opt.skin && snap && (!parent || i)) p=snap(p,(vein?3.15:3.86)+line[i][3]*.35,smooth(-1,5,i));
        // A slight, non-periodic variation in calibre, particularly in veins.
        const r=max(.021,line[i][3])*(1+(vein?.084:.045)*grain(p,.194,seed)+.023*grain(p,.69));
        line[i]=[...p,r];
        if (i) {
          const speed=(vein?23.4:39.2)*(.43+.50*sqrt(r));
          times[i] = times[i-1] + len(sub(line[i],line[i-1]))/speed;
        }
      }
      const sides=radius>1.65 ? (high?32:22) : radius>.84 ? (high?22:16) : radius>.36 ? (high?14:11) : (high?8:6);
      const aspect=vein ? (radius>2?.83:.925) : .984;
      tube(mesh,line,{raw:true,sides,caps:!small,aspect,
        attr:(d,a,r,f,i)=>[vein ? -times[i] : times[i], r, cos(a), sin(a)]});
      if(!parent&&line[0][1]<-140)outlet(tag,line[0],aspect,sides);
      function knot(i) {
        return {p:line[i].slice(0,3),r:line[i][3],time:times[i],dir:unit(sub(line[min(i+1,end)],line[max(0,i-1)]))};
      }
      const path=[];
      let index=0;
      for (let j=0;j<controls.length;++j) {
        if (j) index += opt.raw ? 1 : max(1,ceil(len(sub(controls[j],controls[j-1]))/step));
        if (j>=lead.length) path.push(knot(min(index,end)));
      }
      path.end=path[path.length-1]; path.atFraction=t=>knot(Math.round(clamp(t)*end));
      return path;
    }

    // Finer scalp, labial, nasal and periorbital arbors spread in the local
    // tangent plane rather than branching off into the air in front of the face.
    function spray(tag, root, turn, length, radius, order) {
      const normal=unit(sub(root.p,[0,-2,-5]));
      let t=unit(ortho(root.dir,normal));
      t=add(mul(t,cos(turn)),mul(cross(normal,t),sin(turn)));
      let p=root.p;
      const line=[], count=max(3,Math.round(length/.86));
      const bias=rand(-.05,.05);
      for (let j=1;j<=count;++j) {
        const n=unit(sub(p,[0,-2,-5]));
        t=unit(ortho(mad(t,cross(n,t),bias+rand(-.22,.22)),n));
        p=mad(p,t,length/count);
        if (snap) p=snap(p,venous(tag)?3.06:3.72,.53);
        line.push([...p,radius*mix(1,.20,j/count)]);
      }
      const branch=pipe(tag,root,line,{raw:true});
      if (order) {
        spray(tag,branch.atFraction(rand(.3,.58)),rand(.56,1.2),length*rand(.43,.73),radius*.57,order-1);
        spray(tag,branch.atFraction(rand(.57,.84)),rand(-1.1,-.52),length*rand(.37,.62),radius*.46,order-1);
      }
    }
    function superficial(tag,base,points,density) {
      const main=pipe(tag,base,points,{skin:true});
      for(let j=0;j<density;++j) {
        const at=main.atFraction(.22+.76*((j+rand(.1,.9))/density));
        spray(tag,at,(j%2 ? -1:1)*rand(.48,1.39),rand(8,22),clamp(at.r*.51,.11,.36),2);
      }
      return main;
    }

    // Arterial anastomoses at the base, and midline dural drainage. Systemic
    // branches below share these actual points rather than merely crossing them.
    let basilar, torcular, sagittal, leftACA;
    for (const side of [-1,1]) {
      const fit = (x,y,z,r) => world(x*side,y,z,r);
      const pts = nodes => nodes.map(n=>fit(...n));
      const A = (root,nodes) => pipe('artery',root,pts(nodes));
      const V = (root,nodes) => pipe('vein',root,pts(nodes));
      const car = A(null,[[16,-153,2,2.9],[16,-118,5,2.8],[17,-94,4,2.78],[18,-78,6,2.93],[18,-71,7,3.13]]);
      const ica = A(car.end,[[17,-66,5,2.68],[16.3,-51,3,2.36],[18,-38,1,2.21],[19.2,-24,2,2.25],
        [17,-17,6,2.14],[11,-15,9,1.98],[7,-12,12,1.93],[6,-8,18,1.93],[7.1,-6,22,1.91],[8,-2,22,1.81],[8,2,19,1.75],[10,5,17,1.68]]);
      const vert = A(null,[[12,-154,-20,1.56],[13,-116,-21,1.63],[13,-102,-20,1.51],[13.2,-87,-20,1.57],
        [14,-70,-21,1.57],[13,-57,-21,1.58],[17,-49,-22,1.63],[17,-47,-26,1.61],[10,-45,-29,1.62],[7,-41,-23,1.59],[5,-34,-9,1.57],[0,-27,-2,1.49]]);
      for (let i=2;i<=5;++i) {
        const y=-130+i*14.4;
        A(vert[i],[[17,y,-25,.64],[21,y+3,-32,.46],[23,y+6,-37,.19],[26,y+6,-43,.059]]);
        A(vert[i],[[10,y,-20,.5],[6,y+2,-18,.31],[2,y+4,-19,.11]]);
      }
      const pica=A(vert[10],[[8,-33,-12,.96],[12,-35,-21,.9],[10,-39,-29,.81],[9,-34,-38,.74],[18,-32,-50,.64],[24,-29,-58,.32]]);
      // Both vertebral arteries meet here; carry their transit time into the
      // basilar artery instead of restarting a wave at the confluence.
      if (!basilar) basilar=pipe('artery',vert.end,[world(-.7,-20,.9,1.74),world(.3,-12,3.1,1.63),world(0,-5,7.2,1.51)]);
      const aica=A(basilar[0],[[6,-20,-1,.84],[15,-21,-11,.78],[23,-23,-23,.74],[33,-22,-32,.6],[39,-20,-39,.28]]);
      const sca=A(basilar[1],[[5,-10,1,.88],[12,-9,-7,.74],[19,-9,-19,.74],[26,-5,-33,.65],[29,-4,-45,.44],[23,-4,-56,.19]]);
      for (let j=0;j<5;++j) {
        const k=j*2.7, z=-42-j*4;
        A(pica.atFraction(.51+j*.104),[[13+k,-35,z,.38],[17+k,-34,z-5,.29],[20+k,-29,z-10,.13],[20+k,-27,z-12,.05]]);
        A(aica.atFraction(.49+j*.11),[[28+k,-24,-21-k,.31],[33+k,-27,-30-k,.24],[34+k,-25,-38-k,.074]]);
        A(sca.atFraction(.32+j*.15),[[21+k,-5,-24-2*k,.39],[25+k,-3,-32-2*k,.23],[28+k,-4,-38-2*k,.076]]);
      }
      const aca=A(ica.end,[[6,6,20,1.23],[2,6,22,1.16],[2.4,11,25,1.09],[2.8,17,31,1.08],[2.8,24,35,1.02]]);
      if (!leftACA) leftACA=aca[1]; else pipe('artery',leftACA,[[...aca[1].p,.74]]);
      const mca=A(ica.end,[[15,6,18,1.53],[22,7,20,1.41],[27,6,23,1.29],[33,5,24,1.17]]);
      const pca=A(basilar.end,[[5,-3,7,1.23],[10,-3,4,1.19],[15,0,-4,1.13],[18,2,-13,1.06],[19,3,-26,.98]]);
      A(ica[10],[[9,0,14,.76],[10,-1,9,.72],[10,-3,4,.68]]);
      for (let i=0;i<6;++i) {
        const x=6+i*2.3;
        A(mca.atFraction(.11+i*.112),[[x+2,10,17-i*.88,.33],[x,16+i,14-i*.86,.27],[x+1,24+i,9-i*1.7,.12],[x+4,30+i,7-i*2,.039]]);
        A(pca.atFraction(.23+i*.13),[[x,-1,6-i*5,.34],[x-2,6+i,7-i*5,.23],[x-3,14+i,5-i*6,.063]]);
      }
      // Internal jugular bulb, sigmoid and transverse sinuses; superior sagittal
      // return is shared. The cortical tributaries below empty into this trunk.
      const jug=V(null,[[23,-151,0,4.7],[24,-124,2,4.46],[23,-103,3,4.34],[24,-82,6,4.27],[24,-69,8,4.05],
        [23,-49,3,3.87],[25,-32,-3,3.75],[23,-25,-8,4.05],[22,-19,-13,3.67]]);
      const trans=V(jug.end,[[28,-18,-16,3.09],[36,-14,-18,3.0],[42,-10,-25,2.97],[44,-8,-37,2.86],
        [40,-6,-49,2.74],[33,-7,-57,2.67],[21,-6,-68,2.56],[9,-5,-74,2.61],[0,-4,-77,2.76]]);
      if (!torcular) {
        torcular=trans.end;
        const path=[world(0,5,-83,2.72),world(0,17,-88,2.71)];
        for (const a of [203,193,179,165,149,132,116,100,85,69,54,39,24,12,3]) {
          const p=K.corticalEnvelope(a,9,1), t=PI*a/210;
          path.push([.22*sin(a*.23),p[1]+1.37*sin(t),p[2]+1.38*cos(t),1.25+a*.0065]);
        }
        sagittal=pipe('vein',torcular,path);
        const straight=pipe('vein',torcular,[world(0,1,-59,1.95),world(0,6,-45,1.92),world(0,12,-30,1.86),world(0,15,-18,2.31)]);
        pipe('vein',straight.end,[world(0,20,-9,1.05),world(0,23,1,.95),world(0,26,11,.81),world(0,26,24,.43)]);
        for (const s of [-1,1]) pipe('vein',straight.end,[world(4*s,17,-12,1.07),world(6*s,19,0,.99),world(8*s,18,11,.77),world(15*s,17,16,.52)]);
      }
      const cavern=V(jug.end,[[15,-14,-5,1.35],[11,-11,4,1.43],[10,-9,12,1.89],[11,-6,18,1.72]]);
      V(cavern[2],[[19,-10,8,1.02],[24,-11,2,1.07],[32,-9,-7,1.14],[42,-10,-25,1.26]]);
      V(trans[6],[[18,-10,-63,.87],[16,-14,-54,.74],[13,-16,-44,.61],[10,-23,-38,.29]]);
      V(trans[3],[[38,-14,-41,.83],[34,-18,-46,.67],[29,-24,-48,.34],[23,-30,-46,.17]]);

      // Pial routes in the same chart as the gyri. At each fork retain the
      // chart position and the parent's time, even when the line is resampled.
      function cortical(tag,root,knots,density=0) {
        const guide=root.uv ? [[...root.uv,knots[0][2]],...knots] : knots;
        const step=(high?.62:.86)*(knots[0][2]<.32?1.17:1);
        const uv=curve(guide,step), seed=rand(0,50);
        const path=uv.map(([a,r,w],j)=>{
          const jitter=(j===0 || j===uv.length-1) ? 0 : .63*min(1,w+.4);
          a+=jitter*noise(a*.31,r*.29,seed); r+=jitter*noise(a*.33,r*.35,seed+9);
          const R=max(.021,w)*(maps?.80:1);
          const p=maps ? maps[side](a,r,.13*R,clamp(.29+R*.67,.32,.95)) : K.corticalEnvelope(a,r,side);
          return [...p,R];
        });
        if (maps) for (let j=1;j+1<path.length;++j) {
          const q=path[j]; path[j]=[...lerp(q,lerp(path[j-1],path[j+1],.5),.47),q[3]];
        }
        const short=!!root.uv;
        const result=pipe(tag,root,short ? path.slice(1) : path,{raw:true,pia:true});
        const tap=j=>{
          if (j===0 && short) return root;
          const k=result[max(0,j-(short?1:0))];
          k.uv=uv[j].slice(0,2);
          const a=uv[max(0,j-1)], b=uv[min(j+1,uv.length-1)];
          k.angle=atan2(b[1]-a[1],b[0]-a[0]); return k;
        };
        const keys=[];
        let offset=0;
        for (let j=0;j<guide.length;++j) {
          if (j) offset+=max(1,ceil(len(sub(guide[j],guide[j-1]))/step));
          if (j || !short) keys.push(tap(min(offset,uv.length-1)));
        }
        keys.end=keys[keys.length-1]; keys.tap=t=>tap(Math.round(clamp(t)*(uv.length-1)));
        for(let i=0;i<density;++i) {
          const at=keys.tap(.10+.89*(i+rand(.18,.92))/density);
          twig(tag,at,(i%2 ? 1:-1)*rand(.53,1.19),rand(10,22),clamp(.52*at.r,.115,.354),2);
        }
        return keys;
      }
      function twig(tag,root,turn,distance,r,order) {
        let [a,b]=root.uv, angle=root.angle+turn;
        const points=[], steps=max(3,ceil(distance/3.2));
        for (let j=1;j<=steps;++j) {
          angle+=rand(-.59,.59);
          a+=cos(angle)*distance/steps; b+=sin(angle)*distance/steps;
          if (a<3 || a>207) break;
          points.push([a,b,max(.029,r*(1-.82*j/steps))]);
        }
        if (points.length<2) return;
        const branch=cortical(tag,root,points);
        if(order) for(const turnSide of [-1,1]) {
          const child=branch.tap(turnSide<0 ? .39 : .69);
          twig(tag,child,turnSide*rand(.65,1.15),distance*rand(.35,.63),r*.55,order-1);
        }
      }
      const artery = (p,c,n) => cortical('artery',p,c,n), vein = (p,c,n) => cortical('vein',p,c,n);
      const sylv=artery(mca.end,[[72,130,1.23],[75,113,1.17],[84,105,1.03],[98,104,.98],[115,101,.86],[127,97,.71],[141,91,.49],[149,78,.22]],5);
      artery(sylv[1],[[64,108,.77],[55,103,.64],[45,90,.52],[29,81,.33],[20,60,.14]],5);
      artery(sylv[2],[[74,97,.76],[70,80,.73],[58,73,.58],[49,59,.36],[50,39,.19]],5);
      artery(sylv[2],[[85,93,.72],[77,77,.63],[77,63,.53],[69,54,.41],[65,40,.19]],4);
      artery(sylv[3],[[92,90,.79],[88,78,.66],[94,63,.57],[96,49,.42],[104,35,.25],[103,22,.14]],6);
      artery(sylv[3],[[100,87,.81],[104,74,.73],[104,58,.61],[114,50,.45],[113,37,.31],[120,22,.18]],5);
      artery(sylv[4],[[117,86,.69],[124,70,.59],[122,54,.51],[132,44,.31],[130,27,.14]],5);
      artery(sylv[5],[[138,76,.66],[133,63,.57],[149,48,.43],[159,45,.33],[167,28,.12]],5);
      artery(sylv[6],[[156,90,.53],[166,76,.44],[179,68,.32],[184,41,.16]],4);
      artery(sylv[1],[[82,126,.65],[87,132,.56],[103,129,.4],[118,140,.24]],4);
      artery(sylv[4],[[124,110,.68],[139,106,.56],[145,119,.42],[162,112,.3],[171,95,.16]],5);
      const peri=artery(aca.end,[[57,-60,.94],[63,-39,.85],[81,-42,.79],[105,-40,.71],[125,-43,.58],[142,-35,.31]],5);
      artery(peri[1],[[51,-29,.74],[42,-10,.63],[32,9,.49],[33,31,.26],[23,53,.14]],4);
      artery(peri[2],[[73,-25,.69],[62,-5,.6],[60,16,.37],[63,33,.16]],5);
      artery(peri[3],[[100,-23,.62],[91,-7,.55],[87,15,.41],[92,31,.14]],4);
      artery(peri[4],[[137,-24,.54],[141,3,.44],[136,22,.27]],4);
      const post=artery(pca.end,[[128,167,.94],[142,163,.85],[157,157,.75],[178,162,.52],[195,137,.27]],6);
      artery(post[1],[[139,145,.7],[126,142,.59],[115,155,.35],[99,154,.13]],4);
      artery(post[2],[[166,128,.6],[178,122,.54],[188,103,.38],[195,61,.16]],6);
      artery(post[2],[[155,193,.59],[168,211,.49],[170,235,.37],[156,259,.14]],5);
      for (const j of [5,6,8,9,10,11,13]) {
        const u=[203,193,179,165,149,132,116,100,85,69,54,39,24,12,3][j-2]+side*2;
        const d=rand(-10,10);
        vein(sagittal[j],[[u,7,.99],[u+4,19,.83],[u+d,34,.69],[u+d+3,51,.53],[u+rand(-7,10),68,.34],[u+rand(-11,8),76,.15]],6);
      }
      vein(trans[3],[[138,136,1.08],[145,120,.92],[134,102,.68],[118,95,.51],[114,81,.27]],5);
      vein(trans[5],[[159,145,.87],[167,119,.69],[157,99,.47],[167,88,.21]],5);
      vein(cavern.end,[[66,139,.94],[71,113,.86],[87,108,.73],[106,100,.59],[115,91,.28]],6);
      // Extracranial branches, including the facial route around the anterior
      // border of the masseter and the much straighter common facial return.
      const E = (p,c) => pipe('surfaceA',p,pts(c)), J = (p,c) => pipe('surfaceV',p,pts(c));
      const faceA = (p,c,n=0) => superficial('surfaceA',p,pts(c),n);
      const faceV = (p,c,n=0) => superficial('surfaceV',p,pts(c),n);
      const eca=E(car.end,[[19,-65,11,2.09],[23,-59,16,2.01],[29,-48,18,1.91],[34,-38,15,1.73],[39,-31,13,1.68],[41,-22,12,1.43]]);
      E(eca[0],[[15,-69,15,.98],[12,-82,20,.85],[10,-92,20,.57],[5,-98,21,.23]]);
      E(eca[1],[[16,-62,22,1.02],[11,-62,38,.91],[8,-59,55,.71],[5,-63,65,.35],[2,-62,69,.11]]);
      const maxil=E(eca[4],[[35,-28,19,1.25],[28,-27,25,1.19],[26,-23,32,1.01],[21,-21,42,.88],[17,-18,49,.67]]);
      E(maxil[1],[[33,-40,27,.87],[35,-54,33,.72],[32,-63,45,.63],[21,-72,58,.56],[14,-74,69,.23]]);
      E(maxil[3],[[13,-25,51,.56],[9,-29,63,.51],[6,-30,73,.32],[3,-33,80,.14]]);
      faceA(maxil.end,[[22,-14,59,.68],[27,-17,69,.52],[30,-21,75,.42],[36,-24,74,.16]],3);
      const face=E(eca[1],[[23,-66,23,1.36],[24,-72,37,1.26],[33,-73,47,1.17],[37,-68,57,1.01]]);
      const angular=faceA(face.end,[[35,-63,61,1.07],[28,-59,70,1],[30,-54,73,.93],[22,-50,77,.87],[19,-43,81,.79],[15,-38,82,.71],
        [15,-32,87,.63],[12,-25,83,.56],[14,-18,79,.48],[11,-9,76,.42],[12,-2,73,.29]],6);
      faceA(angular[1],[[22,-66,75,.67],[15,-68,81,.54],[8,-68,82,.46],[2,-67,82,.23]],3);
      faceA(angular[3],[[16,-53,81,.62],[10,-52,83,.54],[6,-50,85,.43],[1,-51,86,.2]],3);
      faceA(angular[6],[[10,-34,92,.4],[7,-33,98,.34],[2,-32,99,.19]],2);
      const oph=A(ica[9],[[12,-2,26,.82],[18,-1,38,.66],[19,3,51,.57],[15,2,61,.51]]);
      const brow=faceA(oph.end,[[17,9,70,.61],[16,19,75,.56],[20,29,79,.5],[17,43,77,.41],[19,60,71,.28],[16,76,57,.14]],6);
      faceA(brow[1],[[8,25,78,.43],[7,37,80,.37],[8,52,77,.21]],3);
      const tem=faceA(eca.end,[[48,-19,11,1.21],[57,-12,12,1.14],[61,-6,17,1.06],[65,4,19,.99],[66,16,20,.91],
        [65,28,24,.76],[58,36,41,.69],[53,44,54,.53],[42,57,62,.41],[33,71,59,.24]],8);
      faceA(tem[4],[[68,27,6,.86],[68,42,2,.73],[60,56,-14,.56],[47,71,-26,.46],[32,82,-24,.28],[19,88,-22,.13]],7);
      faceA(tem[2],[[59,-11,29,.73],[55,-17,45,.59],[48,-22,58,.39],[43,-26,67,.18]],4);
      faceA(tem[3],[[59,6,39,.61],[55,10,52,.43],[52,14,62,.24]],3);
      const occ=E(eca[2],[[33,-43,4,1.05],[37,-40,-13,.97],[40,-36,-26,.93],[37,-33,-40,.84]]);
      const occipital=faceA(occ.end,[[34,-31,-51,.87],[31,-25,-64,.8],[27,-12,-73,.7],[33,3,-79,.6],[28,17,-86,.51],[31,36,-83,.44],[23,53,-76,.32],[16,73,-61,.17]],7);
      faceA(occipital[3],[[17,10,-85,.52],[11,28,-89,.46],[15,43,-85,.32],[10,61,-77,.16]],4);
      faceA(eca[4],[[48,-23,-4,.71],[54,-21,-19,.64],[60,-9,-27,.58],[63,4,-33,.44],[61,20,-43,.34],[56,31,-56,.16]],5);

      const common=J(jug[4],[[30,-62,16,1.79],[35,-55,28,1.62],[39,-51,44,1.41]]);
      const facial=faceV(common.end,[[40,-48,54,1.28],[39,-40,66,1.17],[32,-36,72,.97],[23,-31,79,.86],[18,-23,78,.71],[15,-12,74,.62],[13,-4,72,.47]],6);
      faceV(facial[1],[[32,-44,74,.71],[24,-47,79,.61],[17,-47,82,.48],[6,-48,84,.22]],3);
      faceV(facial[0],[[32,-58,67,.81],[24,-62,76,.7],[17,-64,80,.51],[9,-65,82,.34],[2,-64,83,.17]],3);
      faceV(facial[4],[[12,-28,86,.53],[9,-30,92,.36],[4,-29,97,.14]],2);
      faceV(facial.end,[[12,5,74,.65],[13,18,76,.56],[10,34,80,.46],[15,54,75,.34],[11,70,65,.17]],5);
      V(cavern.end,[[13,1,31,.94],[20,5,43,.84],[23,7,55,.71],[17,4,66,.53],[13,-4,72,.32]]);
      const external=J(jug[1],[[31,-114,-1,2.31],[37,-97,-5,2.22],[40,-77,-4,2.03],[43,-61,1,1.96],[45,-45,5,1.84],[46,-33,6,1.71]]);
      const retro=J(external.end,[[45,-25,7,1.52],[46,-18,12,1.46],[51,-10,16,1.27]]);
      J(retro[0],[[39,-31,20,1.12],[32,-34,29,.93],[26,-31,40,.68],[18,-27,47,.32]]);
      J(jug[4],[[16,-62,17,1.19],[14,-58,29,1.06],[12,-57,44,.76],[6,-55,57,.43],[4,-56,66,.17]]);
      const st=faceV(retro.end,[[60,-6,15,1.14],[65,1,9,1.08],[67,14,8,.96],[66,24,16,.86],[61,40,27,.72],[55,55,36,.53],[45,70,32,.32],[33,80,29,.13]],7);
      faceV(st[2],[[68,24,-11,.79],[65,40,-24,.61],[54,56,-32,.49],[44,66,-40,.27],[27,74,-49,.14]],6);
      faceV(st[1],[[62,-6,31,.73],[56,-9,47,.61],[49,-13,62,.39],[39,-16,70,.18]],4);
      faceV(external.end,[[48,-30,-15,1.05],[51,-20,-29,.93],[51,-9,-43,.79],[47,4,-62,.63],[42,24,-74,.49],[39,43,-75,.28]],6);
      const postV=J(jug[5],[[26,-42,-10,1.45],[30,-42,-26,1.29],[29,-37,-41,1.06]]);
      faceV(postV.end,[[26,-26,-57,.96],[23,-11,-74,.86],[19,8,-83,.74],[20,23,-88,.6],[19,41,-84,.49],[12,54,-79,.34],[10,71,-61,.16]],7);
    }
  };
  K.models[3]=function circulation(part,high,sources){
    K.vascular(part,high,K.corticalSurface,sources[0].xyz);
    K.corticalSurface=null;
  };
});
