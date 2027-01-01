// Refine the actual fitted structures, not a collection of replacement primitives.
// The original bank buffers remain read-only and are still used by Portrait.
globalThis[Symbol.for('cranial.study')].generators.push(function tissue(K) {
  'use strict';
  const {abs, min, max, sqrt, sin, cos, atan2} = Math;
  const {add, sub, mul, mad, lerp, unit, dot, cross, ortho, len, smooth, clamp, bell, noise, grain, rng, tube} = K;

  // One shared vertex per edge. Apply a Loop stencil on the *old* connectivity;
  // limit contraction at open ends, small branches and nonmanifold junctions.
  function refine(p, f, strength) {
    const n = p.length / 3, keys = new Map();
    const q = new Float32Array(p.length + 3 * f.length);
    const out = new Uint32Array(4 * f.length);
    const neighbors = new Float32Array(p.length), valence = new Uint16Array(n);
    let next = n;
    function edge(a, b, opposite) {
      const key = min(a,b) * n + max(a,b), seen = keys.get(key);
      let i;
      if (seen === undefined) {
        i = next++; keys.set(key,i);
        ++valence[a]; ++valence[b];
        for (let k = 0; k < 3; ++k) {
          const ia = 3*a+k, ib = 3*b+k;
          neighbors[ia] += p[ib]; neighbors[ib] += p[ia];
          q[3*i+k] = .5 * (p[ia] + p[ib]);
        }
      } else i = seen;
      for (let k = 0; k < 3; ++k) {
        q[3*i+k] += .125 * strength * (p[3*opposite+k] - .5*(p[3*a+k]+p[3*b+k]));
      }
      return i;
    }
    for (let j = 0; j < f.length; j += 3) {
      const a = f[j], b = f[j+1], c = f[j+2];
      const x = edge(a,b,c), y = edge(b,c,a), z = edge(c,a,b), i = j*4;
      out[i]=a; out[i+1]=x; out[i+2]=z; out[i+3]=x; out[i+4]=b; out[i+5]=y;
      out[i+6]=y; out[i+7]=c; out[i+8]=z; out[i+9]=x; out[i+10]=y; out[i+11]=z;
    }
    for (let i = 0; i < n; ++i) {
      const w = valence[i] > 2 ? .375 * strength : 0;
      for (let j = 3*i; j < 3*i+3; ++j) q[j] = p[j]*(1-w) + neighbors[j]*w/(valence[i] || 1);
    }
    return [q.subarray(0, next*3), out];
  }

  function material(tag, name) {
    if (tag === 'hind') return name.includes('vermis') ? 'folia' : 'medulla';
    if (tag === 'stem') return name.includes('Brainstem') ? 'medulla' : 'nerve';
    if (tag === 'nerve') return 'optic';
    if (tag === 'eye') return 'gland';
    if (tag === 'skull') return 'vault';
    if (tag === 'teeth') return name === 'Mandible' ? 'bone' : 'enamel';
    if (tag === 'spine') return name.includes('discs') ? 'disc' : 'bone';
    if (tag === 'nasal') return /turbinate|vestibule|passage/.test(name) ? 'concha' : 'sinus';
    if (tag === 'ears') {
      if (/nerve/.test(name)) return 'nerve';
      if (/malleus|incus|stapes|ring/.test(name)) return 'bone';
      if (/drum/.test(name)) return 'drum';
      if (/semicircular|cochlea|vestibule/.test(name)) return 'labyrinth';
      return 'airway';
    }
    if (tag === 'throat') {
      if (/cartilage|Epiglottis/.test(name)) return 'cartilage';
      return /tonsil/.test(name) ? 'tonsil' : 'airway';
    }
    return name === 'Tongue' ? 'tongue' : 'fibres';
  }

  // Directions from insertion to origin on one half of the fitted head. A ring,
  // a radiating fan and a strap have different families of fibre trajectories.
  const axes = {
    'Frontalis':[.14,1,-.31], 'Occipitalis':[.26,1,.11], 'Corrugator supercilii':[1,.36,-.26],
    'Procerus':[0,1,-.28], 'Nasalis':[1,.24,-.56], 'Alar nasalis':[.84,-.16,-.47],
    'Depressor septi nasi':[0,.9,.42], 'Levator labii superioris alaeque nasi':[-.24,1,.08],
    'Levator labii superioris':[.07,1,.07], 'Levator anguli oris':[.24,1,-.21],
    'Zygomaticus minor':[.54,1,-.46], 'Zygomaticus major':[.72,1,-.69], 'Risorius':[.71,.1,-1],
    'Depressor anguli oris':[.29,-1,-.24], 'Depressor labii inferioris':[.32,-1,-.25],
    'Mentalis':[.14,1,.24], 'Buccinator':[.35,.06,-1], 'Auricularis superior':[.2,1,-.1],
    'Auricularis posterior':[.2,-.15,-1], 'Masseter':[.25,1,.43],
    'Lateral pterygoid':[.82,.06,-1], 'Medial pterygoid':[.37,-1,-.32],
    'Mylohyoid':[1,.74,.31], 'Geniohyoid':[0,.38,1], 'Stylohyoid':[.38,1,-.45],
    'Sternohyoid':[.025,1,.11], 'Omohyoid':[.76,-1,-.36], 'Longus colli':[.06,1,.24],
    'Scalenes':[-.32,1,-.07], 'Levator scapulae':[-.31,1,.32], 'Splenius capitis':[.38,1,.17],
    'Trapezius':[-.47,1,.08], 'Sternocleidomastoid':[.44,1,-.4], 'Platysma':[.2,1,.3],
    'Hyoglossus':[.07,1,.54], 'Styloglossus':[.4,.64,-1], 'Palatoglossus':[.44,1,-.39]
  };
  function fibres(name, center, half) {
    const axis = unit(axes[name] || [0,1,0]);
    const u = unit(cross(axis, abs(axis[2]) < .85 ? [0,0,1] : [1,0,0])), v = cross(axis,u);
    return p => {
      const [x,y,z] = sub([abs(p[0]),p[1],p[2]],center);
      if (name.startsWith('Orbicularis')) {
        const lips = name.endsWith('oris'), a = lips ? p[0] : x, b = y*clamp(half[0]/half[1]*(lips?1.65:1),1,2.6);
        // No angular seam: the along-fibre modulation uses a Cartesian projection.
        return [Math.hypot(a,b), .42*z, b+.65*a];
      }
      if (name === 'Temporalis' || name === 'Genioglossus') {
        const d = y+1.28*half[1], e = z-.68*half[2];
        return [atan2(e,d)*half[1],.48*x,Math.hypot(d,e)];
      }
      if (name === 'Digastric') return [y-.022*z*z, x-.31*abs(z), z];
      const q = [x,y,z], t = dot(axis,q), bow = .0016*t*t;
      return [dot(u,q)+bow, dot(v,q)-.7*bow, t];
    };
  }

  // Walk a small branching vascular bed on the triangulated mucosa. Choosing
  // neighbours in the tangent plane keeps the twigs on the wall when it folds.
  function capillaries(mesh, base, start, tag, part, count, rand) {
    const n = mesh.n-base, first = new Int32Array(n).fill(-1);
    const next = new Int32Array(mesh.count-start), to = new Int32Array(next.length);
    for (let i = start; i < mesh.count; ++i) {
      const k = i-start, a = mesh.f[i]-base;
      to[k] = mesh.f[i + (k%3 === 2 ? -2 : 1)]; next[k] = first[a]; first[a] = k;
    }
    const blood = part(tag+':capillary');
    function walk(i, dir, steps, radius, level) {
      const line = [];
      for (let j = 0; j <= steps; ++j) {
        const p = mesh.pos(i), normal = mesh.normal(i), r = radius*(1-.82*j/steps);
        line.push([...mad(p,normal,r*.14),r]);
        const orthogonal = cross(normal,dir);
        if (level && j === Math.floor(steps*.37)) walk(i,unit(mad(dir,orthogonal,rand()>.5?1.6:-1.6)),Math.ceil(steps*.6),r*.78,level-1);
        dir = unit(ortho(mad(dir,orthogonal,rand(-.35,.35)),normal));
        let chosen = -1, score = .24, best;
        for (let k = first[i-base]; k >= 0; k = next[k]) {
          const t = unit(sub(mesh.pos(to[k]),p)), s = dot(t,dir)+rand(-.1,.1);
          if (s > score) { score = s; chosen = to[k]; best = t; }
        }
        if (chosen < 0) break;
        i = chosen; dir = unit(lerp(dir,best,.46));
      }
      for (let j = 1; j+1 < line.length; ++j) {
        const a = line[j]; line[j] = [...lerp(a,lerp(line[j-1],line[j+1],.5),.43),a[3]];
      }
      if (line.length > 3) tube(blood,line,{sides:6,step:.38,caps:false});
    }
    for (let i = 0; i < count; ++i) walk(base+Math.floor(rand(0,n)),unit([rand(-1,1),rand(-1,1),rand(-1,1)]),Math.floor(rand(13,36)),rand(.038,.101),2);
  }

  K.refit = function (part, high, sources) {
    const rand = rng(17039);
    for (const {tag, name, xyz, index} of sources) {
      const mat = material(tag,name), mesh = part(tag+':'+mat), base = mesh.n, start = mesh.count;
      const tiny = /nerve|optic|labyrinth|drum/.test(mat) || tag === 'ears';
      const rounds = mat === 'folia' || (high && xyz.length < 6100 && !tiny) || xyz.length < 1700 ? 2 : 1;
      let p = Float32Array.from(xyz,x=>x/220), f = index;
      for (let j = 0; j < rounds; ++j) [p,f] = refine(p,f,tiny ? .59 : (j ? .76 : 1));
      const low = [Infinity,Infinity,Infinity], highPt = [-Infinity,-Infinity,-Infinity];
      for (let i = 0; i < p.length; i += 3) {
        mesh.point(p[i],p[i+1],p[i+2]);
        for (let j = 0; j < 3; ++j) {
          const t = j ? p[i+j] : abs(p[i]); low[j] = min(t,low[j]); highPt[j] = max(t,highPt[j]);
        }
      }
      for (let j = 0; j < f.length; j += 3) mesh.tri(base+f[j],base+f[j+1],base+f[j+2]);
      const center = lerp(low,highPt,.5), half = sub(highPt,center).map(t=>max(.01,t));
      mesh.normals(base,start);
      const data = mesh.v;
      // Signed normal variation provides a local cavity term even at scales
      // smaller than a screen pixel. Only compare incident triangles.
      const curvature = new Float32Array(mesh.n-base), weights = new Float32Array(curvature.length);
      for (let j = 0; j < f.length; ++j) {
        const a = f[j], b = f[j+(j%3===2?-2:1)], ia = (a+base)*10+3, ib = (b+base)*10+3;
        for (let k = 0; k < 3; ++k) {
          const d = p[3*b+k]-p[3*a+k];
          curvature[a] += d*data[ia+k]; weights[a] += abs(d);
          curvature[b] -= d*data[ib+k]; weights[b] += abs(d);
        }
      }
      let t0 = Infinity, t1 = -Infinity;
      const fibre = mat === 'fibres' && fibres(name,center,half);
      const seed = rand(0,33);
      for (let j = base; j < mesh.n; ++j) {
        const a = j*10, pt = mesh.pos(j), [x,y,z] = pt;
        const k = j-base;
        const hollow = clamp(3.8*curvature[k]/(weights[k] || 1),-.6,1);
        const mid = grain(pt,.32,seed), fine = grain(pt,1.18,seed);
        let h = 0, d = [hollow,mid,(y-center[1])/half[1],seed];
        if (mat === 'folia') {
          // The thin leaves of the cerebellum sweep around the two lobes and
          // tighten at the midline. Use normal displacement, not painted bands.
          const t = y+.087*abs(x)+.16*(z-center[2]) + .003*(z-center[2])**2;
          const phase = t*.71+grain(pt,.074)*.76+.09*mid;
          const lobe = .5+.5*cos(6.283185*phase), major = .5+.5*cos(6.283185*(t*.121+.21*grain(pt,.08)));
          h = .28-.83*lobe**3-1.12*major**6+.09*mid;
          d = [hollow,phase,lobe,major];
        } else if (mat === 'medulla') {
          h = .18*grain(pt,.115)+.056*mid+.035*fine;
        } else if (mat === 'vault' || mat === 'bone') {
          const scale = mat === 'vault' ? 1 : tiny ? .11 : .51;
          h = scale*(.31*grain(pt,.089)+.137*mid+.072*fine-.16*max(0,hollow));
        } else if (mat === 'enamel') {
          d[2] *= name.includes('Upper') ? -1 : 1;
          h = .022*mid+.009*fine;
        } else if (fibre) {
          d = fibre(pt); t0 = min(t0,d[2]); t1 = max(t1,d[2]);
          const r = noise(d[0]*.62,d[1]*.69,d[2]*.085+seed);
          h = .12*r+.052*mid+.037*fine;
          d.push(seed);
        } else if (mat === 'tongue') {
          h = (.18*mid+.139*fine-.34*bell(x/.62))*smooth(-.4,.6,data[a+4]);
          d[3] = data[a+4];
        } else if (mat === 'sinus') {
          const lobe = grain(pt,.17,seed);
          const bony = /frontal|maxillary|sphenoid/.test(name) ? 1 : .45;
          const septum = bell((grain(pt,.073,seed)+.063*mid)*6.3);
          h = bony*(.64*lobe+.2*mid-.58*septum+.083*fine); d[1] = septum;
        } else if (mat === 'concha') {
          h = .16*noise(x*.4,y*.58,z*.12)+.079*mid+.037*fine;
        } else if (mat === 'tonsil' || mat === 'gland') {
          h = .19*mid+.16*fine+.26*abs(grain(pt,.61,seed));
        } else if (mat === 'airway' || mat === 'cartilage') {
          h = (tiny?.032:.107)*mid+.033*fine;
        } else h = .016*fine+.026*mid;
        for (let t = 0; t < 3; ++t) data[a+t] += h*data[a+t+3];
        for (let t = 0; t < 4; ++t) data[a+6+t] = d[t];
      }
      if (fibre) {
        const insertion = /Orbicularis|Platysma|Buccinator/.test(name) ? .13 : name === 'Temporalis' ? .55 : .88;
        for (let j = base*10; j < mesh.n*10; j += 10) {
          const t = (data[j+8]-t0)/max(.01,t1-t0), w = noise(data[j+6]*.54,seed,data[j+8]*.07);
          data[j+9] = insertion*smooth(.29,.025,min(t,1-t)+.09*w);
        }
      }
      if (/sinus|concha|tonsil|gland|optic/.test(mat) || (mat === 'airway' && tag === 'throat')) {
        capillaries(mesh,base,start,tag,part,min(42,Math.ceil((mesh.n-base)/530)),rand);
      }
    }
  };
  K.models[2] = K.models[5] = K.refit;
  K.models[6] = function muscles(part, high, source) {
    K.refit(part, high, source);
    K.globes(part, high, 'orbit');
  };
});
