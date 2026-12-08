import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function createRecordPlayer(room, meta) {
  const group = new THREE.Group();
  group.name = 'Room_record_player';
  group.userData.interactionType = 'recordplayer';
  const bedside = meta.musicBedside,
    cabinet = room.getObjectByName('Room_bedside_music_cabinet');
  if (!bedside || !cabinet) throw new Error('床边唱片机柜未加载');
  group.position.set(...bedside.center);
  group.rotation.y = bedside.recordYaw;
  group.scale.setScalar(bedside.recordScale);
  cabinet.userData.interactionType = 'recordplayer';
  const wood = new THREE.MeshStandardMaterial({ color: '#CBA482', roughness: 0.55 }),
    cream = new THREE.MeshStandardMaterial({ color: '#F4EBE5', roughness: 0.7 }),
    lavender = new THREE.MeshStandardMaterial({ color: '#B7A0C9', roughness: 0.62 });
  const black = new THREE.MeshStandardMaterial({ color: '#252330', roughness: 0.42 }),
    metal = new THREE.MeshStandardMaterial({ color: '#DCC493', metalness: 0.65, roughness: 0.3 });
  const rounded = (name, size, position, material, radius = 0.07) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(...size, 3, radius), material);
    mesh.name = name;
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const cylinder = (name, radius, height, position, material, segments = 48) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, height, segments),
      material,
    );
    mesh.name = name;
    mesh.position.set(...position);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  rounded('Turntable oak case', [1.62, 0.25, 1.2], [0, 0.17, 0], wood);
  rounded('Turntable cream deck', [1.51, 0.065, 1.1], [0, 0.32, 0], cream, 0.035);
  for (const a of [-0.63, 0.63])
    for (const b of [-0.43, 0.43]) cylinder('Turntable foot', 0.06, 0.09, [a, 0.045, b], black, 16);
  const disc = new THREE.Group();
  disc.name = 'Vinyl_record';
  disc.position.set(-0.16, 0.375, 0);
  group.add(disc);
  const platter = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.035, 64), black);
  disc.add(platter);
  const grooves = new THREE.MeshStandardMaterial({ color: '#37333E', roughness: 0.36 });
  for (let i = 0; i < 9; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17 + i * 0.032, 0.0025, 4, 64), grooves);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    disc.add(ring);
  }
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.008, 40), lavender);
  label.position.y = 0.023;
  disc.add(label);
  const mark = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.01, 0.065), cream);
  mark.position.set(0.04, 0.031, 0);
  disc.add(mark);
  cylinder('Vinyl spindle', 0.016, 0.04, [-0.16, 0.416, 0], metal, 16);
  const arm = new THREE.Group();
  arm.position.set(0.54, 0.4, -0.34);
  group.add(arm);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.015, 0.11, 0.14),
    new THREE.Vector3(-0.16, 0.12, 0.4),
    new THREE.Vector3(-0.36, 0.09, 0.48),
  ]);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.014, 8, false), metal);
  arm.add(tube);
  const cartridge = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.05, 0.07, 2, 0.012), black);
  cartridge.position.set(-0.36, 0.07, 0.48);
  arm.add(cartridge);
  cylinder('Tonearm pivot', 0.065, 0.07, [0.54, 0.38, -0.34], metal, 24);
  for (let i = 0; i < 2; i++) {
    const button = cylinder(
      'Turntable control',
      0.042,
      0.026,
      [0.58, 0.37, 0.28 + i * 0.17],
      i ? metal : lavender,
      20,
    );
    button.userData.uiControl = true;
  }
  const lid = new THREE.Group();
  lid.position.set(0, 0.29, -0.57);
  lid.rotation.x = -1.22;
  group.add(lid);
  const lidMat = new THREE.MeshPhysicalMaterial({
    color: '#F4EBE5',
    transparent: true,
    opacity: 0.27,
    roughness: 0.18,
    metalness: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cover = new THREE.Mesh(new RoundedBoxGeometry(1.64, 0.035, 1.15, 3, 0.05), lidMat);
  cover.position.z = 0.56;
  lid.add(cover);
  room.add(group);
  return {
    group,
    disc,
    arm,
    update(dt, playing) {
      if (playing) disc.rotation.y -= dt * 3.49;
      arm.rotation.y = THREE.MathUtils.lerp(
        arm.rotation.y,
        playing ? 0 : -0.35,
        1 - Math.exp(-dt * 6),
      );
    },
    dispose() {
      group.traverse((o) => {
        o.geometry?.dispose();
        for (const m of o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [])
          m.dispose();
      });
      group.removeFromParent();
    },
  };
}
