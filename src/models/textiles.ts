import * as THREE from 'three'
import type { Part, Vec3 } from '../editor/types'

export function cushion(size: Vec3, pos: Vec3, color: string, rot: Vec3 = [0,0,0], firmness = 0): Part {
  return { shape:'cushion', size, pos, color, opts:{mat:'fabric',rot}, firmness }
}

export function quilt(size: Vec3, pos: Vec3, color: string, drop: number, foot = false): Part {
  return { shape:'quilt', size, pos, color, opts:{mat:'fabric'}, drop, foot }
}

// Two tailored panels share their perimeter vertices. Cluster samples near
// the sewn edge and keep the normals continuous around all four sides.
function sewnPanels(nx: number, ny: number, point: (x: number, y: number, side: number) => Vec3) {
  const positions: number[] = [], indices: number[] = []
  const first: number[] = []
  for (const side of [1,-1]) {
    const panel: number[] = []
    for (let j=0; j<=ny; j++) {
      for (let i=0; i<=nx; i++) {
        const index = panel.length
        if (side < 0 && (!i || !j || i === nx || j === ny)) panel.push(first[index])
        else {
          const id = positions.length / 3
          panel.push(id)
          if (side > 0) first.push(id)
          positions.push(...point(Math.sin(Math.PI*(i/nx-0.5)), Math.sin(Math.PI*(j/ny-0.5)), side))
        }
        if (i && j) {
          const a=panel[index-nx-2], b=panel[index-nx-1], c=panel[index], d=panel[index-1]
          if (side > 0) indices.push(a,b,c,a,c,d)
          else indices.push(a,c,b,a,d,c)
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions,3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Local Z is the thickness. The softer insert has pinched corners, a small
// flange and compression creases that fade away from the perimeter.
export function cushionGeometry([w,h,d]: Vec3, firm: number) {
  const n = 2.7 + 7 * firm
  return sewnPanels(28,22,(u,v,side) => {
    const a=Math.abs(u), b=Math.abs(v)
    const edge = Math.min(1-a,1-b)
    const full = ((1 - a**n) * (1 - b**n))**(1/n)
    const welt = Math.exp(-((edge - 0.012)**2) * 16000)
    const wrinkle = Math.sin(18*u+4*v)*Math.cos(23*v-5*u) + 0.4*Math.sin(31*v+15*u)
    const fold = wrinkle * (1-firm)*0.12*Math.exp(-edge*6)
    const thickness = full * (1 - 0.17*welt - Math.abs(fold))
    const seam = (1-firm) * (0.08*Math.sin(5*v+u) + 0.06*Math.sin(8*u))*(1-full)
    return [w/2*u*(1-0.047*b**6), h/2*v*(1-0.058*a**6), d/2*(side*thickness+seam)]
  })
}

// Width/depth include the folds. Bend the outer sweep over the mattress,
// continuing the same surface around the foot instead of joining box skirts.
export function quiltGeometry([w,h,d]: Vec3, drop: number, foot: boolean) {
  return sewnPanels(62, foot ? 44 : 18, (u,v,side) => {
    const x = w/2*u, z = -d/2*v
    const edge = Math.max(0, 1-(w/2-Math.abs(x))/0.112)
    const end = foot ? Math.max(0, 1-(d/2-z)/0.12) : 0
    const fall = Math.hypot(edge**2, end**2)
    const billow = Math.sin(x*16+z*4.8)*Math.cos(z*12-x*2.1) + 0.55*Math.sin(x*29-z*18)
    const pleat = 0.55*Math.cos(42*z+x*3)+0.45*Math.sin(22*z+x)
    const rolled = Math.sqrt((1-u**16)*(1-v**12))
    const y = -drop * Math.min(1.16, fall) + (side*h*0.5 + 0.009*billow)*rolled
    return [x*(1-0.012*edge**2*(1+pleat)), y, z + 0.008*Math.sin(9*x+2*z)-end*0.009]
  })
}
