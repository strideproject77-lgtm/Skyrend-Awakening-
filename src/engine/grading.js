// Display transform for the final image: tone mapping, then a grading step
// (contrast about mid grey, saturation, tint) in display-referred space, then
// the output colour space with dithering to keep skies gradient-free.
//
// Games grade after tone mapping because filmic curve shapes such as AgX
// compress chroma in bright areas; a saturation/contrast pass restores the
// punch car paint and landscapes need without clipping highlights.
import { vec3, vec4, float, uniform, cdl, dither } from 'three/tsl';
import { SRGBColorSpace, Vector3 } from 'three/webgpu';

export function createGrading({ contrast = 1.08, saturation = 1.35, tint = [1, 1, 1] } = {}) {
  return { contrast: uniform(contrast), saturation: uniform(saturation), tint: uniform(new Vector3(...tint)) };
}

// `color` is the linear HDR scene colour (vec4). `toneMapping` is a three.js tone mapping constant.
export function displayTransform(color, toneMapping, grading, pivot = 0.18) {
  const mapped = color.toneMapping(toneMapping).rgb; // display-linear 0..1
  const c = grading.contrast;
  const graded = cdl(vec4(mapped, color.a), vec3(c), vec3(pivot).mul(float(1).sub(c)), vec3(1), grading.saturation).rgb.mul(grading.tint);
  const out = vec4(graded, color.a).workingToColorSpace(SRGBColorSpace);
  return dither(out);
}
