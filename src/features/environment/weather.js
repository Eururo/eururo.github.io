import { assets } from '../../shared/asset-urls.js';
import * as THREE from 'three';
import { readPreference, writePreference } from '../persistence/preferences.js';
export const ENVIRONMENT_ASSET_VERSION = 'hills-v2';

export const ENVIRONMENTS = {
  day: {
    label: '白天',
    description: '晴空 · 轻风与鸟鸣',
    background: '#dce8ef',
    hemi: [0xfff5eb, 0x9ba6be, 2.05],
    key: [0xfff0db, 3.7],
    fill: [0xddeafa, 1.45],
    desk: 4,
    bed: 3,
    exposure: 1.16,
  },
  dusk: {
    label: '黄昏',
    description: '暖紫暮色 · 远处城市声',
    background: '#e9dcec',
    hemi: [0xffecdf, 0x9692b8, 1.8],
    key: [0xffdec4, 3.2],
    fill: [0xe8d8ff, 1.4],
    desk: 7,
    bed: 5,
    exposure: 1.2,
  },
  night: {
    label: '夜晚',
    description: '月色与灯火 · 轻柔夜间声',
    background: '#393449',
    hemi: [0xbac3e6, 0x796981, 0.95],
    key: [0xd7d7f7, 1.35],
    fill: [0x8caae5, 0.65],
    desk: 16,
    bed: 14,
    exposure: 1.14,
  },
  rain: {
    label: '雨天',
    description: '阴天细雨 · 连续雨声',
    background: '#c8d1df',
    hemi: [0xdce7f4, 0x969fb6, 1.5],
    key: [0xd7e4f3, 2.0],
    fill: [0xc3d5ee, 1.1],
    desk: 10,
    bed: 8,
    exposure: 1.16,
  },
  snow: {
    label: '雪天',
    description: '积雪与飘雪 · 安静风声',
    background: '#dae1ee',
    hemi: [0xe8f0ff, 0x9da7c2, 1.8],
    key: [0xe5edff, 2.75],
    fill: [0xd7e6ff, 1.4],
    desk: 10,
    bed: 8,
    exposure: 1.18,
  },
};

const left = 3.75864346 + 0.035,
  right = 15.1219867 - 0.035,
  bottom = 1.2237445 + 0.025,
  top = 6.992826 - 0.025;
