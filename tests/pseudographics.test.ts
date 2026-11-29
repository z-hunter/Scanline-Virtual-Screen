import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawSeamlessPseudographic } from '../src/terminal/pseudographics.js';

afterEach(() => vi.restoreAllMocks());

describe('seamless pseudographics', () => {
  it('extends only the native arms of a corner while keeping its junction raster', () => {
    const alpha = new Uint8ClampedArray(8 * 8 * 4);
    for (let y = 3; y <= 4; y++) for (let x = 3; x < 8; x++) alpha[(y * 8 + x) * 4 + 3] = 255;
    for (let y = 3; y < 8; y++) for (let x = 3; x <= 4; x++) alpha[(y * 8 + x) * 4 + 3] = 255;
    const fillText = vi.fn();
    const sample = { font: '', textAlign: '', textBaseline: '', fillStyle: '', fillText, getImageData: () => ({ data: alpha }) };
    vi.spyOn(document, 'createElement').mockReturnValue({ width: 0, height: 0, getContext: () => sample } as unknown as HTMLCanvasElement);
    const fillRect = vi.fn();
    const ctx = { font: '16px test', fillStyle: '#fff', globalAlpha: 1, fillRect } as unknown as CanvasRenderingContext2D;

    expect(drawSeamlessPseudographic(ctx, '┌', 10, 20, { width: 8, height: 8 }, 20)).toBe(true);

    expect(fillText).toHaveBeenCalledWith('┌', .0, 4);
    expect(fillRect).toHaveBeenCalledWith(13, 23, 5, 2);
    expect(fillRect).toHaveBeenCalledWith(13, 25, 2, 3);
    expect(fillRect).not.toHaveBeenCalledWith(10, 23, 3, 1);
    expect(fillRect).not.toHaveBeenCalledWith(13, 20, 1, 3);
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
