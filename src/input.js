// Unified Keyboard, Mouse Analog Steer, Touch, and Gamepad API controller

export class InputController {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.keys = new Set();

    // Mouse steering state
    this.mouseFollowAlways = false;
    this.pointerDown = false;
    this.pointerClientX = window.innerWidth * 0.5;
    this.pointerClientY = window.innerHeight * 0.5;
    this.hasPointerMoved = false;

    // Fixed virtual analog joystick state (touch)
    this.touchPointerId = null;
    this.touchOriginX = 0;
    this.touchOriginY = 0;
    this.touchKnobX = 0;
    this.touchKnobY = 0;
    this.touchVecX = 0;
    this.touchVecY = 0;
    this.touchMag = 0;
    this.joystickMaxRadius = 82;
    this.joystickFullSpeedRadius = 57;
    this.joystickDeadzone = 6;
    this.joystickGrabRadius = 230;

    // Gamepad edge-triggered buttons
    this.prevPadStart = false;
    this.prevPadA = false;

    this.bindEvents();
  }

  syncJoystickMetrics() {
    if (!this.callbacks.getJoystickRadius) return;
    const radius = this.callbacks.getJoystickRadius();
    if (!Number.isFinite(radius) || radius < 30) return;
    this.joystickMaxRadius = radius;
    // Reach 100% speed at 70% of the visual ring so screen edges/bezels never block full speed.
    this.joystickFullSpeedRadius = Math.max(24, Math.round(radius * 0.7));
    this.joystickDeadzone = Math.max(4, Math.round(radius * 0.07));
    this.joystickGrabRadius = Math.max(150, Math.round(radius * 2.8));
  }

  getFixedJoystickOrigin() {
    if (this.callbacks.getJoystickOrigin) {
      const origin = this.callbacks.getJoystickOrigin();
      if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) {
        return origin;
      }
    }
    const edgeOffset = this.joystickMaxRadius + 28;
    return {
      x: window.innerWidth - edgeOffset,
      y: window.innerHeight - edgeOffset,
    };
  }

  emitJoystickState() {
    if (!this.callbacks.onTouchJoystickChange) return;
    this.callbacks.onTouchJoystickChange({
      active: this.touchPointerId !== null,
      knobX: this.touchKnobX,
      knobY: this.touchKnobY,
      magnitude: this.touchMag,
    });
  }

  resetTouch() {
    if (this.touchPointerId === null && this.touchMag === 0) return;
    this.touchPointerId = null;
    this.touchKnobX = 0;
    this.touchKnobY = 0;
    this.touchVecX = 0;
    this.touchVecY = 0;
    this.touchMag = 0;
    this.emitJoystickState();
  }

  updateTouchJoystick(clientX, clientY) {
    let dx = clientX - this.touchOriginX;
    let dy = clientY - this.touchOriginY;
    let dist = Math.hypot(dx, dy);

    // Fixed joystick visual: clamp knob strictly to outer ring without moving the base.
    if (dist > this.joystickMaxRadius) {
      const nx = dx / dist;
      const ny = dy / dist;
      dx = nx * this.joystickMaxRadius;
      dy = ny * this.joystickMaxRadius;
      dist = this.joystickMaxRadius;
    }

    this.touchKnobX = dx;
    this.touchKnobY = dy;

    if (dist > this.joystickDeadzone) {
      const span = Math.max(1, this.joystickFullSpeedRadius - this.joystickDeadzone);
      const raw = Math.min(1, (dist - this.joystickDeadzone) / span);
      // Balanced curve: smoother inner control without feeling sluggish (0.39 at half range).
      const scaled = 0.55 * raw + 0.45 * raw * raw;
      this.touchVecX = (dx / dist) * scaled;
      this.touchVecY = (dy / dist) * scaled;
      this.touchMag = scaled;
    } else {
      this.touchVecX = 0;
      this.touchVecY = 0;
      this.touchMag = 0;
    }

    this.emitJoystickState();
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
      this.resetTouch();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.keys.clear();
        this.pointerDown = false;
        this.resetTouch();
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.tagName !== 'CANVAS') return;

      if (e.pointerType === 'touch') {
        if (this.callbacks.canStartTouch && !this.callbacks.canStartTouch()) return;
        // Ignore secondary fingers while the joystick is already tracking one
        if (this.touchPointerId !== null) return;
        this.syncJoystickMetrics();
        const origin = this.getFixedJoystickOrigin();
        if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > this.joystickGrabRadius) {
          return;
        }
        e.preventDefault();
        this.touchPointerId = e.pointerId;
        // Keep origin locked to the fixed ring center so lifting and putting your thumb
        // back down in the same spot reproduces the exact same direction and speed.
        this.touchOriginX = origin.x;
        this.touchOriginY = origin.y;
        this.updateTouchJoystick(e.clientX, e.clientY);
        return;
      }

      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointerDown = true;
      this.pointerClientX = e.clientX;
      this.pointerClientY = e.clientY;
      this.hasPointerMoved = true;
    }, { passive: false });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.touchPointerId) {
          e.preventDefault();
          this.updateTouchJoystick(e.clientX, e.clientY);
        }
        return;
      }
      this.pointerClientX = e.clientX;
      this.pointerClientY = e.clientY;
      this.hasPointerMoved = true;
    }, { passive: false });

    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.touchPointerId) {
          this.resetTouch();
        }
        return;
      }
      this.pointerDown = false;
    });

    window.addEventListener('pointercancel', (e) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.touchPointerId) {
          this.resetTouch();
        }
        return;
      }
      this.pointerDown = false;
    });
  }

  setMouseFollowAlways(enabled) {
    this.mouseFollowAlways = enabled;
  }

  isTouchJoystickActive() {
    return this.touchPointerId !== null;
  }

  isMouseSteeringActive() {
    if (this.isTouchJoystickActive()) return false;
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

    // 3. Floating Virtual Analog Joystick (touch)
    if (this.isTouchJoystickActive()) {
      return { x: this.touchVecX, y: this.touchVecY };
    }

    // 4. Mouse Analog Steering (when dragging or Mouse-Follow toggled)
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