function makeParticles(kind) {
  const count = kind === 'rain' ? 190 : 145,
    isRain = kind === 'rain',
    vertices = isRain ? count * 2 : count;
  const seeds = new Float32Array(vertices * 3),
    ends = new Float32Array(vertices);
  let seed = 12345;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const values = [rand(), rand(), rand()];
    for (let j = 0; j < (isRain ? 2 : 1); j++) {
      const index = i * (isRain ? 2 : 1) + j;
      seeds.set(values, index * 3);
      ends[index] = j;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  geometry.setAttribute('end', new THREE.BufferAttribute(ends, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    uniforms: { time: { value: 0 }, alpha: { value: 0 }, pixelRatio: { value: 1 } },
    vertexShader: `uniform float time;uniform float pixelRatio;attribute float end;varying float vOpacity;varying float vY;
  void main(){
   float y=fract(position.y-time*${isRain ? '(.37+position.z*.23)' : '(.026+position.z*.025)'});
   float x=fract(position.x+${isRain ? 'y*.016' : 'sin(time*.43+position.y*18.)*.012'});
   y-=end*.028;vY=y;vOpacity=${isRain ? '(.23+position.z*.30)' : '(.38+position.z*.49)'};
   vec3 world=vec3(mix(${left},${right},x),mix(${bottom},${top},y),-16.174-position.z*.028);
   gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
   gl_PointSize=(2.0+position.z*3.1)*pixelRatio;
  }`,
    fragmentShader: `uniform float alpha;varying float vOpacity;varying float vY;
  void main(){if(vY<0.||vY>1.)discard;
   ${isRain ? 'float edge=1.;' : 'float d=length(gl_PointCoord-.5);if(d>.5)discard;float edge=1.-smoothstep(.25,.5,d);'}
   gl_FragColor=vec4(${isRain ? '.79,.88,.97' : '.98,.98,1.'},vOpacity*edge*alpha);
  }`,
  });
  const object = isRain
    ? new THREE.LineSegments(geometry, material)
    : new THREE.Points(geometry, material);
  object.frustumCulled = false;
  object.renderOrder = 3;
  object.name = `Window_${kind}_particles`;
  return { object, material, count };
}

export class WindowEnvironments {
  constructor({ scene, renderer, hemi, key, fill, audio, onChange = () => {} }) {
    Object.assign(this, { scene, renderer, hemi, key, fill, audio, onChange });
    this.current = 'dusk';
    this.requested = 'dusk';
    this.pending = false;
    this.ticket = 0;
    this.colorAdjustments = { brightness: 1, warmth: 0, tint: '#b7a0c9', strength: 0 };
    try {
      const stored = JSON.parse(localStorage.getItem('little-room-colors-v2') || 'null');
      if (stored) this.setColorAdjustments(stored, false);
    } catch {}
    this.windows = [];
    this.desk = null;
    this.bed = null;
    this.texture = null;
    this.elapsed = 0;
    this.lastError = '';
    this.rain = makeParticles('rain');
    this.snow = makeParticles('snow');
    this.fx = new THREE.Group();
    this.fx.name = 'Window_weather_only';
    this.fx.add(this.rain.object, this.snow.object);
    scene.add(this.fx);
    const saved = readPreference('little-room-weather-v22'),
      requested = new URLSearchParams(location.search).get('environment');
    const initial = Object.hasOwn(ENVIRONMENTS, requested)
      ? requested
      : Object.hasOwn(ENVIRONMENTS, saved?.id)
        ? saved.id
        : 'dusk';
    this.initialLoad = this.set(initial);
    this.initialLoad.catch(() => {});
  }
  registerWindow(mesh) {
    this.windows.push({ mesh, original: mesh.material.map });
    // Never show the obsolete hill embedded in the archived room GLB.
    mesh.visible = !!this.texture;
    if (this.texture) mesh.material.map = this.texture;
  }
  registerLamps(desk, bed) {
    this.desk = desk;
    this.bed = bed;
  }
  setColorAdjustments(value, persist = true) {
    const c = this.colorAdjustments,
      number = (v, fallback, min, max) =>
        Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback;
    this.colorAdjustments = {
      brightness: number(value.brightness, c.brightness, 0.6, 1.4),
      warmth: number(value.warmth, c.warmth, -0.5, 0.5),
      strength: number(value.strength, c.strength, 0, 0.6),
      tint: /^#[\da-f]{6}$/i.test(value.tint || '') ? value.tint : c.tint,
    };
    if (persist)
      try {
        localStorage.setItem('little-room-colors-v2', JSON.stringify(this.colorAdjustments));
      } catch {}
    return { ...this.colorAdjustments };
  }
  resetColors() {
    return this.setColorAdjustments({ brightness: 1, warmth: 0, tint: '#b7a0c9', strength: 0 });
  }
  async set(id) {
    if (!Object.hasOwn(ENVIRONMENTS, id)) throw new Error('未知窗外场景');
    const ticket = ++this.ticket;
    this.requested = id;
    this.pending = true;
    this.lastError = '';
    this.onChange(this.getState());
    let texture = null;
    try {
      {
        texture = await new THREE.TextureLoader().loadAsync(assets.environments[id]);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.flipY = false;
        texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
        texture.name = `Window ${id} ${ENVIRONMENT_ASSET_VERSION}`;
      }
      if (ticket !== this.ticket) {
        texture?.dispose();
        return false;
      }
      const old = this.texture;
      this.texture = texture;
      for (const { mesh } of this.windows) {
        mesh.material.map = texture;
        mesh.material.needsUpdate = true;
        mesh.visible = true;
      }
      old?.dispose();
      this.current = id;
      writePreference('little-room-weather-v22', { id });
      // Audio failure is reported independently; it must not undo a loaded visual scene.
      this.audio.setEnvironment(id).catch((e) => {
        this.lastError = e.message;
        this.onChange(this.getState());
      });
      return true;
    } catch (e) {
      texture?.dispose();
      this.lastError = e.message;
      throw e;
    } finally {
      if (ticket === this.ticket) {
        this.pending = false;
        this.onChange(this.getState());
      }
    }
  }
  update(dt) {
    this.elapsed += dt;
    const p = ENVIRONMENTS[this.current],
      f = 1 - Math.exp(-dt * 4),
      adjust = this.colorAdjustments;
    const tint = new THREE.Color(adjust.tint),
      temperature = new THREE.Color(adjust.warmth >= 0 ? 0xffc896 : 0x91b9ff),
      tone = (v) =>
        new THREE.Color(v)
          .lerp(temperature, Math.abs(adjust.warmth) * 0.55)
          .lerp(tint, adjust.strength * 0.45),
      color = (c, v) => c.lerp(tone(v), f);
    color(this.scene.background, p.background);
    color(this.hemi.color, p.hemi[0]);
    color(this.hemi.groundColor, p.hemi[1]);
    this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, p.hemi[2], f);
    color(this.key.color, p.key[0]);
    this.key.intensity = THREE.MathUtils.lerp(this.key.intensity, p.key[1], f);
    color(this.fill.color, p.fill[0]);
    this.fill.intensity = THREE.MathUtils.lerp(this.fill.intensity, p.fill[1], f);
    if (this.desk) this.desk.intensity = THREE.MathUtils.lerp(this.desk.intensity, p.desk, f);
    if (this.bed) this.bed.intensity = THREE.MathUtils.lerp(this.bed.intensity, p.bed, f);
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(
      this.renderer.toneMappingExposure,
      p.exposure * adjust.brightness,
      f,
    );
    for (const { mesh } of this.windows)
      mesh.material.color.lerp(
        new THREE.Color(0xffffff)
          .lerp(temperature, Math.abs(adjust.warmth) * 0.22)
          .lerp(tint, adjust.strength * 0.26)
          .multiplyScalar(adjust.brightness),
        f,
      );
    let visible = this.windows.length > 0;
    if (visible) {
      let node = this.windows[0].mesh;
      while (node) {
        visible &&= node.visible;
        node = node.parent;
      }
    }
    this.fx.visible = visible;
    for (const [id, fx] of [
      ['rain', this.rain],
      ['snow', this.snow],
    ]) {
      const u = fx.material.uniforms;
      u.time.value = this.elapsed;
      u.pixelRatio.value = this.renderer.getPixelRatio();
      u.alpha.value = THREE.MathUtils.lerp(u.alpha.value, this.current === id ? 1 : 0, f);
      fx.object.visible = u.alpha.value > 0.003;
    }
  }
  getState() {
    return {
      current: this.current,
      label: ENVIRONMENTS[this.current].label,
      requested: this.requested,
      pending: this.pending,
      assetVersion: ENVIRONMENT_ASSET_VERSION,
      textures: this.windows.map(
        ({ mesh }) => mesh.material.map?.image?.currentSrc || mesh.material.map?.image?.src || null,
      ),
      colors: { ...this.colorAdjustments },
      windowCount: this.windows.length,
      gpuVariantCount: this.texture ? 1 : 0,
      rainParticles: this.rain.object.visible ? this.rain.count : 0,
      snowParticles: this.snow.object.visible ? this.snow.count : 0,
      effectsOutsideOnly: true,
      error: this.lastError,
      lighting: {
        key: this.key.intensity,
        hemisphere: this.hemi.intensity,
        desk: this.desk?.intensity,
        bed: this.bed?.intensity,
      },
    };
  }
  dispose() {
    this.ticket++;
    for (const { mesh, original } of this.windows) mesh.material.map = original;
    this.texture?.dispose();
    for (const fx of [this.rain, this.snow]) {
      fx.object.geometry.dispose();
      fx.material.dispose();
    }
    this.fx.removeFromParent();
  }
}
