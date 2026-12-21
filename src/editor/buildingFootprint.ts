import type { BuildingEntity } from './types'
import { footprintPolygon } from './slabOutline'
import { getModel } from '../models/registry'
import { objectScale } from './objectSize'

type BuildingFootprint = Pick<BuildingEntity, 'x' | 'z' | 'rot' | 'width' | 'depth'> &
  Partial<Pick<BuildingEntity, 'interior'>> & { balconyDepth?: number }

// Include projecting platforms when reserving space around a building.
export function buildingFootprint(building: BuildingFootprint) {
  let minX=-building.width/2, maxX=building.width/2
  let minZ=-building.depth/2, maxZ=building.depth/2+(building.balconyDepth??0)
  for (const entity of Object.values(building.interior?.entities ?? {})) {
    let panel
    if (entity.kind === 'slab') panel = entity
    else if (entity.kind === 'object') {
      const model = getModel(entity.modelId)
      if (!model?.exterior) continue
      const [sx,,sz] = objectScale(entity)
      panel = {x:entity.x,z:entity.z,rot:entity.rot,w:model.footprint[0]*sx,d:model.footprint[1]*sz}
    }
    if (!panel) continue
    for (const [x,z] of footprintPolygon(panel)[0]) {
      minX=Math.min(minX,x)
      maxX=Math.max(maxX,x)
      minZ=Math.min(minZ,z)
      maxZ=Math.max(maxZ,z)
    }
  }
  const dx=(minX+maxX)/2, dz=(minZ+maxZ)/2
  const c=Math.cos(building.rot), s=Math.sin(building.rot)
  return {x:building.x+dx*c+dz*s,z:building.z-dx*s+dz*c,rot:building.rot,w:maxX-minX,d:maxZ-minZ}
}
