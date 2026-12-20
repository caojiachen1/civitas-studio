import * as THREE from 'three'

export interface RenderOptions {
  longEdge: number
  samples: number
  exposure: number
  lighting: 'day' | 'sunset' | 'interior' | 'overcast'
  device: 'auto' | 'cpu'
  sunAzimuth?: number
  sunElevation?: number
  transparent?: boolean
}

export const lightNames = { interior: '室内柔光', day: '晴天日光', overcast: '阴天漫射', sunset: '日落暖光' } as const
export const renderSizes = [960, 1440, 1920, 2560, 3840]
export const sampleCounts = [16, 64, 128, 256, 512]

// World azimuth is clockwise from north (-Z). Elevation is above the horizon.
export function presetSun(mode: RenderOptions['lighting']) {
  return mode === 'sunset' ? {sunAzimuth:240, sunElevation:13} : {sunAzimuth:156, sunElevation:40}
}

export function parseRenderOptions(args: Record<string,unknown>, inside = false): RenderOptions {
  function scalar(key:string, fallback:number, min:number, max:number) {
    const value = args[key]
    if (value === undefined) return fallback
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error(`${key} 应在 ${min} 到 ${max} 之间。`)
    }
    return value
  }
  const lighting = args.lighting === undefined ? (inside ? 'interior' : 'day') : args.lighting
  if (typeof lighting !== 'string' || !Object.hasOwn(lightNames,lighting)) throw new Error('未知 lighting。')
  const mode = lighting as RenderOptions['lighting']
  const preset = presetSun(mode)
  const device = args.device === undefined ? 'auto' : args.device
  if (device !== 'auto' && device !== 'cpu') throw new Error('device 应为 auto 或 cpu。')
  if (args.transparent !== undefined && typeof args.transparent !== 'boolean') throw new Error('transparent 应为布尔值。')
  const longEdge = scalar('maxSize',1920,160,3840)
  const samples = scalar('samples',64,1,512)
  if (!Number.isInteger(longEdge) || !Number.isInteger(samples)) throw new Error('maxSize 和 samples 必须是整数。')
  return {
    longEdge, samples, lighting:mode, device, transparent:args.transparent === true,
    exposure:scalar('exposure',0,-3,3),
    sunAzimuth:scalar('sunAzimuth',preset.sunAzimuth,0,360),
    sunElevation:scalar('sunElevation',preset.sunElevation,1,90),
  }
}

export function pngSize(png:ArrayBuffer) {
  const header = new DataView(png)
  if (png.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(12) !== 0x49484452) {
    throw new Error('未能读取渲染 PNG。')
  }
  return {width:header.getUint32(16),height:header.getUint32(20)}
}

export function renderSize(aspect: number, longEdge: number) {
  return {
    width: Math.max(4,Math.round(longEdge * Math.min(aspect,1))),
    height: Math.max(4,Math.round(longEdge / Math.max(aspect,1))),
  }
}

// Binary blocks use little-endian typed arrays. A short JSON directory describes
// each unique geometry once, including the local coordinates used for grain.
const maxBytes = 384 * 1024 * 1024
function checkSize(size: number) {
  if (size > maxBytes) throw new Error('渲染数据超过 384 MB，请隔离楼层或简化导入模型。')
}

type Block = [number,number]
type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute
function floats(attr: Attribute, size: number) {
  if (attr instanceof THREE.BufferAttribute && attr.array instanceof Float32Array && !attr.normalized && attr.itemSize === size) return attr.array
  const result = new Float32Array(attr.count * size)
  for (let i=0; i<attr.count; i++) for (let j=0; j<size; j++) result[i*size+j] = attr.getComponent(i,j)
  return result
}

