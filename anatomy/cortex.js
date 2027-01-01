// Two longitudinal charts, anterior pole -> occipital pole. The second
// coordinate runs from the superior margin, over the operculum and temporal
// lobe, then back along the medial wall. Distances are approximately mm near
// the equator. This also gives vessels and electrical arbors a common surface.
globalThis[Symbol.for('cranial.study')].generators.push(function cortex(K) {
  'use strict';
  const {sin, cos, PI, min, max, abs, sqrt, exp, floor, ceil} = Math;
  const {smooth, bell, clamp, mix, noise, cubic, rng, unit, sub, len, curve} = K;
  const wrap = (r,n) => ((r%n)+n)%n;
  const outline = [
    [.024,.95],[.155,1],[.312,.976],[.463,.918],[.607,.834],[.748,.711],
    [.862,.55],[.941,.362],[.991,.16],[1,-.054],[.978,-.27],[.929,-.48],
    [.856,-.674],[.755,-.854],[.617,-.963],[.461,-1],[.312,-.91],[.163,-.797],
    [.039,-.754],[.003,-.621],[0,-.42],[0,-.21],[0,0],[0,.21],[0,.423],
    [.001,.632],[.003,.842]
  ];
  function section(r) {
    const t = wrap(r,270)*.1, k = floor(t);
    const a = outline[wrap(k-1,27)], b = outline[k%27], c = outline[(k+1)%27], d = outline[(k+2)%27];
    return [cubic(a[0],b[0],c[0],d[0],t-k),cubic(a[1],b[1],c[1],d[1],t-k),r];
  }
  const roll = a => max(.012,sin(PI*clamp(a/210)))**.81;
  function shell(a, r, side, profile) {
    r = wrap(r,270);
    const [w,h] = profile || section(r);
    const c = roll(a), s = cos(PI*a/210), back = smooth(134,212,a);
    const temporal = bell((r-135)/27)*bell((a-79)/32);
    const ventral = bell((r-171)/20)*bell((a-105)/27);
    const frontal = smooth(81,34,a);
    let x = .76 + 11*(1-c)**4 + (59.8-2.6*s+1.1*side*back)*c*w;
    let y = 34.8 + 1.55*s - 9.3*back + h*(47.1-2.7*s)*c;
    let z = -9.6+72.9*s;
    y += (7.3*frontal*max(0,-h)-9.1*temporal+8.8*ventral)*c;
    z += (7.8*temporal + 1.9*w*bell((a-125)/39) + 1.55*side*back)*c;
    // Small asymmetries in the poles and the broad pressure contours.
    const d = noise(.046*x+side*9,.05*y,.045*z)*1.38+.52*noise(.106*x,.088*y,.1*z+side*8);
    x += c*(w*d+1.48*temporal) + .23*sin(.105*z+.086*y)*side;
    y += h*d*c; z += s*d;
    return [x*side,y,z];
  }
  K.corticalEnvelope = shell;

  // Landmarks drawn on the unrolled chart. Lines may pass beyond the superior
  // margin (negative coordinates) onto the opposing medial surface. Each has a
  // separate depth and shoulder width. Small sulci are not tiled copies.
  const sulci = [
    // Sylvian fissure, anterior rami, central sulcus with a hand knob, and
    // discontinuous precentral / postcentral sulci.
    [1.34,1.24, 59,154, 66,135, 70,116, 79,106, 96,103, 110,99, 122,97, 136,88, 141,77],
    [.92,.83, 79,106, 76,95, 65,95, 61,91], [.89,.83, 80,105, 83,95, 81,88],
    [1.23,1.06, 123,-11, 121,5, 116,18, 118,30, 111,36, 111,46, 116,51, 112,56, 106,55, 102,63, 103,75, 96,85, 97,96],
    [.92,.96, 106,6, 105,17, 99,29, 102,39, 96,47, 97,58],
    [.95,.97, 99,57, 90,64, 90,77, 86,85],
    [1,.99, 135,1, 131,16, 133,28, 125,40, 128,50, 121,61, 118,72],
    [.92,.88, 123,69, 113,78, 112,88, 106,94],
    // Superior, middle and inferior frontal, orbital and olfactory sulci.
    [1.02,1.1, 19,64, 26,49, 37,36, 53,35, 60,42, 70,39, 79,28, 89,31, 101,25],
    [.93,.96, 33,72, 44,68, 54,73, 70,69, 80,74, 91,71],
    [.76,.96, 46,51, 53,56, 64,54, 72,58, 79,49, 91,45],
    [.69,.82, 39,69, 41,60, 36,53, 28,57], [.8,.87, 63,11, 67,24, 78,20, 83,8, 94,13],
    [.82,.87, 24,1, 32,16, 45,10, 51,21, 60,22], [.62,.89, 82,24, 88,22, 92,15],
    [.98,.87, 19,106, 32,87, 42,95, 49,91, 55,87, 61,94],
    [.74,.83, 50,80, 57,74], [.83,.9, 9,59, 16,72, 20,86],
    [.85,.87, 31,119, 40,112, 54,119, 61,114, 63,102],
    [.8,.81, 39,106, 40,128, 35,141], [.88,.95, 44,151, 56,139, 54,121],
    [1,.96, 26,168, 41,165, 57,166, 71,160, 75,171],
    [.73,.87, 17,114, 20,133, 26,149],
    // Temporal gyri, collateral and occipitotemporal sulci.
    [1.04,1.07, 71,132, 77,120, 92,119, 102,114, 117,112, 131,104, 145,104, 151,92, 160,89, 167,75],
    [.72,.86, 118,111, 124,118, 132,119], [.8,.9, 148,93, 150,79, 158,69],
    [.96,1, 80,142, 89,132, 102,133, 111,128, 117,131, 129,128, 142,118, 151,116],
    [.77,.86, 96,122, 97,130], [.79,.91, 75,150, 88,147, 99,153, 108,144],
    [1.05,.99, 110,143, 119,146, 129,141, 136,143, 148,135, 157,124, 171,119, 180,107],
    [1.07,1, 90,170, 108,166, 124,159, 137,162, 149,156, 157,159, 170,151, 187,148],
    [.68,.8, 127,139, 134,150], [.66,.87, 103,117, 106,123],
    // Intraparietal and parieto-occipital region, lateral occipital branches.
    [1.05,1.04, 122,61, 134,56, 146,48, 154,52, 159,43, 171,38, 183,45],
    [.86,.96, 134,57, 138,64, 151,62, 156,69], [.77,.92, 163,58, 173,55, 177,64, 191,72],
    [.88,.96, 145,-3, 146,12, 142,26, 150,34, 153,45],
    [.89,.86, 158,2, 165,13, 162,27, 154,28], [.72,.82, 177,4, 172,18, 178,29, 189,27],
    [.82,.93, 161,101, 166,89, 178,92, 187,84], [.91,.93, 164,133, 177,133, 186,115, 200,105],
    [.73,.86, 151,108, 159,113, 162,126],
    // Medial wall: cingulate sulcus and marginal ramus, calcarine fissure.
    [1.11,1, 62,-77, 46,-72, 45,-54, 56,-41, 67,-33, 84,-31, 96,-23, 114,-25, 126,-28, 137,-14, 138,-6],
    [.81,.9, 32,-65, 30,-36, 48,-29, 56,-19, 68,-20],
    [.79,.83, 23,-12, 38,-17, 44,-8], [.77,.94, 61,-4, 65,-14, 80,-12, 89,-18],
    [.82,.86, 94,-7, 108,-14, 115,-8],
    [.98,1.02, 86,-68, 70,-66, 64,-54, 80,-46, 99,-46, 111,-42, 126,-48, 134,-63],
    [.76,.94, 136,-36, 149,-32, 152,-20],
    [1.24,1.05, 135,-71, 148,-64, 164,-61, 174,-69, 188,-58, 202,-64],
    [1.16,1.1, 166,-61, 157,-47, 164,-34, 164,-12, 158,-2],
    [.89,.97, 146,-90, 162,-82, 177,-91, 188,-85], [.74,.91, 177,-51, 183,-27, 194,-30]
  ];

  function relief(side,nr,na) {
    const sx = na/210, sy = nr/270, inv = 1/sx, invY = 1/sy;
    const field = new Float32Array(nr*(na+1)), rand = rng(side > 0 ? 17311 : 8439);
    function groove(line, depth, width, warp = true) {
      const p = curve(line,1.12), salt = rand(0,62);
      for (let i = 0; i < p.length; ++i) {
        const a = p[i][0], r = p[i][1];
        if (warp) {
          const s = side*7.12;
          p[i][0] += 3.6*noise(a*.056,r*.059,s)+1.71*noise(a*.181,r*.167,salt)+.41*noise(a*.48,r*.42,s);
          p[i][1] += 4.1*noise(a*.058,r*.056,s+4)+1.83*noise(a*.164,r*.17,salt+3)+.49*noise(a*.4,r*.48,s+4);
        }
      }
      // Minimum distance to a continuous segment, not a string of spheres. A
      // tight inner cleft, steep banks and broad rounded shoulders are carved
      // into the tessellated surface at three different spatial scales.
      for (let i = 1; i < p.length; ++i) {
        const [a,r] = p[i-1], b = p[i][0], s = p[i][1];
        const metric = max(.205,roll((a+b)*.5));
        const dx = b-a, dy = (s-r)*metric, invL = 1/max(.0001,dx*dx+dy*dy);
        const size = width*(.97+.19*noise(a*.094,r*.076,salt+2))*mix(.72,1,metric);
        const amp = depth*(.94+.16*noise(a*.14,r*.12,salt))*mix(.53,1,metric)*mix(.51,1,smooth(0,4,min(i,p.length-i)));
        const reach = size*8.7, scale = 1/(size*size);
        const x0=max(0,floor((min(a,b)-reach)*sx)), x1=min(na,ceil((max(a,b)+reach)*sx));
        const y0=floor((min(r,s)-reach/metric)*sy), y1=ceil((max(r,s)+reach/metric)*sy);
        for (let x = x0; x <= x1; ++x) {
          const u = x*inv-a, row = x*nr;
          for (let y = y0; y <= y1; ++y) {
            const v = (y*invY-r)*metric, t = clamp((u*dx+v*dy)*invL);
            const d = ((u-dx*t)**2+(v-dy*t)**2)*scale;
            if (d > 75) continue;
            const k = row+(y+2*nr)%nr;
            const h = amp*(2.68*exp(-d*.059)+2.41*exp(-d*.222)+2.36*exp(-d*1.18));
            if (h > field[k]) field[k] = h;
          }
        }
      }
    }
    for (const [depth,width,...xy] of sulci) {
      const points = [];
      for (let j = 0; j < xy.length; j += 2) points.push([xy[j],xy[j+1],0]);
      groove(points,depth,width);
    }
    // Short interrupted tertiary folds grow only in unoccupied crowns.
    for (let k = 0; k < 460; ++k) {
      const a = rand(15,197), r = rand(5,194);
      if (field[Math.round(a*sx)*nr+Math.round(r*sy)] > .055) continue;
      const angle = rand(0,PI*2), dx = cos(angle), dy = sin(angle)/roll(a);
      groove([[a-dx*4,r-dy*4,0],[a,r,0],[a+dx*3+rand(-2,2),r+dy*4,0],
        [a+dx*rand(6,10),r+dy*8+rand(-3,3),0]],rand(.34,.69),rand(.59,.88),false);
    }
    // Round the ridges between competing sulci. Smooth the broad component
    // only, wrapping over the superior margin but retaining the deep fundi.
    const broad = field.slice(), temp = new Float32Array(field.length);
    const radius = max(1,Math.round(sx*.98));
    for (let pass=0;pass<2;++pass) {
      for (let x=0; x<=na; ++x) for (let y=0; y<nr; ++y) {
        let sum=0;
        for (let k=-radius;k<=radius;++k) sum+=broad[x*nr+(y+k+nr)%nr];
        temp[x*nr+y]=sum/(radius*2+1);
      }
      for (let x=0; x<=na; ++x) for (let y=0; y<nr; ++y) {
        let sum=0;
        for (let k=-radius;k<=radius;++k) sum+=temp[clamp(x+k,0,na)*nr+y];
        broad[x*nr+y]=sum/(radius*2+1);
      }
    }
    for (let i=0; i<field.length; ++i) field[i]=mix(field[i],broad[i],.73*smooth(4.7,.04,field[i]));
    return field;
  }

  function hemisphere(mesh, side, high) {
    const nr = high ? 640 : 462, na = high ? 478 : 354;
    const profiles = Array.from({length:nr},(_,i)=>section(i*270/nr));
    const depth = relief(side,nr,na), firstIndex = mesh.count;
    const base = mesh.grid(nr,na,(u,t,j)=>shell(t*210,u*270,side,profiles[j]),true);
    // Close both poles. Average the terminal ring rather than flattening the
    // anterior and occipital ends against a common sagittal plane.
    for (const end of [0,na]) {
      const row = base + end*nr, center = [0,0,0];
      for (let j=0; j<nr; ++j) for (let k=0; k<3; ++k) center[k]+=mesh.v[(row+j)*10+k]/nr;
      const pole = mesh.point(center[0],center[1],center[2]+(end ? -.038 : .038),0,0,.74,side);
      for (let j=0; j<nr; ++j) {
        const a = row+j, b = row+(j+1)%nr;
        if(end)mesh.tri(pole,a,b);else mesh.tri(pole,b,a);
      }
    }
    mesh.normals(base,firstIndex);
    const v = mesh.v, temp = new Float32Array(depth.length*3);
    for (let i = 0; i < depth.length; ++i) {
      const k = (base+i)*10;
      for (let d = 0; d < 3; ++d) temp[3*i+d] = v[k+d];
    }
    for (let i = 0; i < depth.length; ++i) {
      const k = (base+i)*10, r = i%nr, a = floor(i/nr);
      const prev = r ? i-1 : i+nr-1, next = r+1===nr ? i-nr+1 : i+1;
      const top = a ? i-nr : i, bottom = a===na ? i : i+nr;
      const x=v[k], y=v[k+1], z=v[k+2];
      const h = .61*depth[i]+.0975*(depth[prev]+depth[next]+depth[top]+depth[bottom]);
      const dr = depth[next]-depth[prev], da = depth[bottom]-depth[top];
      const push = .56*bell((h-3.25)/2.35)/(sqrt(dr*dr+da*da)+.24);
      const grit = noise(x*.34,y*.3,z*.33);
      const bulge = .74+.61*noise(x*.136,y*.13,z*.14)+.14*grit;
      const cut = (bulge-h)*side*smooth(0,6,min(a,na-a));
      // Draw opposing lips inward without collapsing the bottom of the sulcus.
      for (let j = 0; j < 3; ++j) {
        v[k+j] += cut*v[k+3+j] + push*(dr*(temp[next*3+j]-temp[prev*3+j])+da*(temp[bottom*3+j]-temp[top*3+j]));
      }
      v[k] = side*max(.29,side*v[k]);
      v[k+6] = min(1,h/6.4); v[k+7] = grit; v[k+8] = bulge; v[k+9] = side;
    }
    mesh.normals(base,firstIndex);
    // Bilinear access to the final (not just the nominal) pial surface. Large
    // vessels bridge a little of the deep clefts; fine twigs follow either bank.
    return (a,r,offset=0,bridge=0) => {
      const x = clamp(a/210,.0001,.9999)*na, y = wrap(r,270)*nr/270;
      const j = floor(x), i = floor(y), p = (base+j*nr+i)*10, q = p+(i===nr-1 ? 1-nr : 1)*10;
      const sample = d => mix(mix(v[p+d],v[q+d],y-i),mix(v[p+nr*10+d],v[q+nr*10+d],y-i),x-j);
      const out = [sample(0),sample(1),sample(2)];
      if (bridge) {
        const raw = shell(a,r,side), w = bridge*smooth(.07,.86,sample(6));
        for (let k = 0; k < 3; ++k) out[k] = mix(out[k],raw[k],w);
      }
      if (offset) for (let k = 0; k < 3; ++k) out[k] += offset*sample(3+k)*side;
      return out;
    };
  }

  function impulses(part,side,surface,high) {
    const ribbons = part('mantle:arbor'), dots = part('mantle:synapse');
    ribbons.tangents = dots.tangents = true;
    const rand = rng(side>0 ? 9376 : 119311);
    for (let cell = 0; cell < 55; ++cell) {
      const a = rand(24,187), r = rand(4,172), angle = rand(0,PI*2);
      const seed = rand(0,60), tint = rand(), speed = rand(79,146);
      const node = (p,t,weight) => dots.point(...p,t,seed,weight,tint);
      function axon(u,v,b,length,width,delay,order) {
        const line = [surface(u,v,.31)];
        const step = high ? .39 : .56, bend = rand(-.035,.035);
        let travel = delay;
        for (let j = 1; j <= length/step; ++j) {
          b += rand(-.235,.235)+bend;
          u += step*cos(b); v += step*sin(b)/max(.5,roll(u));
          if (u < 7 || u > 203) break;
          const pt = surface(u,v,.31), dist = len(sub(pt,line[line.length-1]));
          line.push(pt); travel += dist/speed;
          if (order && j > 2 && rand() < (order===2?.17:.155)*step) {
            const branch = b + (rand()<.5 ? -1 : 1)*rand(.58,1.32);
            node(pt,travel,width*.57);
            axon(u,v,branch,rand(.19,.46)*length,.68*width,travel,order-1);
          }
        }
        const end = line.length-1;
        if (!end) return;
        for (let j = 0; j <= end; ++j) {
          const tangent = unit(sub(line[min(end,j+1)],line[max(0,j-1)]));
          if (j) delay += len(sub(line[j],line[j-1]))/speed;
          const w = width*mix(1,.49,j/end);
          for (const sign of [-1,1]) {
            const id = ribbons.point(...line[j],delay,seed,w*sign,tint);
            ribbons.v.set(tangent,id*10+3);
          }
          const id = ribbons.n-2;
          if (j) ribbons.quad(id-2,id-1,id+1,id);
        }
        node(line[end],delay,width);
      }
      node(surface(a,r,.36),0,1.3);
      axon(a,r,angle,rand(23,41),1,0,2);
      for (let j = 0; j < 4; ++j) axon(a,r,angle+rand(1.2,5.1),rand(5,14),rand(.59,.8),0,1);
    }
  }

  K.models[1] = function neuro(part, high, sources) {
    const maps = {};
    for (const side of [-1,1]) {
      maps[side] = hemisphere(part('mantle:cortex'),side,high);
      impulses(part,side,maps[side],high);
    }
    K.refit(part, high, sources);
    // The same preload worker builds Vessels next. Fit the shared pial tree
    // to these folds instead of constructing two overlapping circulations.
    K.corticalSurface = maps;
  };
});
