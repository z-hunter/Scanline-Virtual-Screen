import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPseudographicCache, drawSeamlessPseudographic } from '../src/terminal/pseudographics.js';

afterEach(() => vi.restoreAllMocks());

describe('seamless pseudographics', () => {
  it('extends one coherent corner profile and does not turn stray antialias into a ghost stem', () => {
    const alpha = new Uint8ClampedArray(16 * 16 * 4);
    for (let y = 7; y <= 8; y++) for (let x = 7; x <= 13; x++) alpha[(y * 16 + x) * 4 + 3] = 255;
    for (let y = 7; y <= 13; y++) for (let x = 7; x <= 8; x++) alpha[(y * 16 + x) * 4 + 3] = 255;
    alpha[(14 * 16 + 10) * 4 + 3] = 64;
    const fillText = vi.fn();
    const sample = { font: '', textAlign: '', textBaseline: '', fillStyle: '', fillText, getImageData: () => ({ data: alpha }) };
    vi.spyOn(document, 'createElement').mockReturnValue({ width: 0, height: 0, getContext: () => sample } as unknown as HTMLCanvasElement);
    const fillRect = vi.fn();
    const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, fillRect } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, '┌', 10, 20, { width: 16, height: 16 }, 20)).toBe(true);

    expect(fillText).toHaveBeenCalledWith('┌', .0, 8);
    expect(fillRect).toHaveBeenCalledWith(17, 27, 9, 2);
    expect(fillRect).toHaveBeenCalledWith(17, 29, 2, 7);
    expect(fillRect.mock.calls.some(([x, y, width, height]) => x <= 20 && x + width > 20 && y <= 34 && y + height > 34)).toBe(false);
    expect(fillRect.mock.calls.some(([x, y, width, height]) => x <= 20 && x + width > 20 && y <= 35 && y + height > 35)).toBe(false);
    expect(fillRect).not.toHaveBeenCalledWith(10, 27, 7, 1);
    expect(fillRect).not.toHaveBeenCalledWith(17, 20, 1, 7);
  });

  it.each(['─', '━', '═'])('repeats a native center-column profile across %s without a join dip', (chars) => {
    const alpha = new Uint8ClampedArray(24 * 16 * 4);
    for (let x = 0; x < 24; x++) alpha[(7 * 24 + x) * 4 + 3] = x === 8 ? 192 : 48;
    const sample = { font: '', textAlign: '', textBaseline: '', fillStyle: '', fillText: vi.fn(), getImageData: () => ({ data: alpha }) };
    vi.spyOn(document, 'createElement').mockReturnValue({ width: 0, height: 0, getContext: () => sample } as unknown as HTMLCanvasElement);
    const opacities: number[] = []; const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, measureText: () => ({ width: 16 }), fillRect: vi.fn(() => opacities.push(ctx.globalAlpha)) } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, chars, 10, 20, { width: 24, height: 16 }, 20)).toBe(true);

    expect(ctx.fillRect).toHaveBeenCalledWith(10, 27, 24, 1);
    expect(opacities).toContain(192 / 255);
    expect(ctx.fillRect.mock.calls.some(([x, y, width, height]) => y === 27 && (x !== 10 || width !== 24 || height !== 1))).toBe(false);
  });

  it('uses straight font profiles only at rounded-corner edges', () => {
    const width = 8; const height = 12;
    const bitmap = (points: Array<[number, number]>) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (const [x, y] of points) data[(y * width + x) * 4 + 3] = 255;
      return data;
    };
    const rounded = bitmap([
      ...[5, 6, 7].flatMap((y) => [4, 5, 6, 7].map((x) => [x, y] as [number, number])),
      ...[6, 7, 8, 9, 10].flatMap((y) => [4, 5].map((x) => [x, y] as [number, number])),
    ]);
    const horizontal = bitmap([...[5, 6].flatMap((y) => Array.from({ length: width }, (_, x) => [x, y] as [number, number]))]);
    const vertical = bitmap(Array.from({ length: height }, (_, y) => [[3, y] as [number, number], [4, y] as [number, number]]).flat());
    let sampled = '';
    const sample = { font: '', textAlign: '', textBaseline: '', fillStyle: '', fillText: vi.fn((chars: string) => { sampled = chars; }), getImageData: () => ({ data: ({ '╭': rounded, '─': horizontal, '│': vertical } as Record<string, Uint8ClampedArray>)[sampled] }) };
    vi.spyOn(document, 'createElement').mockReturnValue({ width: 0, height: 0, getContext: () => sample } as unknown as HTMLCanvasElement);
    const fillRect = vi.fn(); const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, measureText: () => ({ width }), fillRect } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, '╭', 10, 20, { width, height }, 20)).toBe(true);

    const covers = (x: number, y: number) => fillRect.mock.calls.some(([left, top, w, h]) => x >= left && x < left + w && y >= top && y < top + h);
    expect(covers(17, 25)).toBe(true);
    expect(covers(17, 26)).toBe(true);
    expect(covers(16, 27)).toBe(false);
    expect(covers(13, 31)).toBe(true);
  });

  it.each([
    { glyph: '╨', horizontal: '─', vertical: '║', hRows: [6], vColumns: [2, 5] },
    { glyph: '╔', horizontal: '═', vertical: '║', hRows: [5, 6], vColumns: [2, 5] },
  ])('matches the mixed-stroke edge references for $glyph', ({ glyph, horizontal, vertical, hRows, vColumns }) => {
    clearPseudographicCache();
    const width = 8; const height = 12;
    const bitmap = (segments: Array<{ points: Array<[number, number]>; alpha: number }>) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (const { points, alpha } of segments) for (const [x, y] of points) data[(y * width + x) * 4 + 3] = alpha;
      return data;
    };
    const line = (rows: number[]) => rows.flatMap((y) => Array.from({ length: width }, (_, x) => [x, y] as [number, number]));
    const stem = (columns: number[], from = 0, to = height - 1) => Array.from({ length: to - from + 1 }, (_, offset) => columns.map((x) => [x, from + offset] as [number, number])).flat();
    const masks: Record<string, Uint8ClampedArray> = {
      '╨': bitmap([{ points: line([6]).filter(([x]) => x >= 2 && x <= 5), alpha: 255 }, { points: stem([2, 5], 2, 6), alpha: 192 }]),
      '╔': bitmap([{ points: line([5, 6]).filter(([x]) => x >= 2), alpha: 192 }, { points: stem([2, 5], 5), alpha: 192 }]),
      '─': bitmap([{ points: line([6]), alpha: 255 }]), '═': bitmap([{ points: line([5, 6]), alpha: 192 }]),
      '│': bitmap([{ points: stem([3]), alpha: 255 }]), '║': bitmap([{ points: stem([2, 5]), alpha: 192 }]),
    };
    let sampled = '';
    const sample = { font: '', textAlign: '', textBaseline: '', fillStyle: '', fillText: vi.fn((chars: string) => { sampled = chars; }), getImageData: () => ({ data: masks[sampled] }) };
    vi.spyOn(document, 'createElement').mockReturnValue({ width: 0, height: 0, getContext: () => sample } as unknown as HTMLCanvasElement);
    const alphas: number[] = []; const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, measureText: () => ({ width }), fillRect: vi.fn(() => alphas.push(ctx.globalAlpha)) } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, glyph, 10, 20, { width, height }, 20)).toBe(true);

    expect(sample.fillText).toHaveBeenCalledWith(horizontal, expect.any(Number), expect.any(Number));
    expect(sample.fillText).toHaveBeenCalledWith(vertical, expect.any(Number), expect.any(Number));
    const covers = (x: number, y: number) => ctx.fillRect.mock.calls.some(([left, top, w, h]) => x >= left && x < left + w && y >= top && y < top + h);
    for (const y of hRows) {
      expect(covers(17, 20 + y)).toBe(true);
      if (glyph === '╨') expect(covers(10, 20 + y)).toBe(true);
    }
    for (const y of Array.from({ length: height }, (_, value) => value).filter((value) => !hRows.includes(value))) {
      expect(covers(17, 20 + y)).toBe(false);
      if (glyph === '╨') expect(covers(10, 20 + y)).toBe(false);
    }
    for (const x of vColumns) expect(covers(10 + x, glyph === '╨' ? 20 : 31)).toBe(true);
    expect(covers(13, glyph === '╨' ? 20 : 31)).toBe(false);
    expect(alphas).toContain(192 / 255);
  });

  it('preserves the native double-stem lane at the former left-arm cutoff', () => {
    clearPseudographicCache();
    const width = 10; const height = 12;
    const bitmap = (points: Array<[number, number]>) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (const [x, y] of points) data[(y * width + x) * 4 + 3] = 255;
      return data;
    };
    const line = (y: number, from = 0, to = width - 1) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, y] as [number, number]);
    const stem = (columns: number[], from = 0, to = height - 1) => Array.from({ length: to - from + 1 }, (_, i) => columns.map((x) => [x, from + i] as [number, number])).flat();
    const masks: Record<string, Uint8ClampedArray> = {
      '╨': bitmap([...stem([2, 6], 0, 8), ...line(8, 2, 7)]),
      '─': bitmap(line(8)), '║': bitmap(stem([2, 6])),
    };
    let sampled = '';
    const sample = { font: '', textAlign: '', textBaseline: '', fillStyle: '', fillText: vi.fn((chars: string) => { sampled = chars; }), getImageData: () => ({ data: masks[sampled] }) };
    vi.spyOn(document, 'createElement').mockReturnValue({ width: 0, height: 0, getContext: () => sample } as unknown as HTMLCanvasElement);
    const fillRect = vi.fn(); const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, measureText: () => ({ width }), fillRect } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, '╨', 10, 20, { width, height }, 20)).toBe(true);

    const covers = (x: number, y: number) => fillRect.mock.calls.some(([left, top, w, h]) => x >= left && x < left + w && y >= top && y < top + h);
    for (const y of [23, 25, 27]) expect(covers(12, y)).toBe(true);
    expect(covers(10, 25)).toBe(false);
    expect(covers(19, 28)).toBe(true);
  });

  it('extends a wide right-corner left arm up to, but not across, its double joint', () => {
    clearPseudographicCache();
    const width = 16; const height = 12;
    const bitmap = (points: Array<[number, number]>) => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (const [x, y] of points) data[(y * width + x) * 4 + 3] = 255;
      return data;
    };
    const rails = (rows: number[]) => rows.flatMap((y) => Array.from({ length: width }, (_, x) => [x, y] as [number, number]));
    const stem = (columns: number[]) => Array.from({ length: height - 5 }, (_, i) => columns.map((x) => [x, i + 5] as [number, number])).flat();
    const masks: Record<string, Uint8ClampedArray> = {
      '╗': bitmap([...rails([5, 7]).map(([x, y]) => [x, y] as [number, number]).filter(([x]) => x <= 9), ...stem([6, 9])]),
      '═': bitmap(rails([5, 7])), '║': bitmap(Array.from({ length: height }, (_, y) => [[6, y] as [number, number], [9, y] as [number, number]]).flat()),
    };
    let sampled = '';
    const sample = { font: '', textAlign: '', textBaseline: '', fillStyle: '', fillText: vi.fn((chars: string) => { sampled = chars; }), getImageData: () => ({ data: masks[sampled] }) };
    vi.spyOn(document, 'createElement').mockReturnValue({ width: 0, height: 0, getContext: () => sample } as unknown as HTMLCanvasElement);
    const fillRect = vi.fn(); const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, measureText: () => ({ width }), fillRect } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, '╗', 0, 0, { width, height }, 0)).toBe(true);

    const covers = (x: number, y: number) => fillRect.mock.calls.some(([left, top, w, h]) => x >= left && x < left + w && y >= top && y < top + h);
    for (const y of [5, 7]) { expect(covers(0, y)).toBe(true); expect(covers(5, y)).toBe(true); }
    for (const x of [6, 9]) expect(covers(x, 11)).toBe(true);
    expect(covers(8, 11)).toBe(false);
  });

  it.each([
    { glyph: '▀', height: 6, y: 20, blockHeight: 3 },
    { glyph: '▄', height: 6, y: 23, blockHeight: 3 },
    { glyph: '▀', height: 5, y: 20, blockHeight: 2 },
    { glyph: '▄', height: 5, y: 22, blockHeight: 3 },
  ])('fills the $glyph half across its cell at height $height', ({ glyph, height, y, blockHeight }) => {
    const fillRect = vi.fn(); const fillText = vi.fn();
    const ctx = { fillRect, fillText } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, glyph, 10.4, 20, { width: 7.2, height }, 20)).toBe(true);

    expect(fillRect).toHaveBeenCalledExactlyOnceWith(10, y, 8, blockHeight);
    expect(fillText).not.toHaveBeenCalled();
  });

  it.each([
    { glyph: '▌', width: 6, x: 10, blockWidth: 3 },
    { glyph: '▐', width: 6, x: 13, blockWidth: 3 },
    { glyph: '▌', width: 5, x: 10, blockWidth: 2 },
    { glyph: '▐', width: 5, x: 12, blockWidth: 3 },
  ])('fills the $glyph half across its cell at width $width', ({ glyph, width, x, blockWidth }) => {
    const fillRect = vi.fn(); const fillText = vi.fn();
    const ctx = { fillRect, fillText } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, glyph, 10, 20, { width, height: 7.2 }, 20)).toBe(true);

    expect(fillRect).toHaveBeenCalledExactlyOnceWith(x, 20, blockWidth, 8);
    expect(fillText).not.toHaveBeenCalled();
  });

  it('keeps half-blocks flush with each other and solid blocks at odd cell corners', () => {
    const fillRect = vi.fn(); const ctx = { fillRect } as unknown as CanvasRenderingContext2D;

    drawSeamlessPseudographic(ctx, '▐', 0, 0, { width: 5, height: 5 }, 0);
    drawSeamlessPseudographic(ctx, '▌', 5, 0, { width: 5, height: 5 }, 0);
    drawSeamlessPseudographic(ctx, '▄', 0, 5, { width: 5, height: 5 }, 5);
    drawSeamlessPseudographic(ctx, '▀', 0, 10, { width: 5, height: 5 }, 10);
    drawSeamlessPseudographic(ctx, '█', 5, 10, { width: 5, height: 5 }, 10);

    expect(fillRect.mock.calls).toEqual([
      [2, 0, 3, 5], [5, 0, 2, 5], [0, 7, 5, 3], [0, 10, 5, 2], [5, 10, 5, 5],
    ]);
    expect(fillRect.mock.calls[0][0] + fillRect.mock.calls[0][2]).toBe(fillRect.mock.calls[1][0]);
    expect(fillRect.mock.calls[2][1] + fillRect.mock.calls[2][3]).toBe(fillRect.mock.calls[3][1]);
    expect(fillRect.mock.calls[3][0] + fillRect.mock.calls[3][2]).toBe(fillRect.mock.calls[4][0]);
  });

  it('preserves native dash cadence, diagonals and unsupported characters', () => {
    const fillRect = vi.fn();
    const fillText = vi.fn(); const translate = vi.fn(); const scale = vi.fn(); const save = vi.fn(); const restore = vi.fn();
    const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, fillRect, fillText, translate, scale, save, restore, measureText: () => ({ width: 12 }) } as unknown as CanvasRenderingContext2D;
    expect(drawSeamlessPseudographic(ctx, '╱', 0, 0, { width: 8, height: 8 }, 0)).toBe(false);
    expect(drawSeamlessPseudographic(ctx, '┄', 2, 0, { width: 8, height: 8 }, 0)).toBe(true);
    expect(drawSeamlessPseudographic(ctx, 'A', 0, 0, { width: 8, height: 8 }, 0)).toBe(false);
    expect(translate).toHaveBeenCalledWith(2, 4);
    expect(scale).toHaveBeenCalledWith(8 / 12, 1);
    expect(fillText).toHaveBeenCalledWith('┄', 0, 0);
    expect(fillRect).not.toHaveBeenCalled();
  });
});
