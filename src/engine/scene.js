import * as THREE from 'three';

export function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e9dcec');
  return scene;
}
export function createLights(scene) {
  const hemi = new THREE.HemisphereLight(0xffecdf, 0x9692b8, 1.8);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffdec4, 3.2);
  key.position.set(3, 15, 9);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, {
    left: -15,
    right: 15,
    top: 15,
    bottom: -15,
    near: 1,
    far: 55,
  });
  key.shadow.bias = -0.00015;
  key.shadow.normalBias = 0.025;
  key.target.position.set(9, 0, -8);
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xe8d8ff, 1.4);
  fill.position.set(16, 9, -15);
  scene.add(fill);
  return { hemi, key, fill };
}
