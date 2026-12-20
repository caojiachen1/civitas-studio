import * as THREE from 'three'

// Catalog meshes share geometry. Index its projected triangles once and reuse
// the index for rotated/scaled instances and repeated floor-to-floor audits.
interface TriangleIndex {cells:Map<string,number[]>;cell:number}
const indices=new WeakMap<THREE.BufferGeometry,TriangleIndex>()
function indexFor(geometry:THREE.BufferGeometry) {
  const existing=indices.get(geometry)
  if(existing) return existing
  if(!geometry.boundingBox) geometry.computeBoundingBox()
  const bounds=geometry.boundingBox!
  const cell=Math.max(.25,(bounds.max.x-bounds.min.x)/64,(bounds.max.z-bounds.min.z)/64)
  const grid=new Map<string,number[]>()
  const p=geometry.getAttribute('position'),ix=geometry.index
  const at=(i:number)=>ix ? ix.getX(i) : i
  for(let i=0;i<(ix?.count??p.count);i+=3) {
    const a=at(i),b=at(i+1),c=at(i+2)
    const ax=p.getX(a),az=p.getZ(a),bx=p.getX(b),bz=p.getZ(b),cx=p.getX(c),cz=p.getZ(c)
    if(Math.abs((bx-ax)*(cz-az)-(cx-ax)*(bz-az))<1e-12) continue
    for(let x=Math.floor(Math.min(ax,bx,cx)/cell);x<=Math.floor(Math.max(ax,bx,cx)/cell);x++) {
      for(let z=Math.floor(Math.min(az,bz,cz)/cell);z<=Math.floor(Math.max(az,bz,cz)/cell);z++) {
        const key=x+','+z, bucket=grid.get(key)
        if(bucket) bucket.push(i)
        else grid.set(key,[i])
      }
    }
  }
  const index={cells:grid,cell}
  indices.set(geometry,index)
  return index
}

export function verticalRayScene(scene:THREE.Object3D) {
  scene.updateMatrixWorld(true)
  const meshes:{mesh:THREE.Mesh;inverse:THREE.Matrix4;box:THREE.Box3;id:string;grid:TriangleIndex}[]=[]
  scene.traverse(o=>{
    if(!(o instanceof THREE.Mesh)) return
    let parent:THREE.Object3D|null=o
    while(parent && !parent.userData.auditId) parent=parent.parent
    let mesh=o
    let inverse=o.matrixWorld.clone().invert()
    // Extruded slabs use a 90-degree mesh rotation. Bake tilted axes before
    // projecting, since a world-vertical ray must remain vertical in the index.
    if(Math.abs(inverse.elements[4])+Math.abs(inverse.elements[6])>1e-8) {
      const geometry=o.geometry.clone().applyMatrix4(o.matrixWorld)
      mesh=new THREE.Mesh(geometry,o.material)
      inverse=new THREE.Matrix4()
      geometry.dispose()
    }
    meshes.push({mesh,inverse,box:new THREE.Box3().setFromObject(o),id:parent?.userData.auditId??'',grid:indexFor(mesh.geometry)})
  })
  const point=new THREE.Vector3()
  return (x:number,y:number,z:number,up:boolean,far:number)=>{
    let nearest:{y:number;id:string}|undefined
    for(const {mesh,inverse,box,id,grid} of meshes) {
      if(x<box.min.x-1e-6 || x>box.max.x+1e-6 || z<box.min.z-1e-6 || z>box.max.z+1e-6) continue
      if(up ? box.max.y<y || box.min.y>y+far : box.min.y>y || box.max.y<y-far) continue
      point.set(x,y,z).applyMatrix4(inverse)
      const lx=point.x,lz=point.z
      const bucket=grid.cells.get(Math.floor(lx/grid.cell)+','+Math.floor(lz/grid.cell))
      if(!bucket) continue
      const p=mesh.geometry.getAttribute('position'),ix=mesh.geometry.index
      const at=(i:number)=>ix ? ix.getX(i) : i
      for(const i of bucket) {
        const a=at(i),b=at(i+1),c=at(i+2)
        const ax=p.getX(a),az=p.getZ(a),dx=lx-ax,dz=lz-az
        const bx=p.getX(b)-ax,bz=p.getZ(b)-az,cx=p.getX(c)-ax,cz=p.getZ(c)-az
        const den=bx*cz-cx*bz
        const u=(dx*cz-cx*dz)/den,v=(bx*dz-dx*bz)/den
        if(u< -1e-6 || v< -1e-6 || u+v>1.000001) continue
        const ly=p.getY(a)+u*(p.getY(b)-p.getY(a))+v*(p.getY(c)-p.getY(a))
        const wy=point.set(lx,ly,lz).applyMatrix4(mesh.matrixWorld).y
        const distance=up ? wy-y : y-wy
        if(distance< -1e-6 || distance>far+1e-6) continue
        if(!nearest || (up ? wy<nearest.y : wy>nearest.y)) nearest={y:wy,id}
      }
    }
    return nearest
  }
}
