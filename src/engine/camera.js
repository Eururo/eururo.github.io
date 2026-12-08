import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createCamera() {
  return new THREE.PerspectiveCamera(42, 1, 0.02, 150);
}
export function createCameraControls(camera, element) {
  const controls = new OrbitControls(camera, element);
  controls.enableDamping = true;
  controls.minDistance = 2;
  controls.maxDistance = 45;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  return controls;
}
