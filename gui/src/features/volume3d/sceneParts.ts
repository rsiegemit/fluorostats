// The fixed parts of the 3D scene: its lights and the materials of the volume
// box and of what the analysis found.

import * as THREE from "three";
import { outlineFragment, outlineVertex, volumeFragment, volumeVertex } from "./shaders";

/** The lights' strengths, and where the camera carries its key (upper left, in front) and fill (lower right). */
const LIGHT = {
  hemisphere: 1.1,
  key: { intensity: 2.4, at: [-0.6, 1, 0.8] },
  fill: { intensity: 0.6, at: [0.8, -0.4, 0.5] },
} as const;

/** A hemisphere light on the scene, and a key and a fill light carried by the camera, in the theme's light colours. */
export function addLights(scene: THREE.Scene, camera: THREE.PerspectiveCamera, colours: { sky: string; lightGround: string; key: string }) {
  scene.add(new THREE.HemisphereLight(new THREE.Color(colours.sky), new THREE.Color(colours.lightGround), LIGHT.hemisphere));
  for (const { intensity, at } of [LIGHT.key, LIGHT.fill]) {
    const light = new THREE.DirectionalLight(new THREE.Color(colours.key), intensity);
    light.position.set(at[0], at[1], at[2]);
    camera.add(light);
  }
}

/** The ray-marching material of the volume box; every volume slot starts on `dummy`. */
export function volumeMaterial(dummy: THREE.Data3DTexture) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: volumeVertex,
    fragmentShader: volumeFragment,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uVol0: { value: dummy },
      uVol1: { value: dummy },
      uVol2: { value: dummy },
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
}

/** The lit surface material for found structures, cut by the depth range's clip planes; `perVertex`: in each vertex's
    own colour (counted objects) rather than the one ink. */
export function solidMaterial(foundHex: string, clippingPlanes: THREE.Plane[], perVertex = false) {
  return new THREE.MeshPhysicalMaterial({
    // under vertex colours the base is white, so each vertex shows its own ink
    color: perVertex ? new THREE.Color(1, 1, 1) : new THREE.Color(foundHex),
    vertexColors: perVertex,
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.6,
    clearcoatRoughness: 0.28,
    clippingPlanes,
  });
}

/** The glowing-outline material for found structures, cut by the depth range's clip planes; `perVertex`: in each
    vertex's own colour (counted objects). */
export function outlineMaterial(foundHex: string, clippingPlanes: THREE.Plane[], perVertex = false) {
  const found = new THREE.Color(foundHex);
  const outline = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: outlineVertex,
    fragmentShader: outlineFragment,
    vertexColors: perVertex,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    clipping: true,
    clippingPlanes,
    uniforms: { uColor: { value: new THREE.Vector3(found.r, found.g, found.b) }, uOpacity: { value: 1 } },
  });
  // the ink must read as the reserved hex, so the outline skips colour conversion
  const ink = new THREE.Color().setStyle(foundHex, THREE.LinearSRGBColorSpace);
  (outline.uniforms.uColor!.value as THREE.Vector3).set(ink.r, ink.g, ink.b);
  return outline;
}
