import { useEffect, useRef } from "react";
import type { JarvisEmotion, JarvisState } from "../types/jarvis";

interface HoloSphereProps {
  state: JarvisState;
  emotion?: JarvisEmotion;
  chatOpen?: boolean;
  getOutputLevel: () => number;
  getInputLevel: () => number;
}

interface SpherePoint {
  x: number;
  y: number;
  z: number;
}

const DOT_COUNT = 1300;

function createFibonacciSphere(count: number): SpherePoint[] {
  const points: SpherePoint[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    const x = Math.cos(theta) * radiusAtY;
    const z = Math.sin(theta) * radiusAtY;
    points.push({ x, y, z });
  }
  return points;
}

export function HoloSphere({
  state,
  emotion = "calm",
  chatOpen = false,
  getOutputLevel,
  getInputLevel,
}: HoloSphereProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<JarvisState>(state);
  const emotionRef = useRef<JarvisEmotion>(emotion);
  const chatOpenRef = useRef<boolean>(chatOpen);
  const outputLevelRef = useRef(getOutputLevel);
  const inputLevelRef = useRef(getInputLevel);

  stateRef.current = state;
  emotionRef.current = emotion;
  chatOpenRef.current = chatOpen;
  outputLevelRef.current = getOutputLevel;
  inputLevelRef.current = getInputLevel;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const points = createFibonacciSphere(DOT_COUNT);
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let animId = 0;
    let lastTime: number | null = null;
    let angleY = 0;
    const fixedTiltX = 0.22;
    let currentSpeed = 0.18;
    let currentPulse = 1;
    let currentTiltX = fixedTiltX;
    let currentMoodSpeedScale = 1;
    let currentCy: number | null = null;
    let currentBaseRadius: number | null = null;
    let smoothOutput = 0;
    let smoothInput = 0;
    const syncCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const width =
        rect.width > 0
          ? rect.width
          : window.innerWidth || document.documentElement.clientWidth || 0;
      const height =
        rect.height > 0
          ? rect.height
          : window.innerHeight || document.documentElement.clientHeight || 0;
      if (width <= 0 || height <= 0) {
        return { width: 0, height: 0, dpr: 1 };
      }

      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const targetWidth = Math.round(width * dpr);
      const targetHeight = Math.round(height * dpr);

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { width, height, dpr };
    };

    const handleOrientationChange = () => {
      syncCanvasSize();
      window.setTimeout(syncCanvasSize, 100);
    };

    syncCanvasSize();
    window.addEventListener("resize", syncCanvasSize);
    window.addEventListener("orientationchange", handleOrientationChange);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            syncCanvasSize();
          })
        : null;
    resizeObserver?.observe(canvas);

    const render = (now: number) => {
      const dt =
        lastTime === null ? 0 : Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const { width, height, dpr } = syncCanvasSize();
      if (width <= 0 || height <= 0) {
        animId = requestAnimationFrame(render);
        return;
      }

      const mode = stateRef.current;
      const currentEmotion = emotionRef.current;
      const rawOut = outputLevelRef.current();
      const rawIn = inputLevelRef.current();

      const lerpOut = 1 - Math.exp(-14 * dt);
      const lerpIn = 1 - Math.exp(-12 * dt);
      const lerpSpeed = 1 - Math.exp(-5 * dt);
      const lerpPulse = 1 - Math.exp(-8 * dt);

      smoothOutput += (rawOut - smoothOutput) * lerpOut;
      smoothInput += (rawIn - smoothInput) * lerpIn;

      // Subtle kinetic emotion tuning (pure white dots only, same rotation direction)
      let moodSpeedScale = 1;
      let moodBreathScale = 1;
      let targetTiltX = fixedTiltX;

      if (currentEmotion === "happy") {
        moodSpeedScale = 1.2;
        moodBreathScale = 1.2;
        targetTiltX = fixedTiltX + Math.sin(now * 0.0024) * 0.03;
      } else if (currentEmotion === "excited") {
        moodSpeedScale = 1.42;
        moodBreathScale = 1.35;
        targetTiltX = fixedTiltX + Math.sin(now * 0.0036) * 0.045;
      } else if (currentEmotion === "playful") {
        moodSpeedScale = 1.24;
        moodBreathScale = 1.25;
        targetTiltX = fixedTiltX + Math.sin(now * 0.0028) * 0.05;
      } else if (currentEmotion === "warm") {
        moodSpeedScale = 0.94;
        moodBreathScale = 1.25;
        targetTiltX = fixedTiltX + Math.sin(now * 0.0014) * 0.025;
      } else if (currentEmotion === "empathetic") {
        moodSpeedScale = 0.82;
        moodBreathScale = 1.3;
        targetTiltX = fixedTiltX - 0.03 + Math.sin(now * 0.0012) * 0.015;
      } else if (currentEmotion === "concerned") {
        moodSpeedScale = 0.88;
        moodBreathScale = 0.9;
        targetTiltX = fixedTiltX - 0.04;
      } else if (currentEmotion === "focused") {
        moodSpeedScale = 1.12;
        moodBreathScale = 0.78;
        targetTiltX = fixedTiltX;
      }

      currentMoodSpeedScale +=
        (moodSpeedScale - currentMoodSpeedScale) * lerpSpeed;
      currentTiltX += (targetTiltX - currentTiltX) * lerpSpeed;

      let targetSpeed = 0.16;
      let targetPulse = 1;

      if (mode === "listening") {
        targetSpeed = 0.24 * currentMoodSpeedScale;
        targetPulse =
          1 +
          Math.sin(now * 0.0022) * 0.015 * moodBreathScale +
          smoothInput * 0.045;
      } else if (mode === "thinking" || mode === "connecting") {
        targetSpeed = 1.25 * Math.min(1.2, currentMoodSpeedScale);
        targetPulse = 0.985 + Math.sin(now * 0.006) * 0.02;
      } else if (mode === "speaking") {
        targetSpeed = 0.34 * currentMoodSpeedScale;
        targetPulse =
          1.01 +
          Math.sin(now * 0.0045) * 0.03 * moodBreathScale +
          smoothOutput * 0.12;
      } else {
        targetSpeed = 0.16;
        targetPulse = 1 + Math.sin(now * 0.0014) * 0.008;
      }

      if (reducedMotion) {
        targetSpeed *= 0.25;
        targetPulse = 1 + (targetPulse - 1) * 0.3;
        currentTiltX = fixedTiltX;
      }

      currentSpeed += (targetSpeed - currentSpeed) * lerpSpeed;
      currentPulse += (targetPulse - currentPulse) * lerpPulse;

      // Single consistent rotation direction driven strictly by elapsed frame time
      angleY = (angleY + currentSpeed * dt) % (Math.PI * 2);

      ctx.clearRect(0, 0, width, height);

      const vvHeight = window.visualViewport?.height
        ? Math.min(height, window.visualViewport.height)
        : height;
      const isCompactLandscape = width > vvHeight && vvHeight < 520;
      const cx = width / 2;

      let targetCy: number;
      let targetBaseRadius: number;
      if (chatOpenRef.current) {
        const panelHeight = Math.min(vvHeight * 0.6, Math.max(150, vvHeight - 88));
        const topSpace = Math.max(76, vvHeight - panelHeight);
        targetCy = topSpace * 0.5;
        targetBaseRadius = Math.max(22, Math.min(width, topSpace) * 0.27);
      } else {
        targetCy = isCompactLandscape ? vvHeight * 0.39 : vvHeight * 0.44;
        targetBaseRadius = Math.max(40, Math.min(width, vvHeight) * 0.27);
      }

      const lerpLayout = 1 - Math.exp(-10 * dt);
      currentCy =
        currentCy === null
          ? targetCy
          : currentCy + (targetCy - currentCy) * lerpLayout;
      currentBaseRadius =
        currentBaseRadius === null
          ? targetBaseRadius
          : currentBaseRadius + (targetBaseRadius - currentBaseRadius) * lerpLayout;

      const cy = currentCy;
      const radius = currentBaseRadius * currentPulse;

      const cosY = Math.cos(angleY);
      const sinY = Math.sin(angleY);
      const cosX = Math.cos(currentTiltX);
      const sinX = Math.sin(currentTiltX);
      const fov = 3.2;
      const minCssRadius = 1 / dpr;

      const frontDots: Array<{ x: number; y: number; z: number }> = [];

      // Pass 1: Back-facing dots (z <= 0) at subtle 6% opacity and small size
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      const backRadius = Math.max(minCssRadius, 0.65);

      for (let i = 0; i < points.length; i++) {
        const p = points[i];

        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.x * sinY + p.z * cosY;

        const y2 = p.y * cosX - z1 * sinX;
        const z2 = p.y * sinX + z1 * cosX;

        const perspective = fov / (fov - z2);
        const sx = cx + x1 * radius * perspective;
        const sy = cy + y2 * radius * perspective;

        if (z2 > 0) {
          frontDots.push({ x: sx, y: sy, z: z2 });
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, backRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Pass 2: Front-facing dots (z > 0) sorted back-to-front so nearer dots cleanly occlude
      frontDots.sort((a, b) => a.z - b.z);
      for (let i = 0; i < frontDots.length; i++) {
        const d = frontDots[i];
        const alpha = 0.25 + 0.75 * d.z;
        const dotRadius = Math.max(minCssRadius, 0.9 + 1.3 * d.z);

        ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", syncCanvasSize);
      window.removeEventListener("orientationchange", handleOrientationChange);
      resizeObserver?.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={640}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 block h-full w-full"
    />
  );
}
