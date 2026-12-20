import * as THREE from 'three'
import { clamp } from './geom'
import { ELEVATIONS, type Projection, type ViewState } from './types'

export class CameraRig {
  camera: THREE.PerspectiveCamera
  dom: HTMLCanvasElement
  enabled = true
  planLock = false
  parallel = false
  readonly modelCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1200)
  readonly planCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1600)

  get activeCamera() {
    return this.planLock ? this.planCamera : this.parallel ? this.modelCamera : this.camera
  }

  get projection(): Projection {
    if (!this.parallel) return 'perspective'
    if (Math.abs(this.polar - Math.PI / 2) < 1e-8) {
      for (const key of Object.keys(ELEVATIONS) as (keyof typeof ELEVATIONS)[]) {
        if (Math.cos(this.azimuth - ELEVATIONS[key]) > 1 - 1e-12) return key
      }
    }
    return 'parallel'
  }

  get metresPerPixel() {
    return (this.distance * 2 * Math.tan(this.camera.fov * Math.PI / 360)) / Math.max(1, this.dom.clientHeight)
  }

  private fittedPlan?: { width: number; depth: number; distance: number }

  resize() {
    const fit = this.fittedPlan
    if (this.planLock && fit && fit.distance === this.distance) {
      this.distance = this.planDistance(fit.width, fit.depth)
    }
    this.apply()
  }

  planDistance(width: number, depth: number) {
    const margin = Math.min(72, this.dom.clientHeight / 5, this.dom.clientWidth / 5)
    const span = Math.max(width / this.camera.aspect / (1 - 2 * margin / this.dom.clientWidth),
      depth / (1 - 2 * margin / this.dom.clientHeight), 1)
    const distance = clamp(span / (2 * Math.tan(this.camera.fov * Math.PI / 360)), 0.15, 1400)
    this.fittedPlan = { width, depth, distance }
    return distance
  }
  sectionLock?: () => boolean
  zoomAnchor?: (clientX: number, clientY: number) => THREE.Vector3 | null
  onRightClick: (() => void) | null = null
  target = new THREE.Vector3(0, 0.5, 0)
  distance = 30
  azimuth = Math.PI * 0.24
  polar = 1.02

  private pointerId: number | null = null
  private mode: 'orbit' | 'pan' | null = null
  private lastX = 0
  private lastY = 0
  private moved = 0
  private keys = new Set<string>()
  private rightTap: { pointerId: number; lastX: number; lastY: number; moved: number } | null = null

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLCanvasElement) {
    this.camera = camera
    this.modelCamera.layers.enable(1)
    this.planCamera.up.set(0, 0, -1)
    this.dom = dom
    dom.addEventListener('pointerdown', this.onPointerDown)
    dom.addEventListener('wheel', this.onWheel, { passive: false })
    dom.addEventListener('contextmenu', this.onContextMenu)
    window.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointercancel', this.resetInput)
    window.addEventListener('blur', this.resetInput)
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    this.apply()
  }

  private isTypingTarget(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false
    const tag = target.tagName.toLowerCase()
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable
  }

  private onContextMenu = (event: MouseEvent) => event.preventDefault()

  private onPointerDown = (event: PointerEvent) => {
    if (!this.enabled) return
    if (event.button === 2 && !event.altKey) {
      event.preventDefault()
      this.rightTap = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY, moved: 0 }
      return
    }
    const isOrbit = event.button === 2 && event.altKey
    const isPan = event.button === 1 || (event.button === 0 && event.altKey)
    if (!isOrbit && !isPan) return
    event.preventDefault()
    this.pointerId = event.pointerId
    this.mode = isOrbit ? 'orbit' : 'pan'
    this.lastX = event.clientX
    this.lastY = event.clientY
    this.moved = 0
  }

  private onPointerMove = (event: PointerEvent) => {
    if (!this.enabled) return
    if (this.rightTap && this.rightTap.pointerId === event.pointerId) {
      this.rightTap.moved += Math.abs(event.clientX - this.rightTap.lastX) + Math.abs(event.clientY - this.rightTap.lastY)
      this.rightTap.lastX = event.clientX
      this.rightTap.lastY = event.clientY
      return
    }
    if (this.pointerId !== event.pointerId || !this.mode) return
    const dx = event.clientX - this.lastX
    const dy = event.clientY - this.lastY
    this.lastX = event.clientX
    this.lastY = event.clientY
    this.moved += Math.abs(dx) + Math.abs(dy)
    if (this.mode === 'orbit') {
      if (this.planLock) return
      this.azimuth -= dx * 0.0062
      this.polar = clamp(this.polar - dy * 0.0052, 0.02, Math.PI - 0.02)
    } else {
      const scale = this.planLock || this.parallel ? this.metresPerPixel : this.distance * 0.0017
      const right = new THREE.Vector3().setFromMatrixColumn(this.activeCamera.matrix, 0)
      right.y = 0
      right.normalize()
      const forward = this.panUp()
      this.target.addScaledVector(right, -dx * scale)
      this.target.addScaledVector(forward, dy * scale)
      this.clampTarget()
    }
    this.apply()
  }

  private panUp() {
    if (this.parallel || this.planLock) return new THREE.Vector3().setFromMatrixColumn(this.activeCamera.matrix, 1)
    return new THREE.Vector3(-Math.sin(this.azimuth), 0, -Math.cos(this.azimuth))
  }

  private onPointerUp = (event: PointerEvent) => {
    if (this.rightTap && this.rightTap.pointerId === event.pointerId) {
      if (this.rightTap.moved < 5) this.onRightClick?.()
      this.rightTap = null
      return
    }
    if (this.pointerId !== event.pointerId) return
    this.pointerId = null
    this.mode = null
  }

  private onWheel = (event: WheelEvent) => {
    if (!this.enabled) return
    event.preventDefault()
    const delta = Math.sign(event.deltaY) * Math.min(120, Math.abs(event.deltaY))
    const oldDistance = this.distance
    const before = this.metresPerPixel
    this.distance = this.limitDistance(this.distance * Math.exp(delta * 0.0015))
    if (this.planLock || this.parallel) {
      const rect = this.dom.getBoundingClientRect()
      const change = before - this.metresPerPixel
      const right = new THREE.Vector3().setFromMatrixColumn(this.activeCamera.matrix, 0)
      this.target.addScaledVector(right, (event.clientX - rect.left - rect.width / 2) * change)
      this.target.addScaledVector(this.panUp(), -(event.clientY - rect.top - rect.height / 2) * change)
    } else {
      // Scale the vector between the camera and the picked surface. If the
      // pointer is over empty space use the plane through the orbit centre.
      const anchor = this.zoomAnchor?.(event.clientX, event.clientY)
      if (anchor) this.target.lerp(anchor, 1 - this.distance / oldDistance)
      else {
        const rect = this.dom.getBoundingClientRect()
        const dx = event.clientX - rect.left - rect.width / 2, dy = event.clientY - rect.top - rect.height / 2
        const offset = new THREE.Vector3(dx,-dy,0).applyQuaternion(this.camera.quaternion)
        this.target.addScaledVector(offset, before - this.metresPerPixel)
      }
    }
    this.apply()
  }

  private resetInput = () => {
    this.keys.clear()
    this.pointerId = null
    this.mode = null
    this.rightTap = null
  }

  private limitDistance(distance: number) {
    return this.planLock ? clamp(distance, 0.15, 1400) : clamp(distance, 0.12, 480)
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
    if (this.isTypingTarget(event.target)) return
    const key = event.key.toLowerCase()
    if (key === 'shift') this.keys.add('shift')
    if (['w', 'a', 's', 'd'].includes(key)) {
      this.keys.add(key)
      event.preventDefault()
    }
  }

  private onKeyUp = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase()
    if (key === 'shift') this.keys.delete('shift')
    else this.keys.delete(key)
  }

  private clampTarget() {
    const r = Math.hypot(this.target.x, this.target.z)
    if (r > 300) {
      this.target.x = (this.target.x / r) * 300
      this.target.z = (this.target.z / r) * 300
    }
  }

  // Also changes on zoom and pan, when orbit angles can stay identical.
  revision = 0

  update(dt: number) {
    if (this.enabled && this.keys.size > (this.keys.has('shift') ? 1 : 0)) {
      const speed = this.distance * 0.8 * dt * (this.keys.has('shift') ? 2.2 : 1)
      const forward = this.panUp()
      const right = new THREE.Vector3().setFromMatrixColumn(this.activeCamera.matrix, 0)
      right.y = 0
      right.normalize()
      if (this.keys.has('w')) this.target.addScaledVector(forward, speed)
      if (this.keys.has('s')) this.target.addScaledVector(forward, -speed)
      if (this.keys.has('a')) this.target.addScaledVector(right, -speed)
      if (this.keys.has('d')) this.target.addScaledVector(right, speed)
      this.clampTarget()
      this.apply()
    }
  }

  apply() {
    this.revision++
    if (this.planLock || this.parallel) {
      const camera = this.planLock ? this.planCamera : this.modelCamera
      const halfHeight = this.distance * Math.tan(this.camera.fov * Math.PI / 360)
      camera.top = halfHeight
      camera.bottom = -halfHeight
      camera.right = halfHeight * this.camera.aspect
      camera.left = -camera.right
      camera.updateProjectionMatrix()
      if (this.planLock) {
        camera.position.copy(this.target)
        camera.position.y += 600
        camera.lookAt(this.target)
        camera.updateMatrixWorld()
        return
      }
    }
    // Keep depth precision on site views while allowing inspection of small fittings.
    const near = clamp(this.distance * 0.012, 0.003, 0.45)
    if (near !== this.camera.near) {
      this.camera.near = near
      this.camera.updateProjectionMatrix()
    }
    const sinP = Math.sin(this.polar)
    this.camera.position.set(
      this.target.x + this.distance * sinP * Math.sin(this.azimuth),
      this.target.y + this.distance * Math.cos(this.polar),
      this.target.z + this.distance * sinP * Math.cos(this.azimuth),
    )
    // At the zenith lookAt's default up vector is parallel to the sightline.
    if (this.parallel && this.polar === 0) this.camera.rotation.set(-Math.PI/2, this.azimuth, 0, 'YXZ')
    else this.camera.lookAt(this.target)
    this.camera.updateMatrixWorld()
    if (this.parallel) {
      const camera = this.modelCamera
      camera.quaternion.copy(this.camera.quaternion)
      // Keep the façade in front of the near plane while zooming into its details.
      const depth = this.projection === 'parallel' && this.polar > 0 && !this.sectionLock?.() ? this.distance : Math.max(40, this.distance)
      camera.position.set(0, 0, depth).applyQuaternion(camera.quaternion).add(this.target)
      camera.updateMatrixWorld()
    }
  }

  getView(): ViewState {
    return {
      target: [this.target.x, this.target.y, this.target.z],
      distance: this.distance,
      azimuth: this.azimuth,
      polar: this.polar,
      ...(this.parallel ? { parallel: true } : {}),
    }
  }

  setView(view: ViewState) {
    this.parallel = view.parallel === true
    this.target.set(view.target[0], view.target[1], view.target[2])
    this.distance = this.limitDistance(view.distance)
    this.azimuth = view.azimuth
    this.polar = this.planLock ? 0 : clamp(view.polar, this.parallel ? 0 : 0.02, Math.PI - 0.02)
    if (this.planLock) this.azimuth = 0
    this.apply()
  }

  focusBox(box: THREE.Box3) {
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    if (this.planLock) {
      this.target.set(center.x, this.target.y, center.z)
      this.distance = this.planDistance(size.x, size.z)
    } else {
      this.target.copy(center)
      const fov = this.camera.fov * Math.PI / 360
      this.distance = clamp(Math.max(0.06, size.length() * 0.58) / (Math.sin(fov) * Math.min(this.camera.aspect, 1)), 0.12, 480)
    }
    this.apply()
  }

  dispose() {
    this.dom.removeEventListener('pointerdown', this.onPointerDown)
    this.dom.removeEventListener('wheel', this.onWheel)
    this.dom.removeEventListener('contextmenu', this.onContextMenu)
    window.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('pointercancel', this.resetInput)
    window.removeEventListener('blur', this.resetInput)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
  }
}
