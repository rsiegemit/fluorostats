// Draws channel planes into a canvas: WebGL2 (one R8 texture per channel, a
// tiny shader, additive blending) with a Canvas 2D fallback using the same maths.

import { composite, type ChannelLook } from "./maths";
import type { Plane } from "./planes";

export interface Compositor {
  draw(planes: (Plane | null)[], looks: (ChannelLook | null)[], width: number, height: number): void;
  dispose(): void;
}

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform float u_min;
uniform float u_max;
uniform float u_gamma;
uniform vec3 u_rgb;
in vec2 v_uv;
out vec4 o;
void main() {
  float v = texture(u_tex, v_uv).r * 255.0;
  float span = u_max - u_min;
  float t = span <= 0.0 ? step(u_max, v) : clamp((v - u_min) / span, 0.0, 1.0);
  t = t > 0.0 ? pow(t, u_gamma) : 0.0;
  o = vec4(u_rgb * t, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader failed");
  return sh;
}

/** Links the compositing program, or null when the shaders do not build. */
function linkProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
  try {
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
  } catch {
    return null;
  }
}

/** A full-screen quad, bound to the program's `a_pos` attribute. */
function createQuad(gl: WebGL2RenderingContext, prog: WebGLProgram) {
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const loc = gl.getAttribLocation(prog, "a_pos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  return { buf, vao };
}

/** One texture per channel slot, re-uploaded only when its plane changes. */
function createTextureSlots(gl: WebGL2RenderingContext) {
  const slots: { tex: WebGLTexture; plane: Plane | null }[] = [];
  return {
    bind(i: number, plane: Plane) {
      let slot = slots[i];
      if (!slot) {
        const tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        slot = { tex, plane: null };
        slots[i] = slot;
      }
      gl.bindTexture(gl.TEXTURE_2D, slot.tex);
      if (slot.plane !== plane) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, plane.width, plane.height, 0, gl.RED, gl.UNSIGNED_BYTE, plane.data);
        slot.plane = plane;
      }
    },
    dispose() {
      for (const s of slots) gl.deleteTexture(s.tex);
    },
  };
}

function glCompositor(canvas: HTMLCanvasElement): Compositor | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
  if (!gl) return null;
  const prog = linkProgram(gl);
  if (!prog) return null;
  const { buf, vao } = createQuad(gl, prog);
  const u = (n: string) => gl.getUniformLocation(prog, n);
  const uMin = u("u_min");
  const uMax = u("u_max");
  const uGamma = u("u_gamma");
  const uRgb = u("u_rgb");
  gl.useProgram(prog);
  gl.uniform1i(u("u_tex"), 0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  const textures = createTextureSlots(gl);

  return {
    draw(planes, looks, width, height) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.activeTexture(gl.TEXTURE0);
      planes.forEach((plane, i) => {
        const look = looks[i];
        if (!plane || !look) return;
        textures.bind(i, plane);
        gl.uniform1f(uMin, look.min);
        gl.uniform1f(uMax, look.max);
        gl.uniform1f(uGamma, look.gamma);
        gl.uniform3f(uRgb, ...look.rgb);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      });
    },
    dispose() {
      textures.dispose();
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(prog);
      // the context itself goes too once its canvas has left the page, never held until the garbage collector finds it:
      // browsers cap live WebGL contexts, and each visit to Explore made one (#55). A canvas still in the page is made a
      // compositor again (StrictMode's second mount), and gets this same context back: a lost one would never draw (r3 M1).
      // Checked after the commit, as React detaches an unmounted canvas before or after its cleanup runs.
      queueMicrotask(() => {
        if (!canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
      });
    },
  };
}

function canvas2dCompositor(canvas: HTMLCanvasElement): Compositor {
  return {
    draw(planes, looks, width, height) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const rgba = composite(
        planes.map((p) => p?.data ?? null),
        looks,
        width,
        height,
      );
      ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
    },
    dispose() {},
  };
}

/** The fastest compositor this browser offers for `canvas`. */
export function createCompositor(canvas: HTMLCanvasElement): Compositor {
  return glCompositor(canvas) ?? canvas2dCompositor(canvas);
}
