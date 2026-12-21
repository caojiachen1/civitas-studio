import clipping, { type MultiPolygon, type Polygon, type Ring } from 'polygon-clipping'
import type { SlabEntity, Vec2 } from './types'

export type Footprint = Pick<SlabEntity, 'x' | 'z' | 'rot' | 'w' | 'd' | 'outline' | 'voids'>
const rectangle: Vec2[] = [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]

export function footprintPolygon(panel: Footprint): Polygon {
  const c = Math.cos(panel.rot), s = Math.sin(panel.rot)
  return [panel.outline ?? rectangle, ...(panel.voids ?? [])].map(ring => ring.map(([u,v]) => {
    const x = u * panel.w, z = v * panel.d
    return [panel.x + c*x + s*z, panel.z - s*x + c*z]
  }))
}

export function polygonArea(polygons: MultiPolygon) {
  const area = (ring: Ring) => Math.abs(ring.reduce((a,p,i) => {
    const q = ring[(i+1)%ring.length]
    return a + p[0]*q[1] - q[0]*p[1]
  },0))/2
  return polygons.reduce((sum,p) => sum + area(p[0]) - p.slice(1).reduce((n,r) => n+area(r),0),0)
}

export function polygonPanels(polygons: MultiPolygon): Footprint[] {
  return polygons.filter(p => polygonArea([p]) > 1e-8).map(p => {
    const xs=p[0].map(v=>v[0]), zs=p[0].map(v=>v[1])
    const w=Math.max(...xs)-Math.min(...xs), d=Math.max(...zs)-Math.min(...zs)
    const x=(Math.max(...xs)+Math.min(...xs))/2, z=(Math.max(...zs)+Math.min(...zs))/2
    const normalize = (ring: Ring): Vec2[] => {
      const points=ring.map(([a,b]):Vec2=>[(a-x)/w,(b-z)/d])
      if (points.length>1 && Math.hypot(points[0][0]-points.at(-1)![0],points[0][1]-points.at(-1)![1])<1e-9) points.pop()
      return points
    }
    const outline=normalize(p[0])
    return {x,z,w,d,rot:0,outline,voids:p.length>1 ? p.slice(1).map(normalize) : undefined}
  })
}

export function uncoveredPanels(panels: Footprint[], existing: Footprint[]): Footprint[] {
  if (!panels.length) return []
  const polygons=panels.map(footprintPolygon)
  const merged=clipping.union(polygons[0],...polygons.slice(1))
  return polygonPanels(existing.length ? clipping.difference(merged,...existing.map(footprintPolygon)) : merged)
}

export function polygonIntersection(a: Footprint,b: Footprint) {
  return polygonArea(clipping.intersection(footprintPolygon(a),footprintPolygon(b)))
}

export function subtractPanel(panel: Footprint, existing: Footprint[]) {
  const overlaps=existing.filter(other=>polygonIntersection(panel,other)>1e-7)
  if (!overlaps.length) return [panel]
  return polygonPanels(clipping.difference(footprintPolygon(panel),...overlaps.map(footprintPolygon)))
}

export function polygonContains(a: Footprint,b: Footprint) {
  if (b.w===0 || b.d===0) {
    const contains = (ring: Ring) => {
      let inside=false
      for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
        const [x,z]=ring[i], [u,v]=ring[j]
        const cross=(b.x-x)*(v-z)-(b.z-z)*(u-x)
        if(Math.abs(cross)<1e-8 && b.x>=Math.min(x,u)-1e-8 && b.x<=Math.max(x,u)+1e-8 && b.z>=Math.min(z,v)-1e-8 && b.z<=Math.max(z,v)+1e-8) return true
        if ((z>b.z)!==(v>b.z) && b.x<(u-x)*(b.z-z)/(v-z)+x) inside=!inside
      }
      return inside
    }
    const [outer,...voids]=footprintPolygon(a)
    return contains(outer) && !voids.some(contains)
  }
  return polygonArea(clipping.difference(footprintPolygon(b),footprintPolygon(a)))<1e-7
}
