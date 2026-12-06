import type { ExtractedImage } from '../../types/studio';

export type ChartSpec =
  | {
      kind: 'bar';
      title: string;
      subtitle?: string;
      unit?: string;
      items: Array<{ label: string; value: number; highlight?: boolean }>;
    }
  | {
      kind: 'line';
      title: string;
      subtitle?: string;
      xLabel?: string;
      yLabel?: string;
      series: Array<{
        name: string;
        points: Array<{ x: string | number; y: number }>;
      }>;
    }
  | {
      kind: 'donut';
      title: string;
      subtitle?: string;
      items: Array<{ label: string; value: number }>;
    }
  | {
      kind: 'timeline';
      title: string;
      subtitle?: string;
      events: Array<{ date: string; label: string; detail?: string }>;
    }
  | {
      kind: 'flowchart';
      title: string;
      subtitle?: string;
      nodes: Array<{ id: string; label: string; detail?: string }>;
      edges?: Array<{ from: string; to: string; label?: string }>;
    }
  | {
      kind: 'comparison';
      title: string;
      subtitle?: string;
      headers: string[];
      rows: string[][];
    };

const PALETTE = ['#1565B8', '#0F766E', '#B45309', '#4338CA', '#BE123C', '#475569'];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: unknown,
  maxWidth: number,
  maxLines = 4,
): string[] {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        // Append remainder and truncate cleanly if needed
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped === rest ? rest : `${clipped.trim()}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawChartHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  title: string,
  subtitle?: string,
  badge = 'GRÁFICO DE ESTUDIO',
): number {
  // Subtle top editorial rule
  ctx.fillStyle = '#1565B8';
  ctx.fillRect(48, 34, 42, 4);

  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.fillStyle = '#1565B8';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(badge, 102, 36);

  ctx.font = '700 28px "Inter", system-ui, sans-serif';
  ctx.fillStyle = '#0F172A';
  const titleLines = wrapTextLines(ctx, title || 'Gráfico explicativo', width - 96, 2);
  let y = 72;
  for (const line of titleLines) {
    ctx.fillText(line, 48, y);
    y += 34;
  }

  if (typeof subtitle === 'string' && subtitle.trim()) {
    ctx.font = '400 16px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#475569';
    const subLines = wrapTextLines(ctx, subtitle, width - 96, 2);
    for (const line of subLines) {
      ctx.fillText(line, 48, y);
      y += 22;
    }
  }

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(48, y + 6);
  ctx.lineTo(width - 48, y + 6);
  ctx.stroke();

  return y + 28;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawBarChart(ctx: CanvasRenderingContext2D, w: number, h: number, spec: any): boolean {
  const rawItems = Array.isArray(spec?.items)
    ? spec.items
    : Array.isArray(spec?.data)
      ? spec.data
      : [];
  const items: Array<{ label: string; value: number; highlight: boolean }> = rawItems
    .slice(0, 10)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((it: any) => ({
      label: String(it?.label ?? it?.name ?? ''),
      value: Number(it?.value ?? it?.y ?? 0) || 0,
      highlight: Boolean(it?.highlight),
    }))
    .filter((i: { label: string }) => i.label.length > 0);
  if (items.length === 0) return false;

  const topY = drawChartHeader(ctx, w, String(spec?.title ?? 'Gráfico de barras'), spec?.subtitle, 'GRÁFICO DE BARRAS');

  const maxVal = Math.max(1, ...items.map((i) => Math.abs(i.value)));
  const useHorizontal = items.length > 5 || items.some((i) => i.label.length > 14);

  if (useHorizontal) {
    const labelW = 240;
    const plotX = 48 + labelW;
    const plotW = w - plotX - 96;
    const availH = h - topY - 44;
    const rowH = Math.min(54, availH / items.length);
    const barH = Math.max(18, rowH * 0.56);

    // Vertical gridlines
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const gx = plotX + (plotW * g) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, topY);
      ctx.lineTo(gx, topY + rowH * items.length);
      ctx.stroke();
    }

    items.forEach((item, idx) => {
      const cy = topY + idx * rowH + rowH / 2;
      ctx.font = '500 15px "Inter", system-ui, sans-serif';
      ctx.fillStyle = '#1E293B';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const lbl = wrapTextLines(ctx, item.label, labelW - 18, 1)[0];
      ctx.fillText(lbl, plotX - 14, cy);

      const bw = Math.max(4, (Math.max(0, item.value) / maxVal) * plotW);
      ctx.fillStyle = item.highlight ? '#B45309' : PALETTE[idx % PALETTE.length];
      drawRoundedRect(ctx, plotX, cy - barH / 2, bw, barH, 5);
      ctx.fill();

      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'left';
      ctx.fillText(
        `${item.value}${spec.unit ? ` ${spec.unit}` : ''}`,
        plotX + bw + 10,
        cy,
      );
    });
  } else {
    const plotX = 96;
    const plotW = w - plotX - 64;
    const plotBottom = h - 84;
    const plotH = plotBottom - topY - 16;

    // Horizontal gridlines
    for (let g = 0; g <= 4; g++) {
      const gy = plotBottom - (plotH * g) / 4;
      ctx.strokeStyle = g === 0 ? '#64748B' : '#E2E8F0';
      ctx.lineWidth = g === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();

      ctx.font = '500 13px "JetBrains Mono", monospace';
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.round((maxVal * g) / 4)), plotX - 12, gy);
    }

    const slotW = plotW / items.length;
    const barW = Math.min(92, slotW * 0.56);

    items.forEach((item, idx) => {
      const cx = plotX + slotW * idx + slotW / 2;
      const bh = Math.max(4, (Math.max(0, item.value) / maxVal) * plotH);
      const bx = cx - barW / 2;
      const by = plotBottom - bh;

      ctx.fillStyle = item.highlight ? '#B45309' : PALETTE[idx % PALETTE.length];
      drawRoundedRect(ctx, bx, by, barW, bh, 6);
      ctx.fill();

      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(
        `${item.value}${spec.unit ? ` ${spec.unit}` : ''}`,
        cx,
        by - 8,
      );

      ctx.font = '500 14px "Inter", system-ui, sans-serif';
      ctx.fillStyle = '#1E293B';
      ctx.textBaseline = 'top';
      const lines = wrapTextLines(ctx, item.label, slotW - 10, 2);
      lines.forEach((l, li) => ctx.fillText(l, cx, plotBottom + 12 + li * 18));
    });
  }
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawLineChart(ctx: CanvasRenderingContext2D, w: number, h: number, spec: any): boolean {
  const rawSeries = Array.isArray(spec?.series) ? spec.series : [];
  const series: Array<{ name: string; points: Array<{ x: string | number; y: number }> }> = rawSeries
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .filter((s: any) => Array.isArray(s?.points) && s.points.length > 0)
    .slice(0, 4)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((s: any, idx: number) => ({
      name: String(s?.name ?? `Serie ${idx + 1}`),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      points: s.points.map((pt: any) => ({
        x: pt?.x ?? '',
        y: Number(pt?.y ?? 0) || 0,
      })),
    }));
  if (series.length === 0) return false;

  const topY = drawChartHeader(ctx, w, String(spec?.title ?? 'Gráfico de tendencia'), spec?.subtitle, 'GRÁFICO DE TENDENCIA');

  const allY = series.flatMap((s) => s.points.map((p) => p.y));
  const minY = Math.min(0, ...allY);
  const maxY = Math.max(minY + 1, ...allY);

  const legendY = topY + 6;
  let lx = 48;
  series.forEach((s, idx) => {
    const color = PALETTE[idx % PALETTE.length];
    ctx.fillStyle = color;
    ctx.fillRect(lx, legendY - 5, 16, 4);
    ctx.font = '600 14px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#1E293B';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.name, lx + 24, legendY - 3);
    lx += ctx.measureText(s.name).width + 54;
  });

  const plotX = 96;
  const plotY = legendY + 26;
  const plotW = w - plotX - 64;
  const plotBottom = h - 78;
  const plotH = plotBottom - plotY;

  for (let g = 0; g <= 4; g++) {
    const gy = plotBottom - (plotH * g) / 4;
    ctx.strokeStyle = g === 0 ? '#64748B' : '#E2E8F0';
    ctx.lineWidth = g === 0 ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(plotX, gy);
    ctx.lineTo(plotX + plotW, gy);
    ctx.stroke();

    const val = minY + ((maxY - minY) * g) / 4;
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(Number.isInteger(val) ? String(val) : val.toFixed(1), plotX - 12, gy);
  }

  const basePts = series[0].points;
  const count = Math.max(2, basePts.length);

  series.forEach((s, idx) => {
    const color = PALETTE[idx % PALETTE.length];
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();

    s.points.forEach((pt, pi) => {
      const px = plotX + (pi / Math.max(1, s.points.length - 1)) * plotW;
      const py = plotBottom - ((pt.y - minY) / (maxY - minY)) * plotH;
      if (pi === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    s.points.forEach((pt, pi) => {
      const px = plotX + (pi / Math.max(1, s.points.length - 1)) * plotW;
      const py = plotBottom - ((pt.y - minY) / (maxY - minY)) * plotH;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();
    });
  });

  // X labels
  basePts.forEach((pt: { x: string | number }, pi: number) => {
    if (count > 10 && pi % 2 === 1 && pi !== count - 1) return;
    const px = plotX + (pi / Math.max(1, count - 1)) * plotW;
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(String(pt.x), px, plotBottom + 12);
  });
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawDonutChart(ctx: CanvasRenderingContext2D, w: number, h: number, spec: any): boolean {
  const rawItems = Array.isArray(spec?.items)
    ? spec.items
    : Array.isArray(spec?.data)
      ? spec.data
      : [];
  const items: Array<{ label: string; value: number }> = rawItems
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((i: any) => ({
      label: String(i?.label ?? i?.name ?? ''),
      value: Number(i?.value ?? 0) || 0,
    }))
    .filter((i: { label: string; value: number }) => i.value > 0 && i.label.length > 0)
    .slice(0, 7);
  const total = items.reduce((a: number, b: { value: number }) => a + b.value, 0);
  if (total <= 0) return false;

  const topY = drawChartHeader(ctx, w, String(spec?.title ?? 'Distribución proporcional'), spec?.subtitle, 'DISTRIBUCIÓN PROPORCIONAL');

  const cx = 340;
  const cy = topY + (h - topY - 40) / 2;
  const outerR = Math.min(185, (h - topY - 80) / 2);
  const innerR = outerR * 0.56;

  let angle = -Math.PI / 2;
  items.forEach((item, idx) => {
    const slice = (item.value / total) * Math.PI * 2;
    ctx.fillStyle = PALETTE[idx % PALETTE.length];
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, angle, angle + slice);
    ctx.arc(cx, cy, innerR, angle + slice, angle, true);
    ctx.closePath();
    ctx.fill();
    angle += slice;
  });

  // Center total
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('100%', cx, cy - 8);
  ctx.font = '500 13px "Inter", system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText('Total distribuido', cx, cy + 18);

  // Legend on the right
  const legX = 600;
  const rowH = Math.min(54, (h - topY - 60) / items.length);
  const legStartY = cy - (items.length * rowH) / 2 + rowH / 2;

  items.forEach((item, idx) => {
    const ly = legStartY + idx * rowH;
    const pct = ((item.value / total) * 100).toFixed(1);
    ctx.fillStyle = PALETTE[idx % PALETTE.length];
    drawRoundedRect(ctx, legX, ly - 9, 18, 18, 4);
    ctx.fill();

    ctx.font = '600 16px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const lbl = wrapTextLines(ctx, item.label, w - legX - 150, 1)[0];
    ctx.fillText(lbl, legX + 30, ly);

    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillStyle = '#1565B8';
    ctx.textAlign = 'right';
    ctx.fillText(`${pct}%`, w - 56, ly);
  });
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawTimelineChart(ctx: CanvasRenderingContext2D, w: number, h: number, spec: any): boolean {
  const rawEvents = Array.isArray(spec?.events)
    ? spec.events
    : Array.isArray(spec?.items)
      ? spec.items
      : Array.isArray(spec?.milestones)
        ? spec.milestones
        : [];
  const events: Array<{ date: string; label: string; detail?: string }> = rawEvents
    .slice(0, 6)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((ev: any) => ({
      date: String(ev?.date ?? ev?.year ?? ''),
      label: String(ev?.label ?? ev?.title ?? ''),
      detail: ev?.detail ? String(ev.detail) : undefined,
    }))
    .filter((ev: { label: string }) => ev.label.length > 0);
  if (events.length === 0) return false;

  const topY = drawChartHeader(ctx, w, String(spec?.title ?? 'Línea de tiempo'), spec?.subtitle, 'LÍNEA DE TIEMPO');

  const axisY = topY + (h - topY - 40) / 2;
  const startX = 96;
  const endX = w - 96;

  // Main axis line
  ctx.strokeStyle = '#1565B8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(startX, axisY);
  ctx.lineTo(endX, axisY);
  ctx.stroke();

  events.forEach((ev, idx) => {
    const x =
      events.length === 1
        ? (startX + endX) / 2
        : startX + (idx / (events.length - 1)) * (endX - startX);
    const isUp = idx % 2 === 0;
    const cardW = Math.min(250, (endX - startX) / Math.max(2, events.length - 0.5) + 40);
    const stemLen = 46;
    const cardY = isUp ? axisY - stemLen - 124 : axisY + stemLen;

    // Stem
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, axisY);
    ctx.lineTo(x, isUp ? axisY - stemLen : axisY + stemLen);
    ctx.stroke();

    // Node dot
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x, axisY, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1565B8';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Event card
    const cx = Math.max(48, Math.min(w - 48 - cardW, x - cardW / 2));
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, cx, cardY, cardW, 124, 10);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillStyle = '#1565B8';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(ev.date, cx + 14, cardY + 12);

    ctx.font = '700 15px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#0F172A';
    const lblLines = wrapTextLines(ctx, ev.label, cardW - 28, 2);
    lblLines.forEach((l, li) => ctx.fillText(l, cx + 14, cardY + 34 + li * 19));

    if (ev.detail) {
      ctx.font = '400 13px "Inter", system-ui, sans-serif';
      ctx.fillStyle = '#475569';
      const detLines = wrapTextLines(ctx, ev.detail, cardW - 28, 2);
      detLines.forEach((l, li) => ctx.fillText(l, cx + 14, cardY + 76 + li * 17));
    }
  });
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawFlowchart(ctx: CanvasRenderingContext2D, w: number, h: number, spec: any): boolean {
  const rawNodes = Array.isArray(spec?.nodes)
    ? spec.nodes
    : Array.isArray(spec?.steps)
      ? spec.steps
      : [];
  const nodes: Array<{ id: string; label: string; detail?: string }> = rawNodes
    .slice(0, 8)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((n: any, idx: number) => ({
      id: String(n?.id ?? `n${idx + 1}`),
      label: String(n?.label ?? n?.title ?? ''),
      detail: n?.detail ? String(n.detail) : undefined,
    }))
    .filter((n: { label: string }) => n.label.length > 0);
  if (nodes.length === 0) return false;

  const topY = drawChartHeader(ctx, w, String(spec?.title ?? 'Diagrama de proceso'), spec?.subtitle, 'DIAGRAMA DE PROCESO');

  const cols = nodes.length <= 4 ? nodes.length : Math.ceil(nodes.length / 2);
  const rows = Math.ceil(nodes.length / cols);
  const padX = 56;
  const gapX = 42;
  const gapY = 54;
  const boxW = (w - padX * 2 - gapX * (cols - 1)) / cols;
  const availH = h - topY - 40;
  const boxH = Math.min(132, (availH - gapY * (rows - 1)) / rows);
  const startY = topY + (availH - (boxH * rows + gapY * (rows - 1))) / 2;

  const positions = new Map<string, { x: number; y: number; w: number; h: number }>();

  nodes.forEach((node, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = padX + c * (boxW + gapX);
    const y = startY + r * (boxH + gapY);
    positions.set(node.id, { x, y, w: boxW, h: boxH });

    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#1565B8';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, x, y, boxW, boxH, 12);
    ctx.fill();
    ctx.stroke();

    // Step index badge
    ctx.fillStyle = '#1565B8';
    drawRoundedRect(ctx, x + 12, y + 12, 26, 22, 6);
    ctx.fill();
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1).padStart(2, '0'), x + 25, y + 23);

    ctx.font = '700 16px "Inter", system-ui, sans-serif';
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const lblLines = wrapTextLines(ctx, node.label, boxW - 56, 2);
    lblLines.forEach((l, li) => ctx.fillText(l, x + 46, y + 13 + li * 20));

    if (node.detail) {
      ctx.font = '400 13px "Inter", system-ui, sans-serif';
      ctx.fillStyle = '#475569';
      const detLines = wrapTextLines(ctx, node.detail, boxW - 28, 3);
      detLines.forEach((l, li) => ctx.fillText(l, x + 14, y + 58 + li * 17));
    }
  });

  const edges =
    Array.isArray(spec?.edges) && spec.edges.length > 0
      ? spec.edges
      : nodes.slice(0, -1).map((n: { id: string }, i: number) => ({ from: n.id, to: nodes[i + 1].id }));

  ctx.strokeStyle = '#475569';
  ctx.fillStyle = '#475569';
  ctx.lineWidth = 2.2;

  for (const edge of edges) {
    const a = positions.get(edge.from);
    const b = positions.get(edge.to);
    if (!a || !b) continue;

    let x1 = a.x + a.w;
    let y1 = a.y + a.h / 2;
    let x2 = b.x;
    let y2 = b.y + b.h / 2;

    if (Math.abs(a.y - b.y) > 20) {
      x1 = a.x + a.w / 2;
      y1 = a.y + a.h;
      x2 = b.x + b.w / 2;
      y2 = b.y;
    }

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 10 * Math.cos(ang - 0.45), y2 - 10 * Math.sin(ang - 0.45));
    ctx.lineTo(x2 - 10 * Math.cos(ang + 0.45), y2 - 10 * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
  }
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function drawComparisonTable(ctx: CanvasRenderingContext2D, w: number, h: number, spec: any): boolean {
  const rawHeaders = Array.isArray(spec?.headers)
    ? spec.headers
    : Array.isArray(spec?.columns)
      ? spec.columns
      : ['Criterio', 'Detalle'];
  const headers = rawHeaders.map((hItem: unknown) => String(hItem ?? ''));

  const rawRows = Array.isArray(spec?.rows) ? spec.rows : [];
  const rows: string[][] = rawRows
    .slice(0, 7)
    .map((r: unknown) => {
      if (Array.isArray(r)) return r.map((cell) => String(cell ?? '—'));
      if (r && typeof r === 'object') {
        return Object.values(r as Record<string, unknown>).map((cell) =>
          String(cell ?? '—'),
        );
      }
      return [String(r ?? '—')];
    })
    .filter((r: string[]) => r.length > 0);
  if (rows.length === 0) return false;

  const topY = drawChartHeader(ctx, w, String(spec?.title ?? 'Cuadro comparativo'), spec?.subtitle, 'CUADRO COMPARATIVO');
  const cols = Math.max(2, Math.min(4, headers.length));
  const tableX = 48;
  const tableW = w - 96;
  const colW = tableW / cols;
  const headerH = 44;
  const availH = h - topY - 36 - headerH;
  const rowH = Math.min(82, availH / Math.max(1, rows.length));

  // Header
  ctx.fillStyle = '#1565B8';
  drawRoundedRect(ctx, tableX, topY, tableW, headerH, 8);
  ctx.fill();

  ctx.font = '700 15px "Inter", system-ui, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < cols; c++) {
    const txt = wrapTextLines(ctx, headers[c] || '', colW - 24, 1)[0];
    ctx.fillText(txt, tableX + c * colW + 14, topY + headerH / 2);
  }

  rows.forEach((row, ri) => {
    const ry = topY + headerH + ri * rowH;
    ctx.fillStyle = ri % 2 === 0 ? '#F8FAFC' : '#FFFFFF';
    ctx.fillRect(tableX, ry, tableW, rowH);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.strokeRect(tableX, ry, tableW, rowH);

    for (let c = 0; c < cols; c++) {
      ctx.font = c === 0 ? '600 14px "Inter", system-ui, sans-serif' : '400 14px "Inter", system-ui, sans-serif';
      ctx.fillStyle = c === 0 ? '#0F172A' : '#334155';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = wrapTextLines(ctx, row[c] || '—', colW - 24, 3);
      lines.forEach((l, li) => ctx.fillText(l, tableX + c * colW + 14, ry + 12 + li * 18));
    }
  });
  return true;
}

export async function renderChartSpecToImage(
  spec: ChartSpec,
  indexNumber: number,
  caption?: string,
): Promise<ExtractedImage | null> {
  if (!spec || typeof spec !== 'object') return null;

  const width = 1200;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // High-contrast crisp editorial white paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  let drawn = false;
  try {
    switch (spec.kind) {
      case 'bar':
        drawn = drawBarChart(ctx, width, height, spec);
        break;
      case 'line':
        drawn = drawLineChart(ctx, width, height, spec);
        break;
      case 'donut':
        drawn = drawDonutChart(ctx, width, height, spec);
        break;
      case 'timeline':
        drawn = drawTimelineChart(ctx, width, height, spec);
        break;
      case 'flowchart':
        drawn = drawFlowchart(ctx, width, height, spec);
        break;
      case 'comparison':
        drawn = drawComparisonTable(ctx, width, height, spec);
        break;
      default:
        return null;
    }
  } catch {
    return null;
  }

  if (!drawn) return null;

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) return null;

  const numStr = String(indexNumber).padStart(2, '0');
  const id = `img_gen_${numStr}`;
  const tag = `[IMG_GEN_${numStr}]`;

  return {
    id,
    tag,
    pageNumber: 1,
    x: 0,
    y: 0,
    yRatio: 0.5,
    width,
    height,
    blob,
    objectUrl: URL.createObjectURL(blob),
    base64: await blobToBase64(blob),
    mimeType: 'image/png',
    selected: true,
    source: 'ai-chart',
    caption: caption || spec.title,
  };
}

function sanitizeSvgMarkup(rawSvg: string): string | null {
  const match = rawSvg.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;

  let svg = match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/javascript:/gi, '');

  if (!/xmlns=/.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Ensure crisp explicit dimensions for canvas drawImage
  if (!/viewBox=/i.test(svg)) {
    svg = svg.replace('<svg', '<svg viewBox="0 0 1000 600"');
  }
  svg = svg
    .replace(/\swidth="[^"]*"/i, '')
    .replace(/\sheight="[^"]*"/i, '')
    .replace('<svg', '<svg width="1200" height="720"');

  return svg;
}

export async function renderSvgIllustrationToImage(
  rawSvg: string,
  indexNumber: number,
  caption?: string,
): Promise<ExtractedImage | null> {
  const safeSvg = sanitizeSvgMarkup(rawSvg);
  if (!safeSvg) return null;

  const width = 1200;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const svgBlob = new Blob([safeSvg], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = svgUrl;
    });
    ctx.drawImage(img, 0, 0, width, height);
  } catch {
    URL.revokeObjectURL(svgUrl);
    return null;
  }
  URL.revokeObjectURL(svgUrl);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) return null;

  const numStr = String(indexNumber).padStart(2, '0');
  const id = `img_gen_${numStr}`;
  const tag = `[IMG_GEN_${numStr}]`;

  return {
    id,
    tag,
    pageNumber: 1,
    x: 0,
    y: 0,
    yRatio: 0.5,
    width,
    height,
    blob,
    objectUrl: URL.createObjectURL(blob),
    base64: await blobToBase64(blob),
    mimeType: 'image/png',
    selected: true,
    source: 'ai-image',
    caption: caption || 'Ilustración explicativa',
  };
}

function safeParseChartJson(raw: string): ChartSpec | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/,\s*([}\]])/g, '$1')
    .trim();

  try {
    return JSON.parse(cleaned) as ChartSpec;
  } catch {
    const objMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!objMatch) return null;
    try {
      return JSON.parse(objMatch[0].replace(/,\s*([}\]])/g, '$1')) as ChartSpec;
    } catch {
      return null;
    }
  }
}

/**
 * Replaces [CHART_SPEC]{...}[/CHART_SPEC] and [SVG_ILLUSTRATION]...[/SVG_ILLUSTRATION]
 * inside Markdown returned by Gemini with [IMG_GEN_XX] tags and renders real PNG ExtractedImages.
 */
export async function extractAndRenderVisualsFromMarkdown(
  markdown: string,
  startingGenIndex: number,
): Promise<{
  markdown: string;
  generatedImages: ExtractedImage[];
  nextGenIndex: number;
}> {
  let nextIdx = startingGenIndex;
  const generatedImages: ExtractedImage[] = [];

  // 1. Process [CHART_SPEC]...[/CHART_SPEC]
  let out = markdown;
  const chartRegex = /\[CHART_SPEC\]([\s\S]*?)\[\/CHART_SPEC\]/gi;
  const chartMatches = Array.from(out.matchAll(chartRegex));

  for (const m of chartMatches) {
    const fullMatch = m[0];
    const parsed = safeParseChartJson(m[1]);
    let replacement = '';
    if (parsed) {
      const rendered = await renderChartSpecToImage(
        parsed,
        nextIdx,
        typeof parsed.title === 'string' ? parsed.title : undefined,
      );
      if (rendered) {
        generatedImages.push(rendered);
        replacement = `\n${rendered.tag}\n`;
        nextIdx++;
      }
    }
    out = out.replace(fullMatch, replacement);
  }

  // 2. Process [SVG_ILLUSTRATION]...[/SVG_ILLUSTRATION]
  const svgRegex = /\[SVG_ILLUSTRATION(?:\s+caption="([^"]*)")?\]([\s\S]*?)\[\/SVG_ILLUSTRATION\]/gi;
  const svgMatches = Array.from(out.matchAll(svgRegex));

  for (const m of svgMatches) {
    const fullMatch = m[0];
    const caption = m[1] || 'Diagrama ilustrativo';
    const svgRaw = m[2].trim();
    let replacement = '';
    const rendered = await renderSvgIllustrationToImage(svgRaw, nextIdx, caption);
    if (rendered) {
      generatedImages.push(rendered);
      replacement = `\n${rendered.tag}\n`;
      nextIdx++;
    }
    out = out.replace(fullMatch, replacement);
  }

  return {
    markdown: out,
    generatedImages,
    nextGenIndex: nextIdx,
  };
}

/**
 * Turns a raster image returned by an image model (base64) into a generated
 * ExtractedImage (PNG, longest side capped at 1600px).
 */
export async function rasterToGeneratedImage(
  base64Data: string,
  mimeType: string,
  indexNumber: number,
  caption?: string,
): Promise<ExtractedImage | null> {
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = `data:${mimeType || 'image/png'};base64,${base64Data}`;
  });
  if (!img) return null;

  const MAX = 1600;
  const iw = img.naturalWidth || 1024;
  const ih = img.naturalHeight || 1024;
  const scale = Math.min(1, MAX / Math.max(iw, ih));
  const width = Math.round(iw * scale);
  const height = Math.round(ih * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (!blob) return null;

  const numStr = String(indexNumber).padStart(2, '0');
  return {
    id: `img_gen_${numStr}`,
    tag: `[IMG_GEN_${numStr}]`,
    pageNumber: 1,
    x: 0,
    y: 0,
    yRatio: 0.5,
    width,
    height,
    blob,
    objectUrl: URL.createObjectURL(blob),
    base64: await blobToBase64(blob),
    mimeType: 'image/png',
    selected: true,
    source: 'ai-image',
    caption: caption || 'Ilustración',
  };
}
