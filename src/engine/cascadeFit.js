// Pure camera fitting for one shadow cascade. No renderer involved, so it is unit-tested in Node.
import { OrthographicCamera, Vector3, Matrix4 } from 'three/webgpu';

const _v = new Vector3();
const _center = new Vector3();
const _corners = Array.from({ length: 8 }, () => new Vector3());
const _lightView = new Matrix4();
const _invLightView = new Matrix4();
const _bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const _projScreen = new Matrix4();
export const CASTER_MARGIN = 600;

export const splitDistances = (near, far, count, lambda) => {
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / count;
    out.push(lambda * near * Math.pow(far / near, t) + (1 - lambda) * (near + (far - near) * t));
  }
  return out;
};

// Fit `cam` (an orthographic camera) and `shadow.matrix` to the view-frustum slice [zn, zf] of `view`.
// `sunDir` points from the scene toward the sun. Returns the world size of one shadow texel.
export function fitCascade(view, cam, shadow, sunDir, zn, zf) {
  view.updateMatrixWorld();
  const inv = view.projectionMatrixInverse;
  let k = 0;
  _center.set(0, 0, 0);
  for (const z of [zn, zf]) {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      _v.set(x, y, 0.5).applyMatrix4(inv).normalize();
      const t = z / Math.max(1e-3, -_v.z);
      _v.multiplyScalar(t).applyMatrix4(view.matrixWorld);
      _corners[k++].copy(_v);
      _center.add(_v);
    }
  }
  _center.multiplyScalar(1 / 8);
  // Orientation: looking from the sun toward the slice centre.
  cam.position.copy(_center).addScaledVector(sunDir, 1000);
  cam.updateMatrixWorld();
  cam.lookAt(_center);
  cam.updateMatrixWorld();
  _lightView.copy(cam.matrixWorldInverse);
  _invLightView.copy(_lightView).invert();
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of _corners) {
    _v.copy(c).applyMatrix4(_lightView);
    minX = Math.min(minX, _v.x); maxX = Math.max(maxX, _v.x);
    minY = Math.min(minY, _v.y); maxY = Math.max(maxY, _v.y);
    minZ = Math.min(minZ, _v.z); maxZ = Math.max(maxZ, _v.z);
  }
  // Snap the box centre to whole texels so shadow edges do not crawl as the camera moves.
  const texel = Math.max(maxX - minX, maxY - minY) / shadow.mapSize.x;
  const cx = Math.round((minX + maxX) / 2 / texel) * texel;
  const cy = Math.round((minY + maxY) / 2 / texel) * texel;
  const w = Math.max(Math.abs(minX - cx), Math.abs(maxX - cx)) + texel;
  const h = Math.max(Math.abs(minY - cy), Math.abs(maxY - cy)) + texel;
  // Place the camera on the sun side of the slice, far enough to include tall casters.
  _v.set(cx, cy, maxZ + CASTER_MARGIN).applyMatrix4(_invLightView);
  cam.position.copy(_v);
  cam.updateMatrixWorld();
  cam.lookAt(_v.set(cx, cy, minZ - 10).applyMatrix4(_invLightView));
  cam.left = -w; cam.right = w; cam.top = h; cam.bottom = -h;
  cam.near = 0.1;
  cam.far = CASTER_MARGIN + (maxZ - minZ) + 10;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  shadow.matrix.copy(_bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  _projScreen.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  shadow._frustum.setFromProjectionMatrix(_projScreen);
  return texel;
}
