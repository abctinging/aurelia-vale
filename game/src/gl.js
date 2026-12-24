// Hand-written WebGL renderer for the vale: one shader, smooth-shaded
// triangles, hemisphere + sun lighting and distance fog. No libraries,
// no assets - the whole 3D engine is this file. tools/shot.mjs mirrors
// the same math in software so screenshots match what players see.

export function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  return [
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) / (near - far), -1,
    0, 0, (2 * far * near) / (near - far), 0,
  ];
}
// World axes: x east, y south, z up. Camera looks from eye to target.
export function lookAt(eye, target) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  // right = up(0,0,1) x zAxis... built so screen-right matches world east
  // when looking north (-y).
  let xx = -zy, xy = zx, xz = 0;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return {
    matrix: [
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ],
    right: [xx, xy, xz],
    up: [yx, yy, yz],
    forward: [-zx, -zy, -zz],
  };
}
export function multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1]
        + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}
// Lighting shared by the shader and the software rasterizer: hemisphere
// ambient (sky above, ground bounce below) plus one directional sun.
export function lightColor(color, normal, sky) {
  const hemi = 0.5 + 0.5 * normal[2];
  const amb = sky.ambient * (0.55 + 0.45 * hemi);
  const diff = Math.max(0, normal[0] * sky.sunDir[0] + normal[1] * sky.sunDir[1] + normal[2] * sky.sunDir[2]);
  const sun = diff * sky.sunStrength;
  return [
    color[0] * (amb + sun * sky.sun[0] * 1.05),
    color[1] * (amb + sun * sky.sun[1] * 1.05),
    color[2] * (amb + sun * sky.sun[2] * 1.05),
  ];
}
export const FOG_NEAR = 950;
export const FOG_FAR = 3800; // soft storybook haze

const VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec4 aColor;
uniform mat4 uMvp;
uniform vec3 uCam;
varying vec3 vNormal;
varying vec4 vColor;
varying float vDist;
void main() {
  vNormal = aNormal;
  vColor = aColor;
  vDist = distance(aPos, uCam);
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;
const FRAG = `
precision mediump float;
varying vec3 vNormal;
varying vec4 vColor;
varying float vDist;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunStrength;
uniform float uAmbient;
uniform vec3 uFog;
uniform float uUnlit;
void main() {
  vec3 n = normalize(vNormal);
  float hemi = 0.5 + 0.5 * n.z;
  float amb = uAmbient * (0.55 + 0.45 * hemi);
  float diff = max(0.0, dot(n, uSunDir));
  vec3 lit = vColor.rgb * (amb + diff * uSunStrength * uSunColor * 1.05);
  vec3 col = mix(lit, vColor.rgb, uUnlit);
  float fogF = smoothstep(${FOG_NEAR}.0, ${FOG_FAR}.0, vDist) * (1.0 - uUnlit * 0.85);
  col = mix(col, uFog, fogF);
  gl_FragColor = vec4(col, vColor.a);
}`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false })
      || canvas.getContext('experimental-webgl');
    this.gl = gl;
    this.ok = !!gl;
    if (!gl) return;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.prog = prog;
    this.loc = {};
    for (const name of ['aPos', 'aNormal', 'aColor']) this.loc[name] = gl.getAttribLocation(prog, name);
    for (const name of ['uMvp', 'uCam', 'uSunDir', 'uSunColor', 'uSunStrength', 'uAmbient', 'uFog', 'uUnlit']) {
      this.loc[name] = gl.getUniformLocation(prog, name);
    }
    this.staticBuffers = null;
    this.dynBuffer = gl.createBuffer();
  }
  upload(data) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return { buf, count: data.length / 10 };
  }
  setStatic(mesh) {
    if (!this.ok) return;
    this.staticBuffers = {
      opaque: this.upload(mesh.opaque),
      alpha: this.upload(mesh.alpha),
      glow: this.upload(mesh.glow),
    };
  }
  drawBuffer(entry, unlit, blend) {
    const gl = this.gl;
    if (!entry || entry.count === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, entry.buf);
    const stride = 40;
    gl.enableVertexAttribArray(this.loc.aPos);
    gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.loc.aNormal);
    gl.vertexAttribPointer(this.loc.aNormal, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(this.loc.aColor);
    gl.vertexAttribPointer(this.loc.aColor, 4, gl.FLOAT, false, stride, 24);
    gl.uniform1f(this.loc.uUnlit, unlit);
    if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
    else { gl.disable(gl.BLEND); gl.depthMask(true); }
    gl.drawArrays(gl.TRIANGLES, 0, entry.count);
  }
  drawDynamic(data, unlit, blend) {
    const gl = this.gl;
    if (!data.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dynBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    this.drawBuffer({ buf: this.dynBuffer, count: data.length / 10 }, unlit, blend);
  }
  render(staticMesh, dynamicMesh, cam, sky, aspect) {
    if (!this.ok) return false;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(sky.horizon[0], sky.horizon[1], sky.horizon[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    const view = lookAt(cam.eye, cam.target);
    const mvp = multiply(perspective(cam.fov, aspect, 4, 9000), view.matrix);
    gl.uniformMatrix4fv(this.loc.uMvp, false, mvp);
    gl.uniform3fv(this.loc.uCam, cam.eye);
    gl.uniform3fv(this.loc.uSunDir, sky.sunDir);
    gl.uniform3fv(this.loc.uSunColor, sky.sun);
    gl.uniform1f(this.loc.uSunStrength, sky.sunStrength);
    gl.uniform1f(this.loc.uAmbient, sky.ambient);
    gl.uniform3fv(this.loc.uFog, sky.fog);
    if (!this.staticBuffers) this.setStatic(staticMesh);
    // Sky/glow first with depth write off is handled inside dynamic glow;
    // opaque world, then blended water, then unlit glow on top.
    this.drawBuffer(this.staticBuffers.opaque, 0, false);
    this.drawDynamic(dynamicMesh.opaque, 0, false);
    this.drawBuffer(this.staticBuffers.alpha, 0, true);
    this.drawDynamic(dynamicMesh.alpha, 0, true);
    this.drawBuffer(this.staticBuffers.glow, 1, true);
    this.drawDynamic(dynamicMesh.glow, 1, true);
    gl.depthMask(true);
    return true;
  }
}
