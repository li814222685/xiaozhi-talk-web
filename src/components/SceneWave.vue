<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";

const props = defineProps({
  speaking: { type: Boolean, default: false },
});

const canvas = ref<HTMLCanvasElement | null>(null);
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
let context: CanvasRenderingContext2D | null = null;
let width = 0;
let height = 0;
let frame = 0;
let last = -100;
let scale = 1;
let opacity = 0.32;
let targetScale = 1;
let targetOpacity = 0.32;
let dotSprites: HTMLCanvasElement[] = [];

function createDotSprite(color: string): HTMLCanvasElement {
  const sprite = document.createElement("canvas");
  sprite.width = 32;
  sprite.height = 32;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;
  const glow = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  glow.addColorStop(0, color);
  glow.addColorStop(0.18, color);
  glow.addColorStop(0.45, `${color}99`);
  glow.addColorStop(1, `${color}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 32, 32);
  return sprite;
}

watch(
  () => props.speaking,
  (speaking) => {
    targetScale = speaking ? 1.28 : 1;
    targetOpacity = speaking ? 0.48 : 0.32;
    sync();
  },
  { immediate: true }
);

function draw(time: number): void {
  const target = canvas.value;
  if (!target || !context) return;
  const ctx = context;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.save();
  ctx.setTransform(target.width / width, 0, 0, target.height / height, 0, 0);
  ctx.translate(width / 2, height * 0.46);
  scale += (targetScale - scale) * 0.08;
  opacity += (targetOpacity - opacity) * 0.08;
  ctx.globalCompositeOperation = "screen";
  const span = Math.max(width, height * 0.88) * scale;
  const speed = props.speaking ? 1.75 : 0.22;
  const amplitude = props.speaking ? 1 : 0.24;
  const ringStep = 0.006;
  const ringSpan = 94 * ringStep;
  const travel = (time * (props.speaking ? 0.09 : 0.012)) % ringSpan;
  for (let i = 0; i < 94; i += 1) {
    const ring = (i * ringStep + travel) % ringSpan;
    const r = 0.085 + ring;
    const edgeFade = Math.max(0, Math.min(1, ring / 0.025, (ringSpan - ring) / 0.06));
    const phase = r * 44 - time * speed;
    const count = Math.floor(r * 1100);
    for (let j = 0; j < count; j += 1) {
      const a = ((j + i * 0.618) * Math.PI * 2) / count;
      const z = Math.sin(a);
      const x = r * Math.cos(a);
      const wave = Math.sin(phase + Math.sin(3 * a + time * speed * 0.23) + x * 3);
      const crest = Math.pow((wave + 1) / 2, 4);
      const depth = 1 / (1 - r * z * 0.8);
      const y = r * z * 0.36 - amplitude * (0.046 * wave * r + 0.026 * Math.sin(a * 4 + phase * 0.6) * r);
      const size = (1 + crest * 1.1) * depth * Math.min(1.7, Math.max(1, span / 1050 + 0.3)) * 1.25;
      const screenX = x * span * depth;
      const screenY = y * height * depth;
      const colorIndex = Math.max(0, Math.min(dotSprites.length - 1, Math.floor((screenX / width + 0.5) * dotSprites.length)));
      const glowSize = size * 5.2;
      ctx.globalAlpha = (0.16 + crest * 0.68) * (1 - i / 110) * (0.72 + z * 0.24) * opacity * edgeFade;
      ctx.drawImage(dotSprites[colorIndex], screenX - glowSize / 2, screenY - glowSize / 2, glowSize, glowSize);
    }
  }
  ctx.restore();
}

function animate(now: number): void {
  if (reduced.matches || document.hidden) {
    frame = 0;
    return;
  }
  if (now - last > (props.speaking ? 40 : 90)) {
    draw(now / 1000);
    last = now;
  }
  frame = requestAnimationFrame(animate);
}

function sync(): void {
  cancelAnimationFrame(frame);
  frame = 0;
  if (reduced.matches || document.hidden) {
    draw(props.speaking ? performance.now() / 1000 : 0);
    return;
  }
  last = -100;
  frame = requestAnimationFrame(animate);
}

function resize(): void {
  const target = canvas.value;
  if (!target) return;
  width = Math.max(1, window.innerWidth);
  height = Math.max(1, window.innerHeight);
  const dpr = Math.min(Math.max(1, window.devicePixelRatio || 1), 2);
  target.width = Math.floor(width * dpr);
  target.height = Math.floor(height * dpr);
  context = target.getContext("2d");
  sync();
}

onMounted(() => {
  dotSprites = ["#38b6ff", "#62caff", "#9adeff", "#c5efff"].map(createDotSprite);
  resize();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", sync);
  reduced.addEventListener("change", sync);
  sync();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  window.removeEventListener("resize", resize);
  document.removeEventListener("visibilitychange", sync);
  reduced.removeEventListener("change", sync);
});
</script>

<template>
  <canvas ref="canvas" class="scene-wave" aria-hidden="true"></canvas>
</template>

<style scoped>
.scene-wave {
  position: absolute;
  z-index: 0;
  inset: 0;
  width: 100%;
  height: 100%;
  filter: blur(0.8px);
  pointer-events: none;
}
</style>
