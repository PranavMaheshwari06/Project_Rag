import { expect, it } from 'vitest'
import { inSoftware } from './world'

it.each([
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', true], ['llvmpipe (LLVM 15.0)', true], ['ANGLE (Microsoft Basic Render Driver)', true],
  ['ANGLE (Intel, Mesa Intel(R) UHD Graphics)', false], ['Apple GPU', false],
])('drawing by %s in software: %s', (name, slow) => {
  for (const info of [{ UNMASKED_RENDERER_WEBGL: 1 }, null]) // some browsers do not tell more than RENDERER
    expect(inSoftware({ RENDERER: 1, getExtension: () => info, getParameter: () => name } as never)).toBe(slow)
})
