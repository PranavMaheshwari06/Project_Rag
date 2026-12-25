// The final picture. While something moves, each frame is drawn once. When nothing moves, many frames with a slightly moved
// sun, sky and lens are averaged, which gives soft light, soft shadows and a little depth of field.
import * as T from 'three'

const VERTEX = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }'
const MIX = `
uniform sampler2D a, b; uniform float k; varying vec2 u;
void main() { gl_FragColor = mix(texture2D(a, u), min(texture2D(b, u), vec4(12.)), k); }`
// Khronos PBR Neutral tone mapping, then linear to sRGB; the edges stay transparent, so the page shows through
const SHOW = `
uniform sampler2D a, b; uniform float k, exposure; varying vec2 u;
vec3 tone(vec3 c) {
  float start = .76, fade = .15, low = min(c.r, min(c.g, c.b));
  c -= low < .08 ? low - 6.25 * low * low : .04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < start) return c;
  float d = 1. - start, limit = 1. - d * d / (peak + d - start);
  c *= limit / peak;
  return mix(c, vec3(limit), 1. - 1. / (fade * (peak - limit) + 1.));
}
void main() {
  vec4 c = mix(texture2D(b, u), texture2D(a, u), k);
  float alpha = clamp(c.a, 0., 1.);
  vec3 r = tone((alpha > .001 ? c.rgb / alpha : vec3(0.)) * exposure);
  r = mix(r * 12.92, 1.055 * pow(max(r, vec3(0.)), vec3(1. / 2.4)) - .055, step(.0031308, r));
  gl_FragColor = vec4(r * alpha, alpha);
}`

export type Draw = (target: T.WebGLRenderTarget) => void

export class Averager {
  private flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private quad = new T.Mesh<T.PlaneGeometry, T.ShaderMaterial>(new T.PlaneGeometry(2, 2))
  private scene = new T.Scene().add(this.quad)
  private mix = this.pass(MIX, { a: { value: null }, b: { value: null }, k: { value: 1 } })
  private out = this.pass(SHOW, { a: { value: null }, b: { value: null }, k: { value: 0 }, exposure: { value: 1 } })
  private sum?: T.WebGLRenderTarget
  private next?: T.WebGLRenderTarget
  private one?: T.WebGLRenderTarget
  /** what the scene is drawn into while something moves; shaders are built for it */
  live: T.WebGLRenderTarget | null = null

  constructor(private gl: T.WebGLRenderer) {}

  private pass(fragmentShader: string, uniforms: Record<string, T.IUniform>) {
    return new T.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: T.NoBlending })
  }
  private post(material: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    this.quad.material = material
    this.gl.setRenderTarget(target)
    this.gl.clear()
    this.gl.render(this.scene, this.flat)
  }
  resize(w: number, h: number) {
    this.freeTargets()
    const type = this.gl.extensions.has('EXT_color_buffer_float') ? T.FloatType : T.HalfFloatType
    this.sum = new T.WebGLRenderTarget(w, h, { type, minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: false })
    this.next = this.sum.clone()
    this.one = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType })
    this.live = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4 })
  }
  /** one picture, for a moving scene */
  move(draw: Draw) {
    if (!this.live) return
    draw(this.live)
    this.out.uniforms.b.value = this.live.texture
    this.out.uniforms.k.value = 0
  }
  /** picture number n (from 1) of the average */
  add(draw: Draw, n: number) {
    if (!this.sum || !this.next || !this.one) return
    draw(this.one)
    this.mix.uniforms.a.value = this.sum.texture
    this.mix.uniforms.b.value = this.one.texture
    this.mix.uniforms.k.value = 1 / n
    this.post(this.mix, this.next);
    [this.sum, this.next] = [this.next, this.sum]
  }
  /** `part`: 0 the moving picture, 1 the average */
  show(exposure: number, part = 0) {
    this.out.uniforms.a.value = this.sum?.texture ?? null
    this.out.uniforms.k.value = part
    this.out.uniforms.exposure.value = exposure
    this.post(this.out, null)
  }
  private freeTargets() {
    for (const target of [this.sum, this.next, this.one, this.live]) target?.dispose()
  }
  dispose() {
    this.freeTargets()
    this.quad.geometry.dispose()
    this.mix.dispose()
    this.out.dispose()
  }
}
