import { $ } from '../shared/dom.js';
import { createRenderer } from '../engine/renderer.js';
import { createScene, createLights } from '../engine/scene.js';
import { createCamera, createCameraControls } from '../engine/camera.js';
import { createFrameLoop } from '../engine/loop.js';
import { assets } from '../shared/asset-urls.js';
import { RoomSession } from '../features/persistence/session.js';
import * as THREE from 'three';
import { RoomGame } from '../features/interaction/interaction-controller.js';
import { createRoomFeatures } from './create-features.js';
import { createSquirrelLoader } from '../engine/resource-loader.js';
import { CharacterMotor, MOVEMENT_CODES } from '../features/character/movement.js';
import {
  advanceMovement,
  ROOM_WALK_SPEED,
  MOVEMENT_VERSION,
} from '../features/character/motion.js';

export function startGame() {
  const renderer = createRenderer($('#stage'));
  const scene = createScene();
  const camera = createCamera();
  const controls = createCameraControls(camera, renderer.domElement);
  const { hemi, key, fill } = createLights(scene);
  const service = createSquirrelLoader(renderer);
  const features = createRoomFeatures({
    scene,
    renderer,
    hemi,
    key,
    fill,
    textureLoader: service.textureLoader,
  });
  window.roomFeaturesAPI = features;
  const usePreviousBedding = new URLSearchParams(location.search).get('bedding') === 'before';
  const usePreviousDuvet = new URLSearchParams(location.search).get('duvet') === 'before';
  const usePreviousBed = new URLSearchParams(location.search).get('bed') === 'before';
  const usePreviousSoft = new URLSearchParams(location.search).get('soft') === 'before';
  const usePreviousDesk = new URLSearchParams(location.search).get('desk') === 'before';
  const usePreviousLayout = new URLSearchParams(location.search).get('layout') === 'before';
  const motor = new CharacterMotor({ speed: ROOM_WALK_SPEED }),
    keys = new Set(),
    walkerRoot = new THREE.Group();
  scene.add(walkerRoot);
  let game = null;
  const session = new RoomSession(
    () => ({
      mode,
      actor: { x: motor.x, z: motor.z, yaw: motor.yaw },
      camera: {
        position: camera.position.toArray(),
        target: controls.target.toArray(),
        view: activeView,
        fov: camera.fov,
      },
    }),
    () => !!window.roomGameReady && !game?.wakePending,
  );
  controls.addEventListener('end', () => session.save(true));
  const loadingState = {
    stage: 'core',
    posesLoading: false,
    posesError: '',
    firstInteractiveMs: null,
    completeMs: null,
  };
  let posePromise = null,
    poseRequestEpoch = 0,
    warmupTimer = null;
  function loadingCopy() {
    window.roomBoot?.mark('scene');
  }
  let meta,
    layout,
    room,
    walker,
    mixer,
    walkAction,
    standAction,
    currentAction,
    reading,
    lying,
    supine,
    supinePillow,
    mode = 'walk',
    motion = 'stand',
    lastStatus = '',
    posesReady = false;
  const cameraForward = new THREE.Vector3(),
    boxes = new THREE.Group();
  scene.add(boxes);
  let readingBody,
    originalReadingGeometry,
    standingTailActive = false,
    tailBusy = false;
  const tailGeometries = new Map(),
    tailLoads = new Map(),
    rootFixToggle = $('#root-fix');
  rootFixToggle.checked = true;
  const contactFixToggle = $('#contact-fix');
  contactFixToggle.checked = true;
  const tailToggle = $('#standing-tail');
  tailToggle.checked = true;
  async function setStandingTail(enabled, { reportError = true } = {}) {
    tailToggle.checked = !!enabled;
    if (!readingBody) return;
    tailBusy = true;
    tailToggle.disabled = true;
    rootFixToggle.disabled = true;
    contactFixToggle.disabled = true;
    const variant = rootFixToggle.checked
      ? contactFixToggle.checked
        ? 'contact'
        : 'fixed'
      : 'before';
    try {
      if (enabled && !tailGeometries.has(variant)) {
        const asset =
          variant === 'contact'
            ? assets.models.tail_contact
            : variant === 'fixed'
              ? assets.models.tail_fixed
              : assets.models.tail_before;
        if (!tailLoads.has(variant))
          tailLoads.set(
            variant,
            service.load(asset).then((gltf) => {
              const mesh = gltf.scene.getObjectByName('Reading_Body_Tail');
              if (!mesh?.isMesh) throw new Error('测试尾巴模型缺失');
              mesh.updateMatrix();
              readingBody.updateMatrix();
              const align = readingBody.matrix.clone().invert().multiply(mesh.matrix);
              const standingTailGeometry = mesh.geometry.clone();
              for (const name of ['position', 'normal', 'tangent']) {
                const a = standingTailGeometry.getAttribute(name);
                if (a && !(a.array instanceof Float32Array)) {
                  const values = new Float32Array(a.count * a.itemSize),
                    get = ['getX', 'getY', 'getZ', 'getW'];
                  for (let i = 0; i < a.count; i++)
                    for (let k = 0; k < a.itemSize; k++) values[i * a.itemSize + k] = a[get[k]](i);
                  standingTailGeometry.setAttribute(
                    name,
                    new THREE.Float32BufferAttribute(values, a.itemSize),
                  );
                }
              }
              standingTailGeometry.applyMatrix4(align);
              standingTailGeometry.computeBoundingBox();
              standingTailGeometry.computeBoundingSphere();
              tailGeometries.set(variant, standingTailGeometry);
            }),
          );
        await tailLoads.get(variant);
      }
      standingTailActive = tailToggle.checked;
      readingBody.geometry = standingTailActive
        ? tailGeometries.get(variant)
        : originalReadingGeometry;
      lastStatus = '';
      updateStatus();
    } catch (e) {
      tailToggle.checked = false;
      standingTailActive = false;
      readingBody.geometry = originalReadingGeometry;
      if (reportError) {
        window.roomViewerErrors.push(String(e));
        $('#error').textContent = e.message;
      }
      throw e;
    } finally {
      tailBusy = false;
      tailToggle.disabled = mode !== 'reading';
      rootFixToggle.disabled = mode !== 'reading' || !standingTailActive;
      contactFixToggle.disabled =
        mode !== 'reading' || !standingTailActive || !rootFixToggle.checked;
    }
  }
  tailToggle.addEventListener('change', () => {
    setStandingTail(tailToggle.checked).catch(() => {});
  });
  rootFixToggle.addEventListener('change', () => {
    setStandingTail(tailToggle.checked).catch(() => {});
  });
  contactFixToggle.addEventListener('change', () => {
    setStandingTail(tailToggle.checked).catch(() => {});
  });
  const headToggle = $('#show-head');
  headToggle.checked = new URLSearchParams(location.search).get('head') !== 'off';
  function updateHead() {
    if (reading)
      for (const name of ['Reading_Head', 'Reading_Ear_L', 'Reading_Ear_R']) {
        const part = reading.getObjectByName(name);
        if (part) part.visible = mode !== 'reading' || headToggle.checked;
      }
    headToggle.disabled = mode !== 'reading';
  }
  headToggle.addEventListener('change', updateHead);
  function updateBedding() {
    if (!room) return;
    const pillow = room.getObjectByName('Room_bed_pillow'),
      pressed = room.getObjectByName('Room_bed_pillow_compressed');
    if (pillow && pressed) {
      pillow.visible = mode !== 'lying' && mode !== 'supine';
      pressed.visible = mode === 'lying';
    }
    if (supinePillow) supinePillow.visible = mode === 'supine';
  }

  window.roomViewerReady = false;
  window.roomViewerErrors = [];
  const chairToggle = $('#show-chair');
  chairToggle.checked = new URLSearchParams(location.search).get('chair') !== 'off';
  function updateChair() {
    if (room) {
      const chair = room.getObjectByName('Room_chair');
      if (chair) chair.visible = mode !== 'reading' || chairToggle.checked;
    }
    chairToggle.disabled = mode !== 'reading';
  }
  chairToggle.addEventListener('change', () => {
    updateChair();
    lastStatus = '';
    updateStatus();
  });
  let activeView = 'overview';
  function fitView() {
    camera.zoom = Math.min(1, camera.aspect / (activeView === 'overview' ? 1.6 : 0.9));
    camera.updateProjectionMatrix();
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.clearViewOffset();
    fitView();
    renderer.setSize(innerWidth, innerHeight);
  }
  addEventListener('resize', resize);
  resize();
  function action(next, blend = true) {
    if (!mixer) return;
    const a = next === 'walk' ? walkAction : standAction;
    if (currentAction === a) return;
    const prev = currentAction;
    a.reset().stopFading().setEffectiveWeight(1).setLoop(THREE.LoopRepeat, Infinity).play();
    if (prev && blend) prev.crossFadeTo(a, 0.12, false);
    else if (prev) prev.stop();
    currentAction = a;
    motion = next;
    mixer.update(0);
  }
  function clearInput({ preserveMotion = false } = {}) {
    keys.clear();
    if (!preserveMotion) {
      motor.moving = false;
      action('stand');
    }
  }
  function view(which = 'overview') {
    activeView = which;
    if (!meta) return;
    game?.cancelCameraMotion();
    const H = meta.H;
    camera.fov = ['hips', 'curve', 'tailroot', 'tailcontact'].includes(which) ? 30 : 42;
    fitView();
    if (which === 'overview') {
      camera.position.set(meta.width * 0.55, H * 2.9, meta.depth * 1.04);
      controls.target.set(meta.width * 0.5, H * 0.56, -meta.depth * 0.49);
    }
    if (which === 'reading') {
      camera.position.set(0.95 * H, 0.9 * H, -1.9 * H);
      controls.target.set(1.0 * H, 0.54 * H, -3.5 * H);
    }
    if (which === 'sofa') {
      camera.position.set(8.2144, 2.8, -8.2);
      controls.target.set(8.2144, 1.1, -14.51);
    }
    if (which === 'supine_top') {
      camera.position.set(16.13595, 10.5, -12.5 + meta.supineOffset[2]);
      controls.target.set(16.13595, 0.9, -12.5 + meta.supineOffset[2]);
    }
    if (which === 'supine_side') {
      camera.position.set(22.3, 1.8, -12.8 + meta.supineOffset[2]);
      controls.target.set(16.13595, 1.1, -12.8 + meta.supineOffset[2]);
    }
    if (which === 'bed') {
      camera.position.set(6.25 * H, 1.3 * H, -1.7 * H + meta.supineOffset[2]);
      controls.target.set(4.61 * H, 0.45 * H, meta.bed.center[2]);
    }
    if (which === 'hips') {
      camera.position.set(7.8, 1.5, -11.5);
      controls.target.set(3.8, 1.05, -12.2);
    }
    if (which === 'curve') {
      camera.position.set(4.0264847, 1.22, -9.2374455);
      controls.target.set(4.0264847, 1.1, -12.0374455);
    }
    if (which === 'tailroot') {
      camera.position.set(5.5764847, 1.56, -14.8374455);
      controls.target.set(4.1164847, 1.23, -11.9374455);
    }
    if (which === 'tailcontact') {
      camera.position.set(2.8264847, 2.9, -9.6374455);
      controls.target.set(4.4264847, 2.12, -11.6074455);
    }
    if (which === 'character') {
      const pos =
        mode === 'reading'
          ? new THREE.Vector3(...layout.reading.anchor)
          : mode === 'lying'
            ? new THREE.Vector3(...layout.side_lying.anchor)
            : walkerRoot.position;
      camera.position.copy(pos).add(new THREE.Vector3(4, 2.0, 7.2));
      controls.target.copy(pos).add(new THREE.Vector3(0, 1.6, 0));
    }
    if (which === 'posters') {
      camera.position.set(6.3, 5.85, -8.1);
      controls.target.set(0.16, 4.95, -12.06);
    }
    if (which === 'book') {
      const p = meta.reading.book_target;
      camera.position.set(p[0] + 2.6, p[1] + 1.1, p[2] + 1.75);
      controls.target.set(...p);
    }
    if (which === 'recordplayer') {
      const p = meta.musicBedside.center;
      camera.position.set(p[0] + 1.46, p[1] + 2.25, p[2] + 4.7);
      controls.target.set(p[0], p[1] + 0.2, p[2]);
    }
    if (which === 'window') {
      camera.position.set(meta.width * 0.5, 4.15, -0.3);
      controls.target.set(meta.width * 0.5, 4.1, -meta.depth);
    }
    if (which === 'face') {
      const part =
        mode === 'reading'
          ? reading?.getObjectByName('Reading_Head')
          : mode === 'supine'
            ? supine?.getObjectByName('Supine_Head')
            : walker?.getObjectByName('Head_1');
      if (part?.isMesh) {
        part.updateWorldMatrix(true, true);
        if (mode === 'walk') {
          walker.updateWorldMatrix(true, true);
          part.skeleton?.update();
        }
        const center = new THREE.Box3().setFromObject(part, true).getCenter(new THREE.Vector3());
        const offset =
          mode === 'reading'
            ? new THREE.Vector3(-3.8, 0.05, 0)
            : mode === 'supine'
              ? new THREE.Vector3(2.8, 3, 1.2)
              : new THREE.Vector3(0, 0.05, 3.8).applyAxisAngle(
                  new THREE.Vector3(0, 1, 0),
                  walkerRoot.rotation.y,
                );
        camera.position.copy(center).add(offset);
        controls.target.copy(center);
        camera.fov = 35;
        camera.updateProjectionMatrix();
      }
    }
    if (which === 'character' && mode === 'supine') {
      camera.position.set(20.2, 3.7, -8.5 + meta.supineOffset[2]);
      controls.target.set(16.13595, 1.25, -12.7 + meta.supineOffset[2]);
    }
    controls.update();
    session.save(true);
  }
  function setMode(next, { autonomous = false } = {}) {
    if (!autonomous) game?.life?.userIntent('pose-command');
    if (!['walk', 'reading', 'supine'].includes(next)) return;
    const request = ++poseRequestEpoch;
    if (mode === 'supine' && next !== 'supine' && game && !game.wakeReady) {
      return game.prepareWake().then((ok) => {
        if (ok === false || request !== poseRequestEpoch || mode !== 'supine') return false;
        return setMode(next, { autonomous: true });
      });
    }
    if (next === 'supine' && game?.wakePending) game.cancelWake(true);
    if (next !== 'walk' && !posesReady) {
      const ownerEpoch = game?.life?.epoch;
      clearInput();
      game?.navigator.cancel();
      if (game) {
        game.posePending = { kind: next, ownerEpoch };
        game.travelKind = next;
        game.toast(
          next === 'reading' ? '正在准备阅读，请稍等片刻…' : '正在准备小睡，请稍等片刻…',
          30,
        );
      }
      return ensurePoses()
        .then(() => {
          if (request !== poseRequestEpoch || (game && ownerEpoch !== game.life.epoch))
            return false;
          return setMode(next, { autonomous: true });
        })
        .catch((e) => {
          if (request === poseRequestEpoch) game?.toast('姿势暂未准备好，可以再次点击家具重试');
          return false;
        })
        .finally(() => {
          if (request === poseRequestEpoch || posesReady) {
            if (game) game.posePending = null;
          }
        });
    }
    if (game) game.posePending = null;
    const previous = mode;
    game?.cancelCameraMotion();
    clearInput();
    mode = next;
    updateChair();
    updateHead();
    updateBedding();
    tailToggle.disabled = mode !== 'reading' || tailBusy;
    rootFixToggle.disabled = mode !== 'reading' || !standingTailActive || tailBusy;
    contactFixToggle.disabled =
      mode !== 'reading' || !standingTailActive || !rootFixToggle.checked || tailBusy;
    walkerRoot.visible = next === 'walk';
    if (reading) reading.visible = next === 'reading';
    if (lying) lying.visible = next === 'lying';
    if (supine) supine.visible = next === 'supine';
    for (const b of document.querySelectorAll('[data-mode]'))
      b.classList.toggle('active', b.dataset.mode === next);
    updateStatus();
    game?.onModeChange(next, previous);
    session.save(true);
    return true;
  }
  function reset() {
    if (!meta) return;
    const leave = setMode('walk'),
      apply = () => {
        motor.reset();
        motor.x = meta.spawn[0];
        motor.z = meta.spawn[2];
        walkerRoot.position.set(motor.x, 0, motor.z);
        walkerRoot.rotation.y = 0;
        view('overview');
      };
    if (leave?.then)
      return leave.then((ok) => {
        if (ok) apply();
      });
    apply();
  }
  function updateStatus() {
    const text =
      mode === 'reading'
        ? '坐姿阅读 · 安静读一会儿书'
        : mode === 'supine'
          ? '仰躺休息 · 享受窗外的天气'
          : motor.moving
            ? '正在小屋里散步'
            : '站立休息 · 点击画面后可自由走动';
    if (text !== lastStatus) {
      $('#status').textContent = text;
      lastStatus = text;
    }
  }
  function editable(t) {
    return (
      t instanceof Element &&
      !!t.closest(
        'input,select,textarea,[contenteditable],#music-panel:not([hidden]),#expression-wheel:not([hidden])',
      )
    );
  }
  addEventListener('keydown', (e) => {
    if (
      !meta ||
      !window.roomGameReady ||
      document.body.classList.contains('is-booting') ||
      document.querySelector('dialog[open]') ||
      editable(e.target) ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return;
    if (e.code === 'KeyR') {
      e.preventDefault();
      reset();
      return;
    }
    if (mode === 'walk' && MOVEMENT_CODES.has(e.code)) {
      e.preventDefault();
      keys.add(e.code);
    }
  });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (MOVEMENT_CODES.has(e.code) && !editable(e.target)) e.preventDefault();
  });
  addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearInput();
    frameLoop.reset();
  });
  document.addEventListener('focusin', (e) => {
    if (editable(e.target)) clearInput();
  });
  renderer.domElement.addEventListener('pointerdown', () =>
    renderer.domElement.focus({ preventScroll: true }),
  );
  for (const b of document.querySelectorAll('[data-mode]'))
    b.addEventListener('click', () => setMode(b.dataset.mode));
  for (const b of document.querySelectorAll('[data-view]'))
    b.addEventListener('click', () => view(b.dataset.view));
  $('#colliders').addEventListener('change', (e) => {
    boxes.visible = e.target.checked;
  });
  boxes.visible = false;
  function materialShadows(root, isAvatar = false) {
    root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = !isAvatar;
        o.frustumCulled = isAvatar ? false : true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (m.name.includes('Twilight city')) {
            o.material = new THREE.MeshBasicMaterial({
              name: 'Window city environment',
              map: m.map,
              toneMapped: false,
            });
            o.castShadow = false;
            features.registerWindow(o);
          }
          if (m.name.includes('Plant')) m.side = THREE.DoubleSide;
        }
      }
    });
  }
  async function ensurePoses() {
    if (posesReady) return true;
    if (posePromise) return posePromise;
    clearTimeout(warmupTimer);
    loadingState.posesLoading = true;
    loadingState.posesError = '';
    posePromise = (async () => {
      if (meta.pose_assets_ready) {
        const response = await fetch(assets.data.poses);
        if (!response.ok) throw new Error('姿势布局加载失败');
        layout = await response.json();
        const [gltf, flat] = await Promise.all([
          service.load(assets.models.reading),
          service.load(assets.models.supine),
        ]);
        supine = flat.scene.getObjectByName('Pose_Supine');
        supinePillow = flat.scene.getObjectByName('Supine_Pillow');
        if (!supine || !supinePillow) throw new Error('缺少平躺测试资源');
        scene.add(flat.scene);
        const bedOffset = new THREE.Vector3(...meta.supineOffset);
        supine.position.add(bedOffset);
        supinePillow.position.add(bedOffset);
        supine.visible = false;
        supinePillow.visible = false;
        materialShadows(supine, true);
        materialShadows(supinePillow, false);
        reading = gltf.scene.getObjectByName('Pose_Reading');
        if (!reading) throw new Error('缺少读书或侧躺姿势');
        scene.add(gltf.scene);
        reading.position.set(...layout.reading.anchor);
        reading.rotation.y = layout.reading.yaw;
        reading.visible = false;
        materialShadows(gltf.scene, true);
        features.registerAvatar(reading);
        features.registerAvatar(supine);
        readingBody = reading.getObjectByName('Reading_Body_Tail');
        originalReadingGeometry = readingBody.geometry;
        try {
          if (tailToggle.checked) await setStandingTail(true, { reportError: false });
        } catch (e) {
          gltf.scene.removeFromParent();
          flat.scene.removeFromParent();
          reading = null;
          supine = null;
          supinePillow = null;
          throw e;
        }
        posesReady = true;
        for (const b of document.querySelectorAll('[data-mode]')) b.disabled = false;
        window.roomPoseReady = true;
      }
      loadingState.completeMs = performance.now();
      return true;
    })()
      .catch((e) => {
        loadingState.posesError = e.message;
        posePromise = null;
        throw e;
      })
      .finally(() => {
        loadingState.posesLoading = false;
      });
    return posePromise;
  }
  function warmPoses() {
    if (document.hidden || posesReady) return;
    const run = () => {
      if (!document.hidden) ensurePoses().catch(() => {});
    };
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 1500 });
    else run();
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && window.roomGameReady && !posesReady)
      warmupTimer = setTimeout(warmPoses, 2000);
  });
  async function load() {
    try {
      meta = await (await fetch(assets.data.room)).json();
      const [environment, avatar] = await Promise.all([
        service.load(assets.models.room).then((asset) => {
          window.roomBoot?.mark('room');
          return asset;
        }),
        service.load(assets.models.walk).then((asset) => {
          window.roomBoot?.mark('avatar');
          return asset;
        }),
      ]);
      room = environment.scene;
      walker = avatar.scene;
      scene.add(room);
      walkerRoot.add(walker);
      materialShadows(room);
      materialShadows(walker, true);
      features.registerAvatar(walker);
      mixer = new THREE.AnimationMixer(walker);
      walkAction = mixer.clipAction(avatar.animations.find((a) => a.name === 'Walk_Test'));
      standAction = mixer.clipAction(avatar.animations.find((a) => a.name === 'Stand_Reference'));
      action('stand', false);
      for (const b of meta.colliders) {
        const w = b.max[0] - b.min[0],
          d = b.max[1] - b.min[1];
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(w, 0.05, d),
          new THREE.MeshBasicMaterial({
            color: 0xae8dc5,
            transparent: true,
            opacity: 0.22,
            depthWrite: false,
          }),
        );
        mesh.position.set((b.min[0] + b.max[0]) / 2, 0.08, (b.min[1] + b.max[1]) / 2);
        boxes.add(mesh);
      }
      const deskGlow = new THREE.PointLight(0xffcf95, 7, 6, 2);
      deskGlow.position.set(
        ...(meta.lamps?.desk || [0.48 * meta.H, 0.31 * meta.H + 0.4, -2.99 * meta.H]),
      );
      scene.add(deskGlow);
      const bedGlow = new THREE.PointLight(0xffd5ab, 5, 5, 2);
      bedGlow.position.set(...(meta.lamps?.bed || [4.85 * meta.H, 1.3, -2.18 * meta.H]));
      scene.add(bedGlow);
      features.registerLamps(deskGlow, bedGlow);
      reset();
      loadingCopy('正在准备画面…');

      await features.initialize();
      game = new RoomGame({
        scene,
        renderer,
        camera,
        controls,
        room,
        meta,
        motor,
        walkerRoot,
        keys,
        features,
        clearInput,
        setMode,
        setView: view,
        getMode: () => mode,
        getActors: () => ({ walk: walkerRoot, reading, supine }),
      });
      window.roomGameAPI = {
        getState: () => game.getState(),
        openExpressions: () => game.openExpressions(),
        interact: (kind) => game.interact(kind),
        goTo: (x, z) => game.go({ x, z }),
        pick: (x, y) => game.hit(x, y)?.kind || null,
        projectPoint: (point) => game.project(new THREE.Vector3(...point)),
        getAnchor: () => game.project(game.actorAnchor()),
        music: game.music,
        autonomy: game.life,
      };
      const query = new URLSearchParams(location.search),
        requestedPose = query.get('pose'),
        requestedView = query.get('view');
      if (['reading', 'supine'].includes(requestedPose)) {
        await ensurePoses();
        setMode(requestedPose);
      }
      if (
        [
          'hips',
          'curve',
          'tailroot',
          'tailcontact',
          'reading',
          'bed',
          'sofa',
          'overview',
          'recordplayer',
          'posters',
          'character',
          'supine_top',
          'supine_side',
          'face',
          'window',
          'book',
        ].includes(requestedView)
      )
        view(requestedView);
      await game.initialize({ deferReady: true });
      await session.restore({
        meta,
        motor,
        walkerRoot,
        camera,
        controls,
        setMode,
        setView: view,
        ensurePoses,
        query,
      });
      await renderer.compileAsync(scene, camera);
      renderer.render(scene, camera);
      window.roomViewerReady = true;
      frameLoop.reset();
      loadingState.stage = 'interactive';
      loadingState.firstInteractiveMs = performance.now();
      game.setReady();
      warmupTimer = setTimeout(warmPoses, 4000);
    } catch (e) {
      loadingState.stage = 'error';
      window.roomViewerErrors.push(String(e));
      window.roomBootError = '小屋暂时没能打开。请检查网络，再试一次。';
      window.roomBoot?.fail(window.roomBootError);
      $('#error').textContent = '';
      $('#retry-loading').hidden = false;
      console.error(e);
    }
  }
  window.roomViewerAPI = {
    saveLocalState: () => session.save(true),
    sampleFurnitureBounds(name) {
      const o = room?.getObjectByName(name);
      if (!o) return null;
      o.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(o, true);
      return { min: b.min.toArray(), max: b.max.toArray() };
    },
    setStandingTail,
    setMode,
    setView: view,
    reset,
    getState: () => ({
      locomotion: {
        clip: currentAction?.getClip()?.name,
        time: currentAction?.time,
        walkWeight: walkAction?.getEffectiveWeight(),
        standWeight: standAction?.getEffectiveWeight(),
      },
      loading: { ...loadingState, ...service.getState() },
      movementVersion: MOVEMENT_VERSION,
      speed: motor.speed,
      supinePillowVisible: supinePillow?.visible,
      pillowNormalVisible: room?.getObjectByName('Room_bed_pillow')?.visible,
      pillowCompressedVisible: room?.getObjectByName('Room_bed_pillow_compressed')?.visible,
      standingTail: standingTailActive,
      rootFix: rootFixToggle.checked,
      contactFix: contactFixToggle.checked,
      headVisible: reading?.getObjectByName('Reading_Head')?.visible,
      tailBusy,
      chairVisible: room?.getObjectByName('Room_chair')?.visible,
      mode,
      posesReady,
      motion,
      x: motor.x,
      z: motor.z,
      yaw: motor.yaw,
      keys: [...keys],
      meta,
      camera: camera.position.toArray(),
      target: controls.target.toArray(),
      cameraFov: camera.fov,
      cameraZoom: camera.zoom,
      cameraQuaternion: camera.quaternion.toArray(),
    }),
    samplePoseBounds() {
      const root =
        mode === 'reading'
          ? reading
          : mode === 'lying'
            ? lying
            : mode === 'supine'
              ? supine
              : walkerRoot;
      root.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(root, true);
      return { min: b.min.toArray(), max: b.max.toArray() };
    },
  };
  const frameLoop = createFrameLoop(renderer, (dt) => {
    if (meta && mixer) {
      if (mode === 'walk') {
        camera.getWorldDirection(cameraForward);
        const old = { x: motor.x, z: motor.z, yaw: motor.yaw };
        if (game?.navigator.active && !keys.size) game.navigator.update(motor, dt);
        else advanceMovement(motor, dt, keys, cameraForward, meta);
        let ground = 0;
        const rx = (motor.x - 2.6 * meta.H) / (1.2 * meta.H),
          rz = (-motor.z - 2.12 * meta.H) / (0.95 * meta.H);
        if (rx * rx + rz * rz < 1) ground = 0.027;
        walkerRoot.position.set(motor.x, ground, motor.z);
        walkerRoot.rotation.y = motor.yaw;
        if ($('#follow').checked) {
          const delta = new THREE.Vector3(motor.x - old.x, 0, motor.z - old.z);
          camera.position.add(delta);
          controls.target.add(delta);
        }
        action(motor.moving ? 'walk' : 'stand');
        mixer.update(dt);
      }
      updateStatus();
      if (room) {
        for (const name of ['left', 'right', 'back']) {
          const wall = room.getObjectByName('Room_wall_' + name);
          if (wall)
            wall.visible =
              name === 'left'
                ? camera.position.x > 0
                : name === 'right'
                  ? camera.position.x < meta.width
                  : camera.position.z > -meta.depth;
        }
      }
    }
    controls.update();
    game?.update(dt);
    features.update(dt);
    session.save();
    renderer.render(scene, camera);
  });
  frameLoop.start();
  addEventListener('beforeunload', () => {
    clearTimeout(warmupTimer);
    frameLoop.stop();
    clearInput();
    game?.dispose();
    features.dispose();
    service.dispose();
  });
  load();
}
