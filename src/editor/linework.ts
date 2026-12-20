import * as THREE from 'three'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { usesDepthPass, type VisualStyle } from './types'

// The depth of a plane is affine in screen space. Opposing samples cancel its
// slope, leaving occlusions and changes of plane without mesh triangulation.
const fragmentShader = /* glsl */ `uniform sampler2D colorMap;
uniform sampler2D depthMap;
uniform vec2 pixel;
uniform float nearPlane;
uniform float farPlane;
uniform float span;
uniform float fogScale;
uniform float weight;
uniform bool parallelView;
uniform bool materialOnly;
uniform bool hidden;
uniform bool graphite;
uniform bool blueprint;
uniform bool dark;
uniform bool plan;
uniform bool smoothStrokes;
varying vec2 coord;

float depthAt(vec2 offset) {
  return texture2D(depthMap, coord + pixel * offset).r;
}
float edge(float center, float a, float b, float scale) {
  float x = (a-center)*scale;
  float y = (b-center)*scale;
  float change = abs(x+y) / (1.0 + 0.36*min(abs(x), abs(y)));
  // Silhouettes belong to the nearer surface. A lighter back stroke covers
  // thin recesses, e.g. the clearance between two adjoining door leaves.
  float opacity = max(x,y) > 0.0 ? 1.0 : 0.52;
  return opacity * smoothstep(0.32, 1.42, change);
}
// Estimate contact shading in the tangent plane of the visible surface. The
// smaller one-sided slope avoids using the occluder itself as the local normal.
float slope(float a, float b) { return abs(a) < abs(b) ? a : b; }
float horizon(float d, float s, vec2 dir, vec2 gradient, float radius, float range) {
  vec2 offset = floor(dir * radius + 0.5);
  float dz = (d-depthAt(offset)) * s;
  float r2 = dot(offset,offset) + dz*dz;
  float angle = (dz + dot(offset,gradient)) * inversesqrt(max(r2*(1.0+dot(gradient,gradient)),0.0001));
  return smoothstep(0.035,0.73,angle) * (1.0-smoothstep(0.04,1.0,r2/(range*range)));
}
float quickContact(float d, float s) {
  // Opposing pairs suppress flat, sloping surfaces during navigation.
  vec2 delta = (2.0*d - vec2(depthAt(vec2(4,0))+depthAt(vec2(-4,0)),
                             depthAt(vec2(0,4))+depthAt(vec2(0,-4)))) * s;
  vec2 shade = smoothstep(vec2(0.4),vec2(6.0),delta) * (1.0-smoothstep(vec2(7.0),vec2(24.0),delta));
  return 1.0-0.16*(shade.x+shade.y);
}
float contact(float d, float s, float distanceToEye) {
  float scale = span * (parallelView ? 1.0 : distanceToEye);
  float range = clamp(0.27 / max(scale,0.000001), 5.0, 84.0);
  vec2 gradient = vec2(slope(d-depthAt(vec2(-1,0)),depthAt(vec2(1,0))-d),
                       slope(d-depthAt(vec2(0,-1)),depthAt(vec2(0,1))-d))*s;
  float occlusion = 0.0;
  vec2 dir = vec2(1.0,0.0);
  for (int i=0; i<8; i++) {
    float q = horizon(d,s,dir,gradient,2.0,range);
    q = max(q,0.82*horizon(d,s,dir,gradient,max(3.0,range*0.13),range));
    q = max(q,0.62*horizon(d,s,dir,gradient,max(4.0,range*0.36),range));
    occlusion += q;
    dir = 0.70710678*vec2(dir.x-dir.y, dir.x+dir.y);
  }
  return 1.0 - min(0.61,0.118*occlusion);
}
void main() {
  vec3 base = texture2D(colorMap, coord).rgb;
  float d = depthAt(vec2(0.0));
  float unit = parallelView ? max(span/(farPlane-nearPlane),0.00000018) : max((nearPlane/(farPlane-nearPlane) + (1.0-d))*span, 0.00000045);
  float s = 1.0/unit;
  float ink = materialOnly ? 0.0 : max(edge(d, depthAt(vec2(-1,0)), depthAt(vec2(1,0)), s),
                  edge(d, depthAt(vec2(0,-1)), depthAt(vec2(0,1)), s));
  if (!materialOnly && weight > 1.0) {
    float outer = max(edge(d, depthAt(vec2(-2,0)), depthAt(vec2(2,0)), 0.5*s),
                      edge(d, depthAt(vec2(0,-2)), depthAt(vec2(0,2)), 0.5*s));
    ink = max(ink, outer * min(1.0, weight-1.0));
  }
  // Fade horizon edges into the same fog used on distant geometry.
  float distanceToEye = parallelView ? mix(nearPlane,farPlane,d) : nearPlane * farPlane / (farPlane - d * (farPlane-nearPlane));
  if (!plan && !parallelView) ink *= 1.0 - smoothstep(90.0, 230.0, distanceToEye / fogScale);
  // A subpixel joint may miss the resolved depth sample even though the
  // multisampled colour contains a dark line. Recover narrow valleys only.
  if (!materialOnly && smoothStrokes && !plan) {
    // Additional coverage at grazing angles.
    vec3 x0 = texture2D(colorMap, coord - vec2(pixel.x,0)).rgb;
    vec3 x1 = texture2D(colorMap, coord + vec2(pixel.x,0)).rgb;
    vec3 y0 = texture2D(colorMap, coord - vec2(0,pixel.y)).rgb;
    vec3 y1 = texture2D(colorMap, coord + vec2(0,pixel.y)).rgb;
    vec3 valley = max(min(x0,x1),min(y0,y1))-base;
    ink = max(ink, 0.86*smoothstep(0.060,0.215,min(valley.r,min(valley.g,valley.b))));
  }
  float luma = dot(base, vec3(0.2126,0.7152,0.0722));
  if (!plan && !hidden && d < 1.0 && smoothStrokes && (!graphite || luma > 0.017)) {
    float shade = mix(1.0,contact(d,s,distanceToEye),0.78);
    base *= shade;
    luma *= shade;
  }
  if (!smoothStrokes && materialOnly && d < 1.0) base *= quickContact(d,s);
  float line = min(1.0,weight)*ink;
  if (plan) {
    // Orthographic plan is drawn 600 m above the level. Read the same depth
    // buffer for creases, including the rims of slab penetrations.
    float tint = 0.049 + 0.075 * sqrt(luma);
    tint = mix(luma, tint, smoothstep(0.017, 0.052, luma));
    vec3 graphitePlan = vec3(mix(tint,0.54,line*0.85));
    base = graphitePlan;
  } else if (materialOnly) {
    // Soft shoulder for bright walls and specular reflections.
    base = base * (1.38 / (1.0 + 0.55 * base));
  } else if (blueprint) {
    // Cyanotype on blue stock. Preserve recesses and joints without turning
    // light materials into large white fills that swallow the drawing.
    vec3 paper = vec3(0.004,0.023,0.064);
    float wash = sqrt(clamp(luma,0.0,1.0));
    vec3 fill = paper + vec3(0.013,0.059,0.121)*wash;
    base = mix(fill,vec3(0.79,0.94,1.0),line);
  } else if (dark) {
    float tone = 0.012 + 0.14*pow(luma,0.72);
    base = vec3(mix(tone,0.78,line*0.90));
  } else if (graphite) {
    // Uncovered fragments carry the shadow receiver and neutral grid.
    // Keep 32/255 sRGB on untouched pixels, even at low render quality.
    if (d < 1.0) {
      float shade = mix(luma, 0.008 + 0.855 * pow(luma, 0.89), smoothstep(0.017, 0.09, luma));
      float silhouette = 0.0;
      if (min(weight,1.0) * ink > 0.01) {
        float farSide = max(max(depthAt(vec2(1,0)),depthAt(vec2(-1,0))),
                            max(depthAt(vec2(0,1)),depthAt(vec2(0,-1))));
        silhouette = step(1.0,farSide);
      }
      float stroke = mix(0.003,0.49, silhouette * (1.0-smoothstep(0.05,0.36,shade)));
      base = vec3(mix(shade,stroke,line));
    } else base = vec3(luma);
  } else if (hidden) {
    base = vec3(0.84 + 0.16*smoothstep(0.0,0.55,luma));
  } else {
    base = mix(base, vec3(luma), 0.32);
    base = pow(base, vec3(1.08))*0.94;
  }
  if (!plan && !graphite && !blueprint && !dark) base = mix(base, vec3(0.005), line*0.97);
  gl_FragColor = vec4(base, 1.0);
  gl_FragColor = sRGBTransferOETF(gl_FragColor);
}`

