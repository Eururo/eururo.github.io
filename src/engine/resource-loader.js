import { assets } from '../shared/asset-urls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export function createSquirrelLoader(renderer) {
  const ktx2 = new KTX2Loader().setWorkerLimit(2).detectSupport(renderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  // One decoder and one texture per URL for all avatar poses and expressions.
  const textures = new Map(),
    originalLoad = ktx2.load.bind(ktx2);
  let hits = 0;
  ktx2.load = (url, onLoad, onProgress, onError) => {
    const key = new URL(url, location.href).href;
    if (textures.has(key)) hits++;
    else
      textures.set(
        key,
        new Promise((resolve, reject) => originalLoad(key, resolve, onProgress, reject))
          .then((texture) => {
            texture.addEventListener('dispose', () => textures.delete(key));
            return texture;
          })
          .catch((error) => {
            textures.delete(key);
            throw error;
          }),
      );
    textures.get(key).then(onLoad, onError);
  };
  return {
    textureLoader: ktx2,
    getState: () => ({ sharedTextures: textures.size, textureCacheHits: hits }),
    load: (url = assets.models.walk) => loader.loadAsync(url),
    dispose() {
      ktx2.dispose();
      textures.clear();
    },
  };
}
