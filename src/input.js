// Unified Keyboard, Mouse Analog Steer, Touch, and Gamepad API controller

export class InputController {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.keys = new Set();

    // Mouse / touch steering state
    this.mouseFollowAlways = false;
    this.pointerDown = false;
    this.pointerClientX = window.innerWidth * 0.5;
    this.pointerClientY = window.innerHeight * 0.5;
    this.hasPointerMoved = false;

    // Gamepad edge-triggered buttons
    this.prevPadStart = false;
    this.prevPadA = false;

    this.bindEvents();
  }

  bindEvents() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }
      this.keys.add(code);

      if (e.repeat) return;
      if (this.callbacks.onKeyAction) {
        this.callbacks.onKeyAction(code);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.pointerDown = false;
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.tagName !== 'CANVAS') return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointerDown = true;
      this.pointerClientX = e.clientX;
      this.pointerClientY = e.clientY;
      this.hasPointerMoved = true;
    });

    window.addEventListener('pointermove', (e) => {
      this.pointerClientX = e.clientX;
      this.pointerClientY = e.clientY;
      this.hasPointerMoved = true;
    });

    window.addEventListener('pointerup', () => {
      this.pointerDown = false;
    });

    window.addEventListener('pointercancel', () => {
      this.pointerDown = false;
    });
  }

  setMouseFollowAlways(enabled) {
    this.mouseFollowAlways = enabled;
  }

  isMouseSteeringActive() {
    return this.pointerDown || (this.mouseFollowAlways && this.hasPointerMoved);
  }

  getMouseTarget(renderer) {
    if (!this.isMouseSteeringActive()) return null;
    const pt = renderer.screenToArena(this.pointerClientX, this.pointerClientY);
    return { active: true, x: pt.x, y: pt.y };
  }

  pollGamepadActions() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad) continue;
      const aPressed = Boolean(pad.buttons[0]?.pressed);
      const startPressed = Boolean(pad.buttons[9]?.pressed);

      if (aPressed && !this.prevPadA && this.callbacks.onGamepadConfirm) {
        this.callbacks.onGamepadConfirm();
      }
      if (startPressed && !this.prevPadStart && this.callbacks.onGamepadPause) {
        this.callbacks.onGamepadPause();
      }

      this.prevPadA = aPressed;
      this.prevPadStart = startPressed;
      break;
    }
  }

  getMoveVector(player, renderer) {
    // 1. Keyboard WASD / Arrow keys (highest precision priority if pressed)
    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky += 1;

    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      return { x: kx / len, y: ky / len };
    }

    // 2. Gamepad Left Stick (full 360° analog)
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad) continue;
      const ax = pad.axes[0] || 0;
      const ay = pad.axes[1] || 0;
      const mag = Math.hypot(ax, ay);
      if (mag > 0.14) {
        const scaled = Math.min(1, (mag - 0.14) / 0.86);
        return { x: (ax / mag) * scaled, y: (ay / mag) * scaled };
      }
      break;
    }

    // 3. Mouse / Touch Analog Steering (when dragging or Mouse-Follow toggled)
    if (this.isMouseSteeringActive() && player) {
      const target = renderer.screenToArena(this.pointerClientX, this.pointerClientY);
      const dx = target.x - player.x;
      const dy = target.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 12) {
        const strength = Math.min(1, (dist - 12) / 96);
        return { x: (dx / dist) * strength, y: (dy / dist) * strength };
      }
    }

    return { x: 0, y: 0 };
  }
}
