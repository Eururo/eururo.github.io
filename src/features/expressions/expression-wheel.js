import { assets } from '../../shared/asset-urls.js';
import { EXPRESSIONS } from './expressions.js';
function icon(id) {
  const image = document.createElement('img');
  image.src = assets.images.emotions[id];
  image.alt = '';
  image.setAttribute('aria-hidden', 'true');
  image.width = 48;
  image.height = 48;
  image.decoding = 'async';
  image.draggable = false;
  return image;
}
export class EmotionWheel {
  constructor({ onSelect, onClose = () => {} }) {
    this.element = document.querySelector('#expression-wheel');
    this.opened = false;
    this.onClose = onClose;
    this.buttons = [];
    Object.entries(EXPRESSIONS).forEach(([id, label], index) => {
      const button = document.createElement('button');
      button.className = 'emotion-choice';
      button.type = 'button';
      button.dataset.expression = id;
      button.setAttribute('aria-label', label);
      button.setAttribute('role', 'menuitemradio');
      const caption = document.createElement('span');
      caption.textContent = label;
      button.append(icon(id), caption);
      const angle = -Math.PI / 2 + (index * Math.PI * 2) / 5;
      button.style.setProperty('--ex', `${Math.cos(angle) * 89}px`);
      button.style.setProperty('--ey', `${Math.sin(angle) * 82}px`);
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await onSelect(id);
          this.close();
        } catch (e) {
          document.querySelector('#interaction-message').textContent = e.message;
        } finally {
          button.disabled = false;
        }
      });
      this.element.append(button);
      this.buttons.push(button);
    });
    const close = document.createElement('button');
    close.className = 'emotion-center';
    close.type = 'button';
    close.textContent = '收起';
    close.setAttribute('aria-label', '收起表情菜单');
    close.addEventListener('click', () => this.close());
    this.element.append(close);
    this.element.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
      if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        const i = this.buttons.indexOf(document.activeElement),
          d = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1;
        this.buttons[(Math.max(0, i) + d + 5) % 5].focus();
      }
    });
  }
  open(current) {
    this.opened = true;
    this.element.hidden = false;
    this.element.classList.add('open');
    this.setCurrent(current);
    this.buttons.find((b) => b.dataset.expression === current)?.focus({ preventScroll: true });
  }
  close() {
    if (!this.opened) return;
    this.opened = false;
    this.element.hidden = true;
    this.element.classList.remove('open');
    this.onClose();
  }
  setCurrent(id) {
    for (const button of this.buttons) {
      const active = button.dataset.expression === id;
      button.classList.toggle('selected', active);
      button.setAttribute('aria-checked', String(active));
    }
  }
  position(x, y) {
    this.element.style.left = `${Math.max(135, Math.min(innerWidth - 135, x))}px`;
    this.element.style.top = `${Math.max(125, Math.min(innerHeight - 135, y))}px`;
  }
}