// Reuse the FXAA neighbourhood to recover low-contrast detail without
// amplifying high-contrast edges or introducing a second full-screen pass.
// Keep the upstream edge search but take a single neighbourhood sample.
// The resolve texture has no mip chain. Explicit LOD also avoids implicit
// derivatives in FXAA's non-uniform search loops on D3D11.
const fxaaBody = FXAAShader.fragmentShader.split('vec4 ApplyFXAA')[0]
  .replace('texture( tex2D, uv )', 'textureLod( tex2D, uv, 0.0 )')
const resolveShader = /* glsl */ `
${fxaaBody}
void main() {
  LuminanceData l = SampleLuminanceNeighborhood(tDiffuse,resolution,vUv);
  vec2 uv = vUv;
  if (!ShouldSkipPixel(l)) {
    EdgeData e = DetermineEdge(resolution,l);
    float blend = max(DeterminePixelBlendFactor(l),
      DetermineEdgeBlendFactor(tDiffuse,resolution,l,e,vUv));
    uv += (e.isHorizontal ? vec2(0,e.pixelStep) : vec2(e.pixelStep,0)) * blend;
  }
  vec4 color = Sample(tDiffuse,uv);
  float gain = 0.42 * (1.0 - smoothstep(0.10,0.36,l.contrast));
  float detail = l.m - 0.25*(l.n+l.s+l.e+l.w);
  float correction = clamp(gain*detail, max(-0.026,l.lowest-l.m), min(0.026,l.highest-l.m));
  gl_FragColor = vec4(clamp(color.rgb + correction,0.0,1.0), color.a);
}`

