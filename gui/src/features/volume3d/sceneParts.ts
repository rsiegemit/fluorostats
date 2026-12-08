// The fixed parts of the 3D scene: its lights and the materials of the volume
// box and of what the analysis found.

import * as THREE from "three";
import { outlineFragment, outlineVertex, volumeFragment, volumeVertex } from "./shaders";

/** A hemisphere light on the scene, and a key and a fill light carried by the camera. */
export function addLights(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404048, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(-0.6, 1, 0.8);
  camera.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6);
  fill.position.set(0.8, -0.4, 0.5);
  camera.add(fill);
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

/** The lit surface material for found structures, cut by the depth range's clip planes. */
export function solidMaterial(foundHex: string, clippingPlanes: THREE.Plane[]) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(foundHex),
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.6,
    clearcoatRoughness: 0.28,
    clippingPlanes,
  });
}

/** The glowing-outline material for found structures, cut by the depth range's clip planes. */
export function outlineMaterial(foundHex: string, clippingPlanes: THREE.Plane[]) {
  const found = new THREE.Color(foundHex);
  const outline = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: outlineVertex,
    fragmentShader: outlineFragment,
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
