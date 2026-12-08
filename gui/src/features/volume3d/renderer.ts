// The three.js side of the 3D view: one scene, rendered only when something
// changes. A preview frame (fewer samples) answers every change at once and a
// finished frame follows when the view has been still for a moment.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Mesh as MeshData, VolumeData } from "@/api/types";
import { buildAxes, drawAxisLabels, type AxesFrame } from "./axes";
import { fitDistance, physicalExtent, presetDirection, worldScale, type Vec3, type ViewPreset } from "./geometry";
import { outlineFragment, outlineVertex, volumeFragment, volumeVertex } from "./shaders";
import type { Window } from "./transfer";

export type RenderMode = "mip" | "translucent";
export type SurfaceStyle = "surface" | "outline";

export interface Theme {
  found: string;
  line: string;
  label: string;
  font: string;
}

export interface ChannelLook {
  rgb: [number, number, number];
  window: Window;
}

const FOV = 32;
const REFINE_AFTER_MS = 140;

/** True when this browser can draw the 3D view at all. */
export function hasWebGL2(): boolean {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

export class VolumeRenderer {
  readonly gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
  private controls: OrbitControls;
  private group = new THREE.Group(); // local space: µm, image axes
  private box: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  private dummy = new THREE.Data3DTexture(new Uint8Array(1), 1, 1, 1);
  private textures: { data: Uint8Array; tex: THREE.Data3DTexture }[] = [];
  private axes: AxesFrame | null = null;
  private mesh: THREE.Mesh | null = null;
  private solid: THREE.MeshPhysicalMaterial;
  private outline: THREE.ShaderMaterial;
  private clipPlanes = [new THREE.Plane(), new THREE.Plane()];
  private extent: Vec3 = [1, 1, 1];
  private origin: Vec3 = [0, 0, 0];
  private clip: [number, number] = [0, 1];
  private steps = { full: 288, preview: 115 };
  private meshStyle: SurfaceStyle = "surface";
  private meshOpacity = 0.85;
  private size = { w: 1, h: 1, dpr: 1 };
  private raf = 0;
  private refineTimer = 0;
  private pendingFull = false;
  private disposed = false;
  private pixel = new Uint8Array(4);

  constructor(
    private canvas: HTMLCanvasElement,
    private labels: HTMLCanvasElement,
    private theme: Theme,
    /** Called with each finished frame's time in ms (GPU included). */
    private onFrame: (ms: number) => void,
  ) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    this.gl.setClearColor(0x000000, 1);
    this.gl.localClippingEnabled = true;

    this.camera.up.set(0, 0, 1);
    this.scene.add(this.camera);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x404048, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(-0.6, 1, 0.8);
    this.camera.add(key);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(0.8, -0.4, 0.5);
    this.camera.add(fill);

    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: volumeVertex,
      fragmentShader: volumeFragment,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uVol0: { value: this.dummy },
        uVol1: { value: this.dummy },
        uVol2: { value: this.dummy },
        uCount: { value: 0 },
        uColor: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
        uWin: { value: [new THREE.Vector3(0, 1, 1), new THREE.Vector3(0, 1, 1), new THREE.Vector3(0, 1, 1)] },
        uMode: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uSize: { value: new THREE.Vector3(1, 1, 1) },
        uSteps: { value: 288 },
        uClip: { value: new THREE.Vector2(0, 1) },
        uDensity: { value: 0.5 },
      },
    });
    this.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    this.box.visible = false;
    this.box.renderOrder = 0;
    this.group.add(this.box);
    this.scene.add(this.group);

    const found = new THREE.Color(theme.found);
    this.solid = new THREE.MeshPhysicalMaterial({
      color: found,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.6,
      clearcoatRoughness: 0.28,
      clippingPlanes: this.clipPlanes,
    });
    this.outline = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: outlineVertex,
      fragmentShader: outlineFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      clipping: true,
      clippingPlanes: this.clipPlanes,
      uniforms: { uColor: { value: new THREE.Vector3(found.r, found.g, found.b) }, uOpacity: { value: 1 } },
    });
    // the ink must read as the reserved hex, so the outline skips colour conversion
    const ink = new THREE.Color().setStyle(theme.found, THREE.LinearSRGBColorSpace);
    (this.outline.uniforms.uColor!.value as THREE.Vector3).set(ink.r, ink.g, ink.b);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 0.15;
    this.controls.maxDistance = 12;
    this.controls.addEventListener("change", () => this.invalidate());
  }

  private get uniforms() {
    return this.box.material.uniforms as Record<string, THREE.IUniform>;
  }

  /** Let the arrow keys orbit and pan when ``el`` has focus. */
  listenToKeys(el: HTMLElement) {
    this.controls.listenToKeyEvents(el);
  }

  /** Show these channel volumes (same grid). ``fit`` frames the camera on them. */
  setVolumes(volumes: VolumeData[], fit: boolean) {
    const keep = new Set(volumes.map((v) => v.data));
    for (const t of this.textures) if (!keep.has(t.data)) t.tex.dispose();
    this.textures = volumes.map((v) => {
      const old = this.textures.find((t) => t.data === v.data);
      if (old) return old;
      const [nz, ny, nx] = v.shape;
      const tex = new THREE.Data3DTexture(v.data, nx, ny, nz);
      tex.format = THREE.RedFormat;
      tex.type = THREE.UnsignedByteType;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
      tex.unpackAlignment = 1;
      tex.needsUpdate = true;
      return { data: v.data, tex };
    });
    const u = this.uniforms;
    u.uVol0!.value = this.textures[0]?.tex ?? this.dummy;
    u.uVol1!.value = this.textures[1]?.tex ?? this.dummy;
    u.uVol2!.value = this.textures[2]?.tex ?? this.dummy;
    u.uCount!.value = this.textures.length;
    this.box.visible = this.textures.length > 0;

    const first = volumes[0];
    if (first) {
      const extent = physicalExtent(first.shape, first.spacing_um);
      const sp = first.spacing_um;
      const origin: Vec3 = [-sp[2] / 2, -sp[1] / 2, -sp[0] / 2]; // voxel centres sit at i × spacing
      const changed = extent.some((e, i) => Math.abs(e - this.extent[i]!) > 1e-3 * Math.max(...extent)) || origin.some((o, i) => o !== this.origin[i]);
      this.extent = extent;
      this.origin = origin;
      if (changed || !this.axes) this.layout();
      if (fit) this.view("oblique");
    }
    this.invalidate();
  }

  /** Place the box and axes for the current extent. */
  private layout() {
    const [lx, ly, lz] = this.extent;
    const [ox, oy, oz] = this.origin;
    const k = worldScale(this.extent);
    // image y runs down and slices run into the sample: flip both (a proper rotation)
    this.group.scale.set(k, -k, -k);
    this.group.position.set(-(ox + lx / 2) * k, (oy + ly / 2) * k, (oz + lz / 2) * k);
    this.box.scale.set(lx, ly, lz);
    this.box.position.set(ox + lx / 2, oy + ly / 2, oz + lz / 2);
    (this.uniforms.uSize!.value as THREE.Vector3).set(lx * k, ly * k, lz * k);
    if (this.axes) {
      this.group.remove(this.axes.object);
      this.axes.dispose();
    }
    this.axes = buildAxes(this.origin, this.extent, this.theme.line);
    this.axes.object.renderOrder = 2;
    this.group.add(this.axes.object);
    this.group.updateMatrixWorld(true);
    this.updateClip();
  }

  setLooks(looks: ChannelLook[]) {
    const u = this.uniforms;
    const colors = u.uColor!.value as THREE.Vector3[];
    const wins = u.uWin!.value as THREE.Vector3[];
    looks.slice(0, 3).forEach((l, i) => {
      colors[i]!.set(...l.rgb);
      wins[i]!.set(l.window.lo, l.window.hi, l.window.gamma);
    });
    this.invalidate();
  }

  setMode(mode: RenderMode) {
    this.uniforms.uMode!.value = mode === "mip" ? 0 : 1;
    this.invalidate();
  }

  setDensity(d: number) {
    this.uniforms.uDensity!.value = d;
    this.invalidate();
  }

  setSteps(full: number, preview: number) {
    this.steps = { full, preview };
    this.invalidate();
  }

  /** Keep only texture depths ``w0…w1`` (0 = first slice). */
  setClip(range: [number, number]) {
    this.clip = range;
    this.updateClip();
    this.invalidate();
  }

  private updateClip() {
    (this.uniforms.uClip!.value as THREE.Vector2).set(this.clip[0], this.clip[1]);
    const z0 = this.origin[2] + this.clip[0] * this.extent[2];
    const z1 = this.origin[2] + this.clip[1] * this.extent[2];
    const m = this.group.matrixWorld;
    this.clipPlanes[0]!.set(new THREE.Vector3(0, 0, 1), -z0).applyMatrix4(m);
    this.clipPlanes[1]!.set(new THREE.Vector3(0, 0, -1), z1).applyMatrix4(m);
  }

  /** Draw what the analysis found (vertices in µm, x y z), or nothing. */
  setMesh(data: MeshData | null) {
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh = null;
    }
    if (data && data.indices.length > 0) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
      // vertices arrive with their axes reversed (z y x → x y z), a mirror: restore the winding
      const idx = new Uint32Array(data.indices.length);
      for (let i = 0; i < idx.length; i += 3) {
        idx[i] = data.indices[i]!;
        idx[i + 1] = data.indices[i + 2]!;
        idx[i + 2] = data.indices[i + 1]!;
      }
      geom.setIndex(new THREE.BufferAttribute(idx, 1));
      geom.computeVertexNormals();
      this.mesh = new THREE.Mesh(geom, this.solid);
      this.mesh.renderOrder = 1;
      this.group.add(this.mesh);
      this.applyMeshStyle();
    }
    this.invalidate();
  }

  setMeshStyle(style: SurfaceStyle, opacity: number) {
    this.meshStyle = style;
    this.meshOpacity = opacity;
    this.applyMeshStyle();
    this.invalidate();
  }

  private applyMeshStyle() {
    const o = this.meshOpacity;
    this.solid.opacity = o;
    this.solid.transparent = o < 0.999;
    this.solid.depthWrite = o > 0.5;
    this.outline.uniforms.uOpacity!.value = o;
    if (this.mesh) {
      this.mesh.material = this.meshStyle === "surface" ? this.solid : this.outline;
      this.mesh.visible = o > 0.001;
    }
  }

  /** Look at the box from a preset direction, framed to fit. */
  view(preset: ViewPreset) {
    const k = worldScale(this.extent);
    const size: Vec3 = [this.extent[0] * k, this.extent[1] * k, this.extent[2] * k];
    const d = fitDistance(size, FOV, this.camera.aspect);
    const [x, y, z] = presetDirection(preset);
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(x * d, y * d, z * d);
    this.camera.lookAt(0, 0, 0);
    this.controls.update();
    this.invalidate();
  }

  resize(w: number, h: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.size = { w, h, dpr };
    this.gl.setPixelRatio(dpr);
    this.gl.setSize(w, h, false);
    this.labels.width = Math.round(w * dpr);
    this.labels.height = Math.round(h * dpr);
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  /** Ask for a frame: a preview now, the finished frame once things are still. */
  invalidate() {
    if (this.disposed) return;
    if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
  }

  private frame() {
    this.raf = 0;
    const full = this.pendingFull;
    this.pendingFull = false;
    if (full) {
      const t0 = performance.now();
      this.draw(this.steps.full);
      this.gl.getContext().readPixels(0, 0, 1, 1, WebGL2RenderingContext.RGBA, WebGL2RenderingContext.UNSIGNED_BYTE, this.pixel);
      this.onFrame(performance.now() - t0);
      return;
    }
    this.draw(this.steps.preview);
    window.clearTimeout(this.refineTimer);
    this.refineTimer = window.setTimeout(() => {
      this.pendingFull = true;
      if (!this.raf) this.raf = requestAnimationFrame(() => this.frame());
    }, REFINE_AFTER_MS);
  }

  private draw(steps: number) {
    this.uniforms.uSteps!.value = steps;
    this.box.updateMatrixWorld();
    const local = this.box.worldToLocal(this.camera.position.clone());
    (this.uniforms.uCam!.value as THREE.Vector3).copy(local);
    this.gl.render(this.scene, this.camera);
    this.drawLabels();
  }

  private drawLabels() {
    const ctx = this.labels.getContext("2d");
    if (!ctx || !this.axes || !this.box.visible) {
      ctx?.clearRect(0, 0, this.labels.width, this.labels.height);
      return;
    }
    const { w, h } = this.size;
    const v = new THREE.Vector3();
    const look = this.camera.getWorldDirection(new THREE.Vector3());
    // world directions of the image axes (the group flips y and z)
    const endOn = new Set<string>();
    if (Math.abs(look.x) > 0.93) endOn.add("x");
    if (Math.abs(look.y) > 0.93) endOn.add("y");
    if (Math.abs(look.z) > 0.93) endOn.add("z");
    drawAxisLabels(
      ctx,
      this.axes,
      (p) => {
        v.copy(p).applyMatrix4(this.group.matrixWorld).project(this.camera);
        return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
      },
      { color: this.theme.label, font: this.theme.font, scale: this.size.dpr },
      endOn,
    );
  }

  /** The finished view with its axis labels, as a PNG. */
  snapshot(): Promise<Blob> {
    this.draw(this.steps.full);
    const out = document.createElement("canvas");
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(this.canvas, 0, 0);
    ctx.drawImage(this.labels, 0, 0);
    return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("The picture could not be made."))), "image/png"));
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.refineTimer);
    this.controls.dispose();
    for (const t of this.textures) t.tex.dispose();
    this.textures = [];
    this.dummy.dispose();
    this.box.geometry.dispose();
    this.box.material.dispose();
    this.axes?.dispose();
    this.mesh?.geometry.dispose();
    this.solid.dispose();
    this.outline.dispose();
    this.gl.dispose();
  }
}
