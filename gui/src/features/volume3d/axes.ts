// The bounding box, its µm ticks (as 3D lines) and their labels (drawn on a 2D
// canvas over the view, so exported pictures carry them too). Coordinates are
// the volume group's local space: µm, image axes, origin at the first voxel.

import * as THREE from "three";
import { ticks, type Vec3 } from "./geometry";

interface Axis {
  name: "x" | "y" | "z";
  /** Tick positions along the axis edge (local µm) and their values. */
  points: THREE.Vector3[];
  values: number[];
  /** Direction away from the box, for tick marks and label offset. */
  out: THREE.Vector3;
}

export interface AxesFrame {
  object: THREE.Group;
  axes: Axis[];
  dispose: () => void;
}

const MAX_TICKS = 5;
/** The dark halo round each label, in CSS px, that keeps it legible over bright data. */
const HALO_PX = 3;

/** Box edges and ticks for a box from ``origin`` of size ``extent`` (both µm). */
export function buildAxes(origin: Vec3, extent: Vec3, color: string): AxesFrame {
  const [ox, oy, oz] = origin;
  const [lx, ly, lz] = extent;
  const tickLen = 0.018 * Math.max(lx, ly, lz);
  // Ticked edges sit on the silhouette of the usual views from above: x along the
  // deepest front edge, y along the top-left edge, z down the front-left edge.
  const spec: { name: Axis["name"]; start: THREE.Vector3; dir: THREE.Vector3; length: number; out: THREE.Vector3 }[] = [
    { name: "x", start: new THREE.Vector3(ox, oy + ly, oz + lz), dir: new THREE.Vector3(1, 0, 0), length: lx, out: new THREE.Vector3(0, 1, 1).normalize() },
    { name: "y", start: new THREE.Vector3(ox, oy, oz), dir: new THREE.Vector3(0, 1, 0), length: ly, out: new THREE.Vector3(-1, 0, -1).normalize() },
    { name: "z", start: new THREE.Vector3(ox, oy + ly, oz), dir: new THREE.Vector3(0, 0, 1), length: lz, out: new THREE.Vector3(-1, 1, 0).normalize() },
  ];

  const axes: Axis[] = [];
  const tickVerts: number[] = [];
  for (const a of spec) {
    const values = ticks(a.length, MAX_TICKS);
    const points = values.map((v) => a.start.clone().addScaledVector(a.dir, v));
    for (const p of points) {
      const q = p.clone().addScaledVector(a.out, tickLen);
      tickVerts.push(p.x, p.y, p.z, q.x, q.y, q.z);
    }
    axes.push({ name: a.name, points, values, out: a.out });
  }

  const box = new THREE.BoxGeometry(lx, ly, lz);
  box.translate(ox + lx / 2, oy + ly / 2, oz + lz / 2);
  const edges = new THREE.EdgesGeometry(box);
  box.dispose();
  const ticksGeom = new THREE.BufferGeometry();
  ticksGeom.setAttribute("position", new THREE.Float32BufferAttribute(tickVerts, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 });
  const object = new THREE.Group();
  object.add(new THREE.LineSegments(edges, mat), new THREE.LineSegments(ticksGeom, mat));
  return {
    object,
    axes,
    dispose: () => {
      edges.dispose();
      ticksGeom.dispose();
      mat.dispose();
    },
  };
}

const fmt = (v: number) => (Math.abs(v) >= 10 || v === 0 ? String(Math.round(v)) : v.toFixed(1));

/** Draw tick values and axis names. ``toScreen`` maps a local point to CSS pixels. */
export function drawAxisLabels(
  ctx: CanvasRenderingContext2D,
  frame: AxesFrame,
  toScreen: (p: THREE.Vector3) => [number, number],
  style: { color: string; font: string; size: string; halo: string; scale: number },
  /** Axes seen nearly end-on, whose labels would pile up. */
  endOn: ReadonlySet<string>,
) {
  const { canvas } = ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(style.scale, 0, 0, style.scale, 0, 0);
  ctx.fillStyle = style.color;
  ctx.font = `${style.size} ${style.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = HALO_PX;
  ctx.strokeStyle = style.halo; // a dark halo keeps values legible over bright data
  const text = (t: string, x: number, y: number) => {
    ctx.strokeText(t, x, y);
    ctx.fillText(t, x, y);
  };

  for (const axis of frame.axes) {
    const screen = axis.points.map(toScreen);
    const first = screen[0];
    const last = screen[screen.length - 1];
    if (!first || !last || endOn.has(axis.name)) continue;
    const span = Math.hypot(last[0] - first[0], last[1] - first[1]);
    if (span < 48) continue;
    // offset direction on screen: from a tick towards its outward neighbour
    const probe = axis.points[0]!.clone().addScaledVector(axis.out, 10);
    const [px, py] = toScreen(probe);
    let dx = px - first[0];
    let dy = py - first[1];
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl;
    dy /= dl;
    const gap = span / Math.max(1, screen.length - 1);
    const every = gap < 34 ? Math.ceil(34 / Math.max(gap, 1)) : 1;
    // how far a label of this width must sit from its tick so it clears the edge
    const clearance = (width: number) => 8 + Math.abs(dx) * (width / 2) + Math.abs(dy) * 7;
    let widest = 0;
    screen.forEach(([x, y], i) => {
      const isLast = i === screen.length - 1;
      if (i % every !== 0 && !isLast) return;
      if (!isLast && screen.length - 1 - i < every && i !== 0) return; // keep the end label clear
      const label = isLast ? `${fmt(axis.values[i]!)} µm` : fmt(axis.values[i]!);
      const w = ctx.measureText(label).width;
      if (!isLast) widest = Math.max(widest, w);
      const off = clearance(w);
      text(label, x + dx * off, y + dy * off);
    });
    // the axis name sits like a chart axis title: mid-edge, beyond the tick values
    const off = clearance(widest) * 2 + 4;
    text(axis.name, (first[0] + last[0]) / 2 + dx * off, (first[1] + last[1]) / 2 + dy * off);
  }
}
