import * as THREE from 'three'
import type { Part, SurfaceKind } from '../editor/types'

// All templates share one small mipmapped source. Projection is in local metres
// so joints and stone veins stay aligned through motion and across cutouts.
let noise: THREE.DataTexture | undefined
export function grainNoise() {
  if (noise) return noise
  const data = new Uint8Array(256 * 256)
  let seed = 38275
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    data[i] = seed >>> 24
  }
  noise = new THREE.DataTexture(data, 256, 256, THREE.RedFormat)
  noise.magFilter = THREE.LinearFilter
  noise.minFilter = THREE.LinearMipMapLinearFilter
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping
  noise.generateMipmaps = true
  noise.needsUpdate = true
  return noise
}

export function finishIndex(surface: SurfaceKind, part: Part) {
  if (surface === 'wood') {
    if (part.shape === 'cyl') {
      const [rx,,rz] = part.opts?.rot ?? [0,0,0]
      return Math.abs(Math.sin(rz)) > 0.707 ? 1 : Math.abs(Math.sin(rx)) > 0.707 ? 3 : 2
    }
    if ('size' in part && part.size[1] > Math.max(part.size[0], part.size[2])) return 2
    return 'size' in part && part.size[2] > part.size[0] ? 3 : 1
  }
  if (surface === 'marble') return 4
  if (surface === 'fabric' || surface === 'leather') return 5
  if (surface === 'stone') return 6
  if (surface === 'metal') return 7
  if (surface === 'foliage') return 8
  return 0
}

export const finishShader = /* glsl */ `
varying vec4 vFinish;
uniform sampler2D grainNoise;
float grain(vec2 p){ return texture2D(grainNoise,(p+0.5)/256.0).r-0.5; }
float finishTone(){
  float kind = vFinish.w;
  if(kind < 0.5) return 1.0;
  vec3 q = vFinish.xyz;
  vec2 p = vec2(q.x+0.43*q.z, q.y+q.z);
  if(kind < 3.5){
    if(kind > 2.5) p=vec2(q.z,q.x+q.y);
    else if(kind > 1.5) p=vec2(q.y,q.x+q.z);
    p.y += 0.009*grain(p*vec2(2.6,18.0)) + 0.003*grain(p*vec2(7.0,52.0));
    return 1.0 + 0.38*grain(p*vec2(2.4,65.0)) + 0.52*grain(p*vec2(12.0,370.0))
      + 0.36*grain(p*vec2(55.0,720.0)) + 0.16*grain(p*460.0);
  }
  if(kind < 4.5){
    vec3 n=abs(cross(dFdx(q),dFdy(q)));
    p=n.y>max(n.x,n.z) ? q.xz : (n.x>n.z ? q.zy : q.xy);
    vec2 v=vec2(p.x+0.76*p.y, p.y-0.42*p.x) * 1.35;
    vec2 warp = vec2(grain(v*4.0),grain(v.yx*5.5))*0.19;
    warp += 0.053*grain(v*15.0) + 0.018*grain(v*51.0) + 0.006*grain(v*160.0);
    float field = grain((v+warp)*vec2(4.0,1.9)) + 0.19*grain((p-warp)*6.0);
    float vein=1.0-smoothstep(0.0,0.075,abs(field+0.16));
    float cloud=1.0-smoothstep(0.0,0.28,abs(field+0.16));
    float fade=1.0-smoothstep(0.006,0.04,max(fwidth(p.x),fwidth(p.y)));
    return 0.98 - fade*(0.36*vein*vein + 0.35*cloud*cloud)*(0.86+grain(p*4.0)) + 0.06*grain(p*130.0);
  }
  if(kind < 5.5){
    vec2 threads = p * vec2(320.0,410.0);
    vec2 visibility = 1.0-smoothstep(vec2(0.19),vec2(0.49),fwidth(threads));
    float weave = dot(visibility,cos(threads*6.2831853));
    return 1.0+0.067*weave+0.29*grain(p*360.0)+0.22*grain(p*vec2(450.0,130.0))+0.08*grain(p*42.0);
  }
  if(kind < 6.5) return 1.0+0.15*grain(p*18.0)+0.28*grain(p*265.0);
  if(kind < 7.5) return 1.0 + 0.16*grain(p*vec2(16.0,460.0));
  return 0.84 + 0.68*grain(p*11.0) + 0.55*grain(p*39.0) + 0.33*grain(p*110.0);
}
`
