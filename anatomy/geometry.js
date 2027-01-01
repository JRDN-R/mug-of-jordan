// All model coordinates are millimetres. +Y is superior; +Z is anterior.
// These factories can run in a worker or, for restrictive file: viewers, on the page.
globalThis[Symbol.for('cranial.study')].generators.push(function geometry(K) {
  'use strict';
  const TAU = 2 * Math.PI, { sin, cos, sqrt, abs, floor, max, min, exp } = Math;
  const clamp = (a, lo = 0, hi = 1) => min(hi, max(lo, a));
  const mix = (a, b, t) => a + t * (b - a);
  function smooth(a, b, x) { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); }
  const bell = t => exp(-t * t);
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, b) => [a[0] * b, a[1] * b, a[2] * b];
  const mad = (a, b, t) => [a[0] + t * b[0], a[1] + t * b[1], a[2] + t * b[2]];
  const lerp = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => sqrt(dot(a, a));
  const unit = a => mul(a, 1 / (len(a) || 1));
  const ortho = (a, n) => mad(a, n, -dot(a, n));
  const flip = (p, side) => [p[0] * side, p[1], p[2], ...p.slice(3)];
  function rng(seed) {
    return (lo = 0, hi = 1) => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return mix(lo, hi, seed / 4294967296);
    };
  }
  const random = rng(932597), field = new Float32Array(64 * 64 * 64);
  for (let i = 0; i < field.length; ++i) field[i] = random(-1, 1);
  function noise(x, y, z) {
    const ix = floor(x), iy = floor(y), iz = floor(z);
    x -= ix; y -= iy; z -= iz;
    x *= x * (3 - 2 * x); y *= y * (3 - 2 * y); z *= z * (3 - 2 * z);
    const a = ix & 63, b = (ix + 1) & 63, c = (iy & 63) << 6, d = ((iy + 1) & 63) << 6;
    const e = (iz & 63) << 12, f = ((iz + 1) & 63) << 12;
    return mix(mix(mix(field[e+c+a], field[e+c+b], x), mix(field[e+d+a], field[e+d+b], x), y),
               mix(mix(field[f+c+a], field[f+c+b], x), mix(field[f+d+a], field[f+d+b], x), y), z);
  }
  const grain = (p, scale, phase = 0) => noise(p[0] * scale + phase, p[1] * scale, p[2] * scale);

  // Interpolating centre lines. The fourth component, if present, is the radius,
  // not a scale applied after tessellation. Preserve the exact branch junctions.
  function cubic(a, b, c, d, t) {
    return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  function at(path, t) {
    const k = clamp(t) * (path.length - 1), i = min(path.length - 2, floor(k));
    const a = path[max(i - 1, 0)], b = path[i], c = path[i + 1], d = path[min(i + 2, path.length - 1)];
    return b.map((v, j) => cubic(a[j], v, c[j], d[j], k - i));
  }
  function curve(path, step = 1) {
    const line = [path[0].slice()];
    for (let i = 1; i < path.length; ++i) {
      const pieces = max(1, Math.ceil(len(sub(path[i], path[i - 1])) / step));
      for (let j = 1; j <= pieces; ++j) line.push(at(path, (i - 1 + j / pieces) / (path.length - 1)));
    }
    return line;
  }
  function arc(path) {
    const s = new Float32Array(path.length);
    for (let i = 1; i < path.length; ++i) s[i] = s[i-1] + len(sub(path[i], path[i-1]));
    return s;
  }

  // Interleaved position, area-weighted normal, four material coordinates.
  class Mesh {
    constructor(name) {
      this.name = name; this.v = new Float32Array(10240); this.f = new Uint32Array(6144);
      this.n = this.count = 0;
    }
    point(x, y, z, a = 0, b = 0, c = 0, d = 0) {
      const i = this.n * 10;
      if (i === this.v.length) { const tmp = new Float32Array(i * 2); tmp.set(this.v); this.v = tmp; }
      const v = this.v;
      v[i] = x; v[i+1] = y; v[i+2] = z;
      v[i+6] = a; v[i+7] = b; v[i+8] = c; v[i+9] = d;
      return this.n++;
    }
    tri(a, b, c) {
      const i = this.count;
      if (i === this.f.length) { const tmp = new Uint32Array(i * 2); tmp.set(this.f); this.f = tmp; }
      this.f[i] = a; this.f[i+1] = b; this.f[i+2] = c; this.count += 3;
    }
    quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
    pos(i) { i *= 10; return [this.v[i], this.v[i+1], this.v[i+2]]; }
    normal(i) { i = i * 10 + 3; return [this.v[i], this.v[i+1], this.v[i+2]]; }
    grid(nx, ny, fn, loopX = false, loopY = false) {
      const cols = nx + (loopX ? 0 : 1), rows = ny + (loopY ? 0 : 1), first = this.n;
      for (let j = 0; j < rows; ++j) for (let i = 0; i < cols; ++i) {
        this.point(...fn(i / nx, j / ny, i, j));
      }
      for (let j = 0; j < ny; ++j) {
        const r = first + j * cols, s = first + ((j+1) % rows) * cols;
        for (let i = 0; i < nx; ++i) {
          const a = (i+1) % cols;
          this.quad(r+i, r+a, s+a, s+i);
        }
      }
      return first;
    }
    // A material batch may contain many independent structures. Calculate just
    // the newly appended island during sculpting, then the full batch at pack().
    normals(firstPoint = 0, firstIndex = 0) {
      const {v, f} = this, start = firstPoint * 10 + 3;
      for (let j = start; j < this.n * 10; j += 10) v[j] = v[j+1] = v[j+2] = 0;
      for (let i = firstIndex; i < this.count; i += 3) {
        const a = f[i] * 10, b = f[i+1] * 10, c = f[i+2] * 10;
        const x = v[b]-v[a], y = v[b+1]-v[a+1], z = v[b+2]-v[a+2];
        const u = v[c]-v[a], w = v[c+1]-v[a+1], t = v[c+2]-v[a+2];
        const nx = y*t-z*w, ny = z*u-x*t, nz = x*w-y*u;
        v[a+3] += nx; v[a+4] += ny; v[a+5] += nz;
        v[b+3] += nx; v[b+4] += ny; v[b+5] += nz;
        v[c+3] += nx; v[c+4] += ny; v[c+5] += nz;
      }
      for (let i = start; i < this.n * 10; i += 10) {
        const q = 1 / (sqrt(v[i]*v[i]+v[i+1]*v[i+1]+v[i+2]*v[i+2]) || 1);
        v[i] *= q; v[i+1] *= q; v[i+2] *= q;
      }
    }
    pack() {
      // Keep all six systems resident. Quantize only after sculpting and normal
      // generation: 20 bytes/vertex, with 1/192 mm positions, signed unit normals
      // (tangents for pulses), and separate scales for the four tissue channels.
      if (!this.tangents) this.normals();
      const {v,n,count}=this, size=n*10, vertices=new Int16Array(size);
      const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
      const scale=[1,this.tangents?64:1,1,1];
      for (let i=0; i<size; i+=10) {
        for (let j=0; j<3; ++j) {
          const x=v[i+j]; lo[j]=min(lo[j],x); hi[j]=max(hi[j],x);
          vertices[i+j]=Math.round(x*192);
          vertices[i+3+j]=Math.round(clamp(v[i+3+j],-1,1)*32767);
        }
        for (let j=0; j<4; ++j) scale[j]=max(scale[j],abs(v[i+6+j]));
      }
      if (![...lo,...hi,...scale].every(Number.isFinite) || max(...hi)>170.66 || min(...lo)<-170.66) {
        throw Error('Invalid geometry: '+this.name);
      }
      for (let i=6; i<size; i+=10) for (let j=0; j<4; ++j) {
        vertices[i+j]=Math.round(v[i+j]*32767/scale[j]);
      }
      const faces=n<65536 ? new Uint16Array(this.f.subarray(0,count)) : this.f.slice(0,count);
      return {name:this.name,vertices,faces,lo,hi,scale};
    }
  }
  function ellipsoid(mesh, center, radii, modify, n = 48, m = 30) {
    mesh.grid(n, m, (u, v) => {
      const a = TAU * u, b = (v - .5) * (Math.PI - .00004);
      const dir = [cos(b)*sin(a), sin(b), cos(b)*cos(a)];
      const p = center.map((c, i) => c + dir[i] * radii[i]);
      return modify ? modify(p, dir, a, b) : p;
    }, true);
  }
  // Parallel-transported frames avoid corkscrews in small vessels and axons.
  function tube(mesh, control, options = {}) {
    const {sides = 12, step = 1, radius = 1, aspect = 1, attr, axis, raw = false, caps = true} = options;
    const p = raw ? control : curve(control, step), s = arc(p), end = p.length - 1, length = s[end];
    if (length < .0001) return s;
    let n, b;
    const first = mesh.n;
    for (let i = 0; i <= end; ++i) {
      let t = unit(sub(p[min(i+1, end)], p[max(i-1, 0)]));
      if (dot(t, t) < .5) t = i ? unit(sub(p[i], p[i-1])) : [0,1,0];
      if (!n) n = axis || (abs(t[2]) < .9 ? [0,0,1] : [1,0,0]);
      n = unit(ortho(n, t));
      if (dot(n, n) < .5) n = unit(cross(t, abs(t[0]) > .8 ? [0,1,0] : [1,0,0]));
      b = cross(t, n);
      const r = max(.008, p[i][3] ?? radius), f = s[i] / length;
      for (let j = 0; j < sides; ++j) {
        const a = j * TAU / sides, pos = mad(mad(p[i], n, r * cos(a)), b, aspect * r * sin(a));
        const data = attr ? attr(s[i], a, r, f, i, j) : [s[i], a, r, 0];
        mesh.point(pos[0], pos[1], pos[2], ...data);
      }
      if (!i) continue;
      const k = first + (i-1) * sides;
      for (let j = 0; j < sides; ++j) {
        const l = k + (j+1) % sides;
        mesh.quad(k+j, l, l+sides, k+j+sides);
      }
    }
    if (caps) for (let j = 1; j < sides - 1; ++j) {
      const tail = first + end * sides;
      mesh.tri(first, first+j+1, first+j); mesh.tri(tail, tail+j, tail+j+1);
    }
    return s;
  }
  K.build = function (name, quality, sources) {
    const parts = new Map();
    const part = key => {
      if (!parts.has(key)) parts.set(key, new Mesh(key));
      return parts.get(key);
    };
    K.models[name](part, quality, sources);
    const result = [];
    for (const [key, mesh] of parts) {
      if (mesh.n) result.push(mesh.pack());
      parts.delete(key);
    }
    return result;
  };
  Object.assign(K, { TAU, clamp, mix, smooth, bell, add, sub, mul, mad, lerp, dot, cross, len, unit,
    ortho, flip, rng, noise, grain, cubic, at, curve, arc, Mesh, tube, ellipsoid, models: {} });
});
