import React, { useEffect, useRef } from 'react';
import type { VisualTheme } from '../types/studio';

interface DitheredSkyCanvasProps {
  theme: VisualTheme;
}

// Fast deterministic 2D hash & smooth value noise for atmospheric cloud fields
function hash2D(ix: number, iy: number): number {
  let n = ix * 374761393 + iy * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;

  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number): number {
  let value = 0;
  let amplitude = 0.52;
  let freq = 1;
  for (let i = 0; i < 4; i++) {
    value += amplitude * smoothNoise(x * freq, y * freq);
    freq *= 2.04;
    amplitude *= 0.48;
  }
  return value;
}

// 4x4 Bayer matrix normalized 0..1
const BAYER_4X4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

export const DitheredSkyCanvas: React.FC<DitheredSkyCanvasProps> = ({ theme }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    let animId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let lastFrameTime = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = parent.clientWidth;
      height = parent.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };

    resize();
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);

    const drawDuskGlass = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Sage/slate gradient background (#7E999B -> #688285)
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#7E999B');
      grad.addColorStop(0.55, '#728D90');
      grad.addColorStop(1, '#5D777A');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      const cellSize = 8;
      const cols = Math.ceil(width / cellSize);
      const rows = Math.ceil(height / cellSize);
      const drift = t * 0.055;

      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let r = 0; r < rows; r++) {
        const ny = r / rows;
        // Concentrate clouds in the lower 70% while allowing wispy tops higher
        const verticalEnvelope = Math.max(0, Math.min(1, (ny - 0.14) * 1.45));
        const bayerRow = BAYER_4X4[r & 3];

        for (let c = 0; c < cols; c++) {
          const nx = c / cols;
          const n1 = fbm(nx * 3.8 + drift, ny * 2.6 + 1.3);
          const n2 = fbm(nx * 7.2 + drift * 1.35 + 4.1, ny * 5.0 - drift * 0.15);
          // Cloud density sculpted with ridge-like billow
          const raw = n1 * 0.72 + n2 * 0.28;
          const density = (raw - 0.38) * 2.15 * (0.35 + 0.85 * verticalEnvelope);

          if (density <= 0.06) continue;

          // Directional sunlight from top-left creates warm cream highlights and cool slate undersides
          const lightShift = fbm((nx - 0.025) * 3.8 + drift, (ny - 0.03) * 2.6 + 1.3);
          const shade = lightShift - n1;

          const x = c * cellSize;
          const y = r * cellSize;
          const threshold = bayerRow[c & 3];

          if (density > 0.62 && shade > -0.02) {
            // Dense warm sand cream (#FFFFFF) dithered pixel blocks
            if (density + shade * 1.5 > 0.78 + threshold * 0.25) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(x, y, cellSize - 0.5, cellSize - 0.5);
            } else {
              ctx.fillStyle = '#D6C49E';
              ctx.fillRect(x + 1, y + 1, cellSize - 2, cellSize - 2);
            }
          } else if (density > 0.36) {
            // Midtone dithered cream / sage-olive ASCII matrix
            if (density > 0.45 + threshold * 0.35) {
              ctx.fillStyle = shade > 0.01 ? '#DCCAA4' : '#9AA9A0';
              ctx.fillText('x', x + cellSize * 0.5, y + cellSize * 0.5);
            } else {
              ctx.fillStyle = '#526A6D';
              ctx.fillText('+', x + cellSize * 0.5, y + cellSize * 0.5);
            }
          } else if (density > 0.14 + threshold * 0.22) {
            // Sparse atmospheric ASCII edge
            ctx.fillStyle = density > 0.25 ? 'rgba(230, 214, 179, 0.52)' : 'rgba(65, 86, 89, 0.55)';
            ctx.fillText(density > 0.26 ? '+' : '.', x + cellSize * 0.5, y + cellSize * 0.5);
          }
        }
      }
    };

    const drawBlueprintEditorial = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Deep cobalt editorial sky (#1565B8 -> #105096) with crisp white halftone clouds + cornflower ASCII accents
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#1259A6');
      grad.addColorStop(0.5, '#1565B8');
      grad.addColorStop(1, '#1A73CE');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Subtle architectural grid lines
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.06)';
      ctx.lineWidth = 1;
      const gridStep = 48;
      ctx.beginPath();
      for (let gx = 0; gx < width; gx += gridStep) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
      }
      for (let gy = 0; gy < height; gy += gridStep) {
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
      }
      ctx.stroke();

      const cellSize = 10;
      const cols = Math.ceil(width / cellSize);
      const rows = Math.ceil(height / cellSize);
      const drift = t * 0.048;

      ctx.font = '500 8.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let r = 0; r < rows; r++) {
        const ny = r / rows;
        const bayerRow = BAYER_4X4[r & 3];

        for (let c = 0; c < cols; c++) {
          const nx = c / cols;
          const n1 = fbm(nx * 3.4 + drift, ny * 2.3 + 2.1);
          const n2 = fbm(nx * 6.5 + drift * 1.2 + 7.2, ny * 4.2);
          const billow = n1 * 0.74 + n2 * 0.26;

          // Create diagonal cloud bank sweeping across viewport like reference image 2
          const diagonalMask = 0.85 - Math.abs(ny - (0.58 - nx * 0.16)) * 1.25;
          const density = (billow - 0.36) * 2.35 * Math.max(0.25, diagonalMask + 0.35);

          const cx = c * cellSize + cellSize * 0.5;
          const cy = r * cellSize + cellSize * 0.5;

          if (density > 0.18) {
            const norm = Math.min(1, density);
            const radius = norm * (cellSize * 0.49);
            // Cornflower blue halftone shadow underneath vs pure white sunlit top
            const lightSample = fbm((nx - 0.02) * 3.4 + drift, (ny - 0.03) * 2.3 + 2.1);
            const isShadow = lightSample < n1 - 0.012;

            ctx.fillStyle = isShadow
              ? 'rgba(127, 165, 224, 0.88)'
              : norm > 0.65
                ? 'rgba(248, 250, 252, 0.96)'
                : 'rgba(226, 238, 252, 0.82)';

            ctx.beginPath();
            ctx.arc(cx, cy, Math.max(1.1, radius), 0, Math.PI * 2);
            ctx.fill();
          } else if (density > 0.04 + bayerRow[c & 3] * 0.15) {
            // Cornflower ASCII 'x' & '+' dithered halo inspired by reference image 3
            ctx.fillStyle = 'rgba(127, 165, 224, 0.52)';
            ctx.fillText(density > 0.11 ? 'x' : '+', cx, cy);
          }
        }
      }
    };

    const render = (now: number) => {
      animId = requestAnimationFrame(render);
      // Throttle to ~20 fps for buttery gentle cloud drift and minimal CPU usage
      if (now - lastFrameTime < 50) return;
      lastFrameTime = now;
      const t = now * 0.001;
      if (theme === 'dusk-glass') {
        drawDuskGlass(t);
      } else {
        drawBlueprintEditorial(t);
      }
    };

    // Draw initial frame immediately
    const start = performance.now();
    if (theme === 'dusk-glass') drawDuskGlass(start * 0.001);
    else drawBlueprintEditorial(start * 0.001);

    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
};
