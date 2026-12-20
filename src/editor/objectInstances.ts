import * as THREE from 'three'

interface Batch {
  mesh:THREE.InstancedMesh
  sources:THREE.Mesh[]
}

/** Share complete opaque catalog geometry during navigation. Transparent
 * surfaces retain individual depth sorting, and selection retains its mesh. */
export class ObjectInstances {
  private batches=new Map<string,Batch>()
  private pending=new Map<string,THREE.Mesh[]>()
  private hidden:THREE.Mesh[]=[]
  private parentInverse=new THREE.Matrix4()
  private matrix=new THREE.Matrix4()
  draws=0
  instances=0

  collect(group:THREE.Group) {
    if(!group.visible) return
    group.updateMatrixWorld(true)
    for(const child of group.children) {
      if(!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh || !child.visible ||
        Array.isArray(child.material) || child.material.transparent || child.morphTargetInfluences) continue
      const key=[child.geometry.uuid,child.material.uuid,child.layers.mask,child.castShadow,child.receiveShadow,child.renderOrder].join('/')
      const list=this.pending.get(key)
      if(list) list.push(child)
      else this.pending.set(key,[child])
    }
  }

  prepare(parent:THREE.Group) {
    this.draws=0
    this.instances=0
    parent.updateWorldMatrix(true,false)
    this.parentInverse.copy(parent.matrixWorld).invert()
    for(const [key,sources] of this.pending) {
      if(sources.length<2) continue
      const source=sources[0]
      let batch=this.batches.get(key)
      if(!batch || batch.mesh.instanceMatrix.count<sources.length) {
        batch?.mesh.removeFromParent()
        batch?.mesh.dispose()
        const mesh=new THREE.InstancedMesh(source.geometry,source.material,2**Math.ceil(Math.log2(sources.length)))
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        mesh.castShadow=source.castShadow
        mesh.receiveShadow=source.receiveShadow
        mesh.layers.mask=source.layers.mask
        mesh.renderOrder=source.renderOrder
        mesh.frustumCulled=false
        mesh.name='catalog-instances'
        mesh.userData.transient=true
        parent.add(mesh)
        batch={mesh,sources:[]}
        this.batches.set(key,batch)
      }
      batch.sources=sources
      batch.mesh.count=sources.length
      sources.forEach((source,i)=>{
        batch!.mesh.setMatrixAt(i,this.matrix.multiplyMatrices(this.parentInverse,source.matrixWorld))
        source.visible=false
        this.hidden.push(source)
      })
      batch.mesh.instanceMatrix.needsUpdate=true
      batch.mesh.visible=true
      this.draws++
      this.instances+=sources.length
    }
  }

  restore() {
    for(const source of this.hidden) source.visible=true
    this.hidden.length=0
    for(const [key,batch] of this.batches) {
      batch.mesh.visible=false
      // Drop buffers for components removed from the document or no longer repeated.
      if((this.pending.get(key)?.length??0)<2) {
        batch.mesh.removeFromParent()
        batch.mesh.dispose()
        this.batches.delete(key)
      }
      batch.sources=[]
    }
    this.pending.clear()
  }

  dispose() {
    for(const source of this.hidden) source.visible=true
    this.hidden.length=0
    for(const batch of this.batches.values()) {batch.mesh.removeFromParent();batch.mesh.dispose()}
    this.batches.clear()
    this.pending.clear()
  }
}
