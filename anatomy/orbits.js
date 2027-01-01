// Fitted orbital apparatus. The transparent corneal surface is part of the
// profile; the iris is sampled behind it along a refracted ray in the shader.
globalThis[Symbol.for('cranial.study')].generators.push(function orbits(K) {
  'use strict';
  const {sin,cos,sqrt,PI,abs,max,min,ceil} = Math;
  const {TAU,rng,unit,sub,dot,cross,mad,ortho,len,curve,arc,clamp,smooth,mix,tube,noise} = K;
  // Scan pupil positions in the atlas frame, less the height of the cornea.
  const pole = side => side<0 ? [-25.80,-.34,61.32] : [25.56,-1.47,60.98];
  function surface(t,phi) {
    const r = 9.84*sin(t), sclera = 9.96*cos(t);
    const cap = 4.04+sqrt(max(0,6.72*6.72-r*r));
    const z = t<PI*.5 ? mix(sclera,cap,smooth(5.32,4.61,r)) : sclera;
    return [r*cos(phi),r*sin(phi)*.987,z];
  }
  K.globes = function globes(part,high,tag) {
    const ball=part(tag+':globe'), vessels=part(tag+':scleral');
    const rand=rng(741539);
    for (const side of [-1,1]) {
      const c=pole(side);
      ball.grid(high?224:156,high?150:112,(u,v)=>{
        const p=surface(.00001+v*(PI-.00002),-TAU*u);
        return [c[0]+p[0],c[1]+p[1],c[2]+p[2],...p,side];
      },true);
      // Episcleral twigs terminate at the limbus, with smaller, less opaque
      // branches. Draw them on the true surface so they turn with the globe.
      function episclera(t,phi,end,drift,radius,order,amount) {
        const count=max(3,ceil(abs(end-t)*(high?38:28))), line=[], chart=[];
        const salt=rand(-21,21);
        for (let j=0;j<=count;++j) {
          const f=j/count;
          const v=mix(t,end,f), a=phi+drift*f+smooth(0,.2,f)*(.065*noise(v*6,salt,8)+.025*noise(v*19,salt,12));
          const r=radius*mix(1,.28,f), p=surface(v,a), q=mad(c,p,1+.19*r/9.84);
          line.push([...q,r]); chart.push([v,a]);
        }
        tube(vessels,line,{sides:high?8:6,raw:true,caps:false,attr:(s,a,r,f)=>[r,amount*(1-f*.27),0,0]});
        if (!order) return;
        const forks=order===2?3:2;
        for (let j=0;j<forks;++j) {
          const idx=Math.round((.17+rand(0,.1)+.56*j/forks)*count), [u,w]=chart[idx];
          const target=max(.535,u-rand(.32,.92)*(u-end+.11));
          if (u-target>.088) episclera(u,w,target,(j%2?-1:1)*rand(.11,.42),radius*rand(.38,.62),order-1,amount*.91);
        }
      }
      for (let i=0;i<28;++i) {
        const phi=rand(0,TAU), end=rand(.54,1.14);
        episclera(rand(1.81,2.73),phi,end,rand(-.32,.32),rand(.029,.079),2,rand(.38,.94));
      }
    }
  };

  function extrinsic(part,high,side) {
    const mesh=part('muscles:rectus'), center=pole(side);
    const ring=part('muscles:disc');
    ring.grid(64,18,(u,v)=>{
      const phi=TAU*u, t=TAU*v, r=3.12+.41*cos(t);
      return [side*(15.25+r*cos(phi)),.33+r*sin(phi),31.4+.88*sin(t),0,0,0,0];
    },true,true);
    // Sweep a broad, thin fascicle in each orbital plane. Width and thickness
    // vary independently; rectus insertions fan out as the tendon gets thinner.
    function strap(controls,wide,tendon=.82) {
      const line=curve(controls.map(([x,y,z,w,h])=>[side*x,y,z,w,h]),high?.34:.48);
      const s=arc(line), end=line.length-1;
      let a=wide;
      const sides=high?44:32;
      const base=mesh.grid(sides,end,(u,v,j,k)=>{
        const t=unit(sub(line[min(k+1,end)],line[max(0,k-1)]));
        if(!j) a=unit(ortho(a,t));
        const b=cross(t,a), p=line[k], x=cos(TAU*u)*p[3], y=sin(TAU*u)*p[4];
        const f=s[k]/s[end], fascia=max(smooth(tendon-.06,tendon+.084,f),.86*smooth(.24,.04,f));
        const mid=mad(p,a,x), q=mad(mid,b,y*(1+.074*noise(x*1.46,s[k]*.17,side*17)));
        // Wrap the whole width of the insertion around the spheroid, rather
        // than just the centre of a flat strip tangent to the globe.
        const radial=sub(q,center), d=len(radial), dir=unit(radial);
        const shell=1/Math.hypot(dir[0]/9.84,dir[1]/9.712,dir[2]/9.96);
        const seat=shell+.052+clamp(d-len(sub(mid,center)),-.146,.146);
        const r=mix(max(shell-.016,d),seat,smooth(.828,.995,f));
        return [...mad(center,dir,r),cos(TAU*u)*3.7,sin(TAU*u),s[k],fascia];
      },true);
      // Close the swept edges for the isolated orbital-muscle view.
      for(let j=0;j<sides/2;++j){
        const a=base+j, b=a+1, c=base+sides-j-1, d=base+(sides-j)%sides;
        const last=end*sides;
        if(b!==c){mesh.tri(a,c,b);mesh.tri(last+a,last+b,last+c);}
        if(a!==d){mesh.tri(a,d,c);mesh.tri(last+a,last+c,last+d);}
      }
    }
    strap([[15.2,3.36,31.4,1.4,.47],[18.3,4.4,39,2.38,.96],[23,7.1,48,3.22,1.61],
      [25,9.3,56,3.49,1.19],[25.6,9.47,61,3.6,.47],[25.7,8.8,64.5,3.82,.21],[25.8,8.15,65.8,3.62,.11]], [side,0,0]);
    strap([[15,-2.63,31.4,1.42,.56],[18,-4.69,40,2.47,1.06],[22.8,-8.69,49,3.13,1.56],
      [25.1,-10.9,56,3.71,1.13],[25.2,-11.25,61,3.61,.44],[25.4,-10.84,64,3.41,.26],[25.6,-9.91,65.9,3.33,.14]], [side,0,0]);
    strap([[12.23,.14,31.4,1.38,.55],[12.48,.4,40,2.58,1.28],[13.19,-.1,50,3.03,1.69],
      [14.64,-.65,58,3.45,1.12],[15.3,-.84,62,3.82,.37],[16.41,-.89,65.54,3.84,.21],[17.13,-.91,66.98,3.55,.13]], [0,1,0]);
    strap([[18.24,.24,31.4,1.43,.61],[23.11,.29,39,2.42,.99],[29.8,-.2,46,3.28,1.49],
      [34.39,-.71,53,3.68,1.54],[35.82,-.91,60,3.66,.65],[35.51,-.83,63,3.93,.29],[34.46,-.81,65.86,3.7,.12]], [0,1,0]);
    // Superior oblique reflects at the trochlea. Inferior oblique passes beneath
    // inferior rectus to reach the posterolateral sclera.
    strap([[13.43,2.69,32,1.28,.55],[12.65,6.66,42,2.27,1.15],[11.91,9.43,54,1.95,.91],
      [11.69,10.25,64.02,.85,.39],[12.55,10.79,65.55,.81,.39],[17.51,10.77,63.77,1.29,.38],
      [23.36,10.26,61.1,1.81,.37],[28.88,8.98,59.46,2.49,.31],[31.22,6.75,58.19,2.86,.21]], [side,.32,0],.56);
    strap([[12.65,-9.65,65.21,1.46,.46],[16.82,-11.49,63.8,2.38,.96],[23.66,-12.74,60.6,2.56,1.2],
      [29.28,-11.66,58.28,2.61,1.21],[33,-8.7,56.66,2.43,1.03],[33.91,-5.56,56.18,2.14,.64],
      [32.72,-3.27,54.44,2.63,.24]], [0,0,1],.89);
  }
  K.models[4]=function vision(part,high,sources) {
    K.globes(part,high,'eye');
    for(const side of [-1,1]) extrinsic(part,high,side);
    K.refit(part,high,sources);
  };
});