export class Linework {
  private clay = new THREE.MeshStandardMaterial({ color: '#ddd9d1', roughness: 0.91, side:THREE.DoubleSide })
  private target?: THREE.WebGLRenderTarget
  private sunlight?: THREE.WebGLRenderTarget
  private exposure = { value: 1 }
  private filmic = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { image: { value: null }, toneMappingExposure: this.exposure },
    toneMapped: false, depthTest: false, depthWrite: false,
    vertexShader: FXAAShader.vertexShader,
    fragmentShader: `
      #include <tonemapping_pars_fragment>
      uniform sampler2D image;
      varying vec2 vUv;
      void main() {
        vec4 color = texture2D(image,vUv);
        gl_FragColor = sRGBTransferOETF(vec4(ACESFilmicToneMapping(color.rgb),color.a));
      }`,
  }))
  get samples() { return this.target?.samples ?? this.sunlight?.samples ?? 0 }
  private size = new THREE.Vector2()
  private strokes?: THREE.WebGLRenderTarget
  private fxaa = new FullScreenQuad(new THREE.ShaderMaterial({
    ...FXAAShader, fragmentShader: resolveShader, uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms),
    toneMapped: false, depthTest: false, depthWrite: false,
  }))
  private uniforms = {
    materialOnly: { value: false },
    colorMap: { value: null as THREE.Texture | null },
    depthMap: { value: null as THREE.DepthTexture | null },
    pixel: { value: new THREE.Vector2() },
    nearPlane: { value: 0 }, farPlane: { value: 0 },
    blueprint: { value: false }, dark: { value: false },
    graphite: { value: false }, plan: { value: false },
    smoothStrokes: { value: false }, parallelView: { value: false },
    fogScale: {value: 1}, span: { value: 0 }, weight: { value: 1 }, hidden: { value: false },
  }
  private quad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: this.uniforms,
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec2 coord; void main(){coord=uv; gl_Position=vec4(position.xy,0.0,1.0);}',
    fragmentShader,
  }))

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    style: VisualStyle | 'plan', weight: number, fine: boolean, fogScale = 1) {
    const lit = style !== 'plan' && !usesDepthPass(style)
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.size)
    if (!w || !h) return
    const count = Math.min(renderer.capabilities.maxSamples, 4)
    this.strokes ??= new THREE.WebGLRenderTarget(w, h, {depthBuffer:false})
    this.strokes.setSize(w, h)
    if (lit && !this.sunlight) {
      this.sunlight = new THREE.WebGLRenderTarget(w, h, {
        samples: count, type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
      })
    }
    if (!lit && this.target?.samples !== count) {
      this.target?.dispose()
      this.target = new THREE.WebGLRenderTarget(w, h, {
        depthTexture: new THREE.DepthTexture(w, h), colorSpace: THREE.SRGBColorSpace,
        samples: count, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      })
    }
    const target = (lit ? this.sunlight : this.target)!
    target.setSize(w, h)
    const u = this.uniforms
    u.colorMap.value = target.texture
    u.depthMap.value = target.depthTexture
    u.pixel.value.set(1/w, 1/h)
    u.parallelView.value = camera instanceof THREE.OrthographicCamera
    u.nearPlane.value = camera.near
    u.farPlane.value = camera.far
    u.span.value = 2 / (h * camera.projectionMatrix.elements[5])
    u.fogScale.value = fogScale
    u.weight.value = weight
    u.smoothStrokes.value = fine
    u.materialOnly.value = style === 'studio' || style === 'clay'
    u.graphite.value = style === 'graphite'
    u.blueprint.value = style === 'blueprint'
    u.dark.value = style === 'mono'
    u.plan.value = style === 'plan'
    u.hidden.value = style === 'hiddenLine'
    const dest = renderer.getRenderTarget()
    const auto = renderer.info.autoReset
    const original = scene.overrideMaterial
    try {
      if (style === 'clay') scene.overrideMaterial = this.clay
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.info.autoReset = false
      renderer.setRenderTarget(this.strokes)
      if (lit) {
        this.exposure.value = renderer.toneMappingExposure
        const filmic = this.filmic.material as THREE.ShaderMaterial
        filmic.uniforms.image.value = target.texture
        this.filmic.render(renderer)
      } else this.quad.render(renderer)
      const fxaa = this.fxaa.material as THREE.ShaderMaterial
      fxaa.uniforms.tDiffuse.value = this.strokes.texture
      fxaa.uniforms.resolution.value.copy(u.pixel.value)
      renderer.setRenderTarget(dest)
      this.fxaa.render(renderer)
    } finally {
      scene.overrideMaterial = original
      renderer.info.autoReset = auto
      renderer.setRenderTarget(dest)
    }
  }

  dispose() {
    this.clay.dispose()
    this.target?.dispose()
    this.sunlight?.dispose()
    this.filmic.material.dispose()
    this.filmic.dispose()
    this.strokes?.dispose()
    this.fxaa.material.dispose()
    this.fxaa.dispose()
    this.quad.material.dispose()
    this.quad.dispose()
  }
}