export function cyclesPacket(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
  groups: THREE.Object3D[], ground: boolean, options: RenderOptions, target?: THREE.Vector3): Uint8Array {
  camera.updateMatrixWorld()
  const projection = camera.projectionMatrix.elements
  const size = renderSize(projection[5]/projection[0], options.longEdge)
  const blocks: Uint8Array[] = []
  let length = 0
  const add = (values: ArrayBufferView): Block => {
    const offset = length
    length += values.byteLength
    checkSize(length)
    blocks.push(new Uint8Array(values.buffer, values.byteOffset, values.byteLength))
    return [offset,values.byteLength]
  }
  const textures = new Map<THREE.Texture,Block>()
  function texture(map?: THREE.Texture | null) {
    const image = map?.image as HTMLCanvasElement | HTMLImageElement | ImageBitmap | undefined
    if (!map || !image?.width || !image.height) return
    let png = textures.get(map)
    if (!png) {
      const canvas = document.createElement('canvas')
      const ratio = Math.min(1,4096 / Math.max(image.width,image.height))
      canvas.width = Math.max(1,Math.round(image.width*ratio))
      canvas.height = Math.max(1,Math.round(image.height*ratio))
      const ctx = canvas.getContext('2d')!
      if (!map.flipY) { ctx.translate(0,canvas.height); ctx.scale(1,-1) }
      try {
        ctx.drawImage(image,0,0,canvas.width,canvas.height)
        const data = atob(canvas.toDataURL('image/png').split(',')[1])
        const bytes = new Uint8Array(data.length)
        for (let i=0; i<data.length; i++) bytes[i] = data.charCodeAt(i)
        png = add(bytes)
      } catch (e) {
        if (e instanceof Error && length > maxBytes) throw e
        throw new Error('有贴图无法读取，请检查导入模型的颜色贴图。')
      }
      textures.set(map,png)
    }
    if (map.matrixAutoUpdate) map.updateMatrix()
    return {png, matrix:map.matrix.toArray()}
  }

  function serialize(geo: THREE.BufferGeometry, materials: THREE.Material[]) {
    const pos = geo.getAttribute('position'), normal = geo.getAttribute('normal')
    const index = geo.index, uv = geo.getAttribute('uv'), colors = geo.getAttribute('color')
    const finishes = geo.getAttribute('aFinish'), rough = geo.getAttribute('aRoughness'), metal = geo.getAttribute('aMetalness')
    const vertexPaint = colors && !finishes && materials.some(m=>m.vertexColors)
    const faces = Math.floor((index?.count ?? pos.count)/3)
    if (!faces) return null
    const slots = new Uint16Array(faces)
    const omitted = 65535
    slots.fill(omitted)
    const start = Math.max(0,geo.drawRange.start)
    const stop = Math.min(faces*3,start+geo.drawRange.count)
    const palette = new Map<string,number>()
    const surfaces: object[] = []
    const ranges = materials.length > 1 ? geo.groups : [{ start:0, count:faces*3, materialIndex:0 }]
    for (const range of ranges) {
      const mat = materials[range.materialIndex ?? 0] as THREE.MeshStandardMaterial
      if (!mat?.visible || (mat.transparent && mat.opacity === 0)) continue
      const tint = mat.color ?? new THREE.Color('#57909b')
      const kind = mat.name.split('|')[0]
      const baseFinish = kind==='wood' ? 2 : kind==='metal' ? 7 : kind==='foliage' ? 8 : kind==='stone' ? 6 :
        kind==='water' ? 10 : kind==='marble' ? 4 : kind==='fabric' || kind==='leather' ? 5 : 0
      const map = uv ? texture(mat.map) : undefined
      const end = Math.floor(Math.min(stop,range.start+range.count)/3)
      let last = -1, slot = 0
      for (let face = Math.ceil(Math.max(start,range.start)/3); face<end; face++) {
        const i = index?.getX(face*3) ?? face*3
        // Merged library parts have flat, per-part finish and colour attributes.
        if (last < 0 || (finishes && (finishes.getX(i)!==finishes.getX(last) ||
          metal.getX(i)!==metal.getX(last) || rough.getX(i)!==rough.getX(last) ||
          colors.getX(i)!==colors.getX(last) || colors.getY(i)!==colors.getY(last) || colors.getZ(i)!==colors.getZ(last)))) {
          last = i
          const rgb = finishes && mat.vertexColors ? [colors.getX(i),colors.getY(i),colors.getZ(i)] : tint.toArray()
          const surface = {
            rgb, finish: finishes?.getX(i) ?? baseFinish,
            rough: rough?.getX(i) ?? mat.roughness ?? 0.14, metal: metal?.getX(i) ?? mat.metalness ?? 0,
            light: mat.emissive && mat.emissive.getHex() ? mat.emissive.clone().multiplyScalar(mat.emissiveIntensity).toArray() : null,
            alpha: mat.transparent ? mat.opacity : 1, map, paint: !!vertexPaint && mat.vertexColors,
          }
          const key = JSON.stringify(surface)
          slot = palette.get(key) ?? surfaces.length
          if (slot >= omitted) throw new Error('单个网格材质数量过多，请拆分该模型后重试。')
          if (!palette.has(key)) { palette.set(key,slot); surfaces.push(surface) }
        }
        slots[face] = slot
      }
    }
    if (!surfaces.length) return null
    let indices = index ? (index.array instanceof Uint32Array ? index.array : Uint32Array.from(index.array)) : undefined
    let visible = faces
    if (slots.includes(omitted) || (index?.count ?? pos.count) !== faces*3) {
      // Material groups can be hidden independently. Remap only triangle indices,
      // retaining the source vertex indices for normals, UVs and vertex paint.
      const filtered = new Uint32Array(faces*3)
      visible = 0
      for (let face=0; face<faces; face++) {
        if (slots[face] === omitted) continue
        for (let j=0; j<3; j++) filtered[visible*3+j] = indices?.[face*3+j] ?? face*3+j
        slots[visible++] = slots[face]
      }
      indices = filtered.subarray(0,visible*3)
    }
    return {
      position:add(floats(pos,3)), normal:normal && add(floats(normal,3)),
      index:indices && add(indices), paint:vertexPaint && add(floats(colors,3)),
      uv:uv && materials.some(m=>(m as THREE.MeshStandardMaterial).map) ? add(floats(uv,2)) : undefined,
      slots:add(slots.subarray(0,visible)), surfaces,
    }
  }
  const meshes: NonNullable<ReturnType<typeof serialize>>[] = []
  const lookup = new Map<string,number>()
  const instances: { mesh:number; matrix:number[]; name:string }[] = []
  for (const root of groups) {
    root.updateWorldMatrix(true,true)
    function visit(child: THREE.Object3D) {
      if (child !== root && !child.visible) return
      if (child instanceof THREE.Mesh && child.layers.test(camera.layers) && child.geometry.getAttribute('position')?.count) {
        const materials = Array.isArray(child.material) ? child.material : [child.material]
        const key = [child.geometry.uuid,...materials.map(m=>m.uuid)].join('/')
        let mesh = lookup.get(key)
        if (mesh === undefined) {
          const geometry = serialize(child.geometry,materials)
          mesh = geometry ? meshes.push(geometry)-1 : -1
          lookup.set(key,mesh)
        }
        if (mesh < 0) {
          child.children.forEach(visit)
          return
        }
        const name = child.name || root.name || 'Model'
        if (child instanceof THREE.InstancedMesh) {
          const local = new THREE.Matrix4()
          for (let i=0; i<child.count; i++) {
            child.getMatrixAt(i,local)
            instances.push({mesh,name,matrix:local.premultiply(child.matrixWorld).toArray()})
          }
        } else instances.push({mesh,name,matrix:child.matrixWorld.toArray()})
      }
      child.children.forEach(visit)
    }
    visit(root)
  }
  if (!instances.length) throw new Error('当前视图没有可渲染的模型。')
  const header = new TextEncoder().encode(JSON.stringify({
    version:1, ...size, options, ground:ground && !options.transparent, meshes, instances,
    camera:{matrix:camera.matrixWorld.toArray(), distance:target ? camera.position.distanceTo(target) : 4, span:2/projection[0], parallel:camera instanceof THREE.OrthographicCamera, near:camera.near, far:camera.far},
  }))
  checkSize(4+header.length+length)
  const packet = new Uint8Array(4+header.length+length)
  new DataView(packet.buffer).setUint32(0,header.length,true)
  packet.set(header,4)
  let offset = 4+header.length
  for (const block of blocks) { packet.set(block,offset); offset+=block.length }
  return packet
}
