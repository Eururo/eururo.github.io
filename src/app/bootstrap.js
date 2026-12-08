import { startGame } from './game.js';
import { GAME_VERSION } from '../shared/config.js';
export function bootstrap() {
  document.documentElement.dataset.gameVersion = GAME_VERSION;
  startGame();
}
