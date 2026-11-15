import { describe, expect, it, vi } from 'vitest';
import { breathingExpansion, channelSwitchProgress, CRTFilter, crtEffectMask, glowBlurParameters, glowBufferSize, persistenceDecay, phosphorMaskScale } from '../src/core/CRTFilter.js';
import { DEFAULT_CRT_SETTINGS } from '../src/core/defaults.js';

describe('CRT helpers', () => {
  it('decays phosphor history by elapsed time rather than render frames', () => {
    expect(persistenceDecay(1, 1 / 60).decay).toBeCloseTo(0.99432, 5);
    expect(persistenceDecay(1, 1).decay).toBeLessThan(0.72);
  });

  it('compiles only the enabled heavy CRT effects', () => {
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 0, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(0);
    expect(crtEffectMask({ persistence: 1, bloom: 0, glow: 0, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(1);
    expect(crtEffectMask({ persistence: 0, bloom: 1, glow: 0, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(2);
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 1, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(4);
    expect(crtEffectMask({ persistence: 1, bloom: 1, glow: 1, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(7);
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 0, imperfectSignal: 1, humBar: 0, channelSwitchEffect: false })).toBe(8);
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 0, imperfectSignal: 0, humBar: 1, channelSwitchEffect: false })).toBe(16);
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 0, imperfectSignal: 0, humBar: 0, channelSwitchEffect: true })).toBe(32);
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 0, ambientGlassLight: 1, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(64);
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 0, bezelHighlight: 1, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(256);
    expect(crtEffectMask({ persistence: 0, bloom: 0, glow: 0, reflexBar: 1, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false })).toBe(512);
    expect(crtEffectMask({ persistence: 0, glow: 0, imperfectSignal: 0, humBar: 0, channelSwitchEffect: false, reflexBarEnabled: false, reflexBar: 1 })).toBe(0);
  });

  it('keeps final image correction out of HV breathing geometry', () => {
    expect(breathingExpansion(0.5, 1)).toBeCloseTo(0.0276);
    expect(breathingExpansion(Number.NaN, 1)).toBeCloseTo(0.010272);
  });

  it('defers the luma readback and uses one cached scale for the next frame', () => {
    let lumaByte = 191;
    const readPixels = vi.fn((_x: number, _y: number, _width: number, _height: number, _format: number, _type: number, pixel: Uint8Array) => { pixel[0] = lumaByte; });
    const filter = Object.assign(Object.create(CRTFilter.prototype), {
      gl: { FRAMEBUFFER: 3, RGBA: 1, UNSIGNED_BYTE: 2, bindFramebuffer: vi.fn(), readPixels },
      lumaFbo: {},
      sourceLuma: 0,
      lumaReadback: new Uint8Array(4),
      pendingLumaReadback: true,
    }) as CRTFilter;
    const updateRasterScale = (filter as unknown as { updateRasterScale(settings: typeof DEFAULT_CRT_SETTINGS): void }).updateRasterScale;
    const settings = { ...DEFAULT_CRT_SETTINGS, breathing: 0.5 };

    updateRasterScale.call(filter, settings);

    expect(readPixels).toHaveBeenCalledOnce();
    expect((filter as unknown as { sourceLuma: number }).sourceLuma).toBe(191 / 255);
    expect((filter as unknown as { rasterScale: number }).rasterScale).toBeCloseTo(1.03 - (0.004 + (191 / 255) * 0.038) * 1.2 * 0.5);
    expect((filter as unknown as { pendingLumaReadback: boolean }).pendingLumaReadback).toBe(false);

    lumaByte = 64;
    (filter as unknown as { pendingLumaReadback: boolean }).pendingLumaReadback = true;
    updateRasterScale.call(filter, { ...settings, crtEmulation: false });
    expect(readPixels).toHaveBeenCalledOnce();
    expect((filter as unknown as { pendingLumaReadback: boolean }).pendingLumaReadback).toBe(true);
    expect((filter as unknown as { rasterScale: number }).rasterScale).toBe(1);

    updateRasterScale.call(filter, settings);
    expect(readPixels).toHaveBeenCalledTimes(2);
    expect((filter as unknown as { sourceLuma: number }).sourceLuma).toBe(64 / 255);
  });

  it('eases the channel switch roll to a complete screen turn', () => {
    expect(channelSwitchProgress(100, 100)).toBe(0);
    expect(channelSwitchProgress(100, 310)).toBe(0.5);
    expect(channelSwitchProgress(100, 520)).toBe(1);
  });

  it('keeps the minimum Glow continuous without making it wide', () => {
    expect(glowBlurParameters(1)).toEqual({ passPairs: 3, spread: 0.75 });
    expect(glowBlurParameters(6)).toEqual({ passPairs: 6, spread: 2 });
    expect(glowBlurParameters(24)).toEqual({ passPairs: 8, spread: 8 });
  });

  it('uses half-resolution textures only for Glow', () => {
    expect(glowBufferSize(1024, 768)).toEqual({ width: 512, height: 384 });
    expect(glowBufferSize(420, 300)).toEqual({ width: 210, height: 150 });
    expect(glowBufferSize(1, 1)).toEqual({ width: 1, height: 1 });
  });

  it('keeps default CRT parameters without the removed hum setting', () => {
    expect(DEFAULT_CRT_SETTINGS.curvature).toBe(0.13);
    expect(DEFAULT_CRT_SETTINGS.scanlineCount).toBe(270);
    expect(DEFAULT_CRT_SETTINGS.breathing).toBe(0.5);
    expect(DEFAULT_CRT_SETTINGS.scanlineIntensity).toBe(0.5);
    expect(DEFAULT_CRT_SETTINGS.beamModulation).toBe(0.5);
    expect(DEFAULT_CRT_SETTINGS.imperfectSignal).toBe(0);
    expect(DEFAULT_CRT_SETTINGS.humBar).toBe(0);
    expect(DEFAULT_CRT_SETTINGS.ambientGlassLight).toBe(0);
    expect(DEFAULT_CRT_SETTINGS.bezelHighlight).toBe(0.35);
    expect(DEFAULT_CRT_SETTINGS.bezelThickness).toBe(0);
    expect(DEFAULT_CRT_SETTINGS.reflexBarEnabled).toBe(false);
    expect(DEFAULT_CRT_SETTINGS.reflexBar).toBe(0.35);
    expect(DEFAULT_CRT_SETTINGS.reflexBarPosY).toBe(0.09);
    expect(DEFAULT_CRT_SETTINGS.reflexBarWidth).toBe(1);
    expect(DEFAULT_CRT_SETTINGS.reflexBarHeight).toBe(0.23);
    expect(DEFAULT_CRT_SETTINGS.channelSwitchEffect).toBe(true);
    expect(DEFAULT_CRT_SETTINGS.glow).toBe(1);
    expect(DEFAULT_CRT_SETTINGS.glowRadius).toBe(3);
    expect(DEFAULT_CRT_SETTINGS.persistence).toBe(0.9);
    expect(DEFAULT_CRT_SETTINGS.persistenceEnergy).toBe(0.09);
    expect(DEFAULT_CRT_SETTINGS.persistenceIntensity).toBe(1.8);
    expect(DEFAULT_CRT_SETTINGS.imageBrightness).toBe(1);
    expect(DEFAULT_CRT_SETTINGS.imageContrast).toBe(1);
    expect(DEFAULT_CRT_SETTINGS.backgroundDesaturation).toBe(0.5);
    expect(DEFAULT_CRT_SETTINGS.bloomAlgorithm).toBe('spiral');
    expect(DEFAULT_CRT_SETTINGS.colorMode).toBe('color');
    expect(DEFAULT_CRT_SETTINGS.maskType).toBe('off');
    expect(DEFAULT_CRT_SETTINGS.maskStrength).toBe(0.3);
    expect(DEFAULT_CRT_SETTINGS.cursorStyle).toBe('block');
    expect(DEFAULT_CRT_SETTINGS.cursorBlink).toBe(true);
    expect(DEFAULT_CRT_SETTINGS.cursorBrightness).toBe(0);
    expect(DEFAULT_CRT_SETTINGS.crtEmulation).toBe(true);
    expect(DEFAULT_CRT_SETTINGS.pixelSmoothing).toBe(true);
    expect(DEFAULT_CRT_SETTINGS.aberration).toBe(0);
    expect(DEFAULT_CRT_SETTINGS.aberrationFalloff).toBe(2);
  });

  it('uses an integer phosphor scale near 640 triads across', () => {
    expect(phosphorMaskScale(1920)).toBe(1);
    expect(phosphorMaskScale(3840)).toBe(2);
    expect(phosphorMaskScale(5760)).toBe(3);
    expect(phosphorMaskScale(1)).toBe(1);
    expect(phosphorMaskScale(9999)).toBe(3);
  });

  it('controls source pixel smoothing independently from anti-moiré', () => {
    const calls: number[] = [];
    const gl = {
      FRAMEBUFFER: 0, ARRAY_BUFFER: 1, FLOAT: 2, TEXTURE0: 3, TEXTURE_2D: 4,
      TEXTURE_MIN_FILTER: 5, TEXTURE_MAG_FILTER: 6, NEAREST: 7, LINEAR: 8, TRIANGLES: 9,
      bindFramebuffer: () => undefined, viewport: () => undefined, useProgram: () => undefined,
      enableVertexAttribArray: () => undefined, bindBuffer: () => undefined,
      vertexAttribPointer: () => undefined, activeTexture: () => undefined, bindTexture: () => undefined,
      texParameteri: (_target: number, _pname: number, value: number) => calls.push(value),
      uniform1i: () => undefined, uniform1f: () => undefined, drawArrays: () => undefined,
    } as unknown as WebGLRenderingContext;
    const filter = Object.assign(Object.create(CRTFilter.prototype), {
      gl, program: {}, buffer: {}, texture: {}, previousTexture: {}, canvas: { width: 1, height: 1 },
      positionLocation: 0, texCoordLocation: 0, imageLocation: null,
      imageBrightnessLocation: null, imageContrastLocation: null,
    }) as CRTFilter;

    (filter as any).setSourceSampling(false);

    expect(calls).toEqual([gl.NEAREST, gl.NEAREST, gl.NEAREST, gl.NEAREST]);
  });
});
