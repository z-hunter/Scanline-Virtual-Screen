import { afterEach, describe, expect, it, vi } from 'vitest';
import { Terminal } from '@xterm/xterm';
import { accessibleTextColor, canvasFont, canvasFontLoad, fontCellSize, loadCanvasFont, terminalAverageLuma, terminalContentOffset, terminalDimensions, TerminalRenderer } from '../src/terminal/TerminalRenderer.js';
import { colorProfile } from '../src/core/color-profiles.js';
import { DEFAULT_CRT_SETTINGS } from '../src/core/defaults.js';

afterEach(() => vi.restoreAllMocks());

describe('TerminalRenderer', () => {
  it('accepts host-provided text highlight ranges', () => {
    const renderer = new TerminalRenderer();
    expect(() => renderer.setTextHighlights([{ line: 1, startColumn: 2, endColumn: 5 }], 0)).not.toThrow();
  });

  it('chooses readable text colors for search highlights', () => {
    expect(accessibleTextColor('#ffffff', '#000000')).toBe('#ffffff');
    expect(accessibleTextColor('#ffffff', '#ffd05c')).toBe('#000000');
    expect(accessibleTextColor('#000000', '#ffd05c')).toBe('#000000');
  });

  it('uses a readable foreground under a block cursor', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(function (this: { fillStyle: string }, text: string) { return [text, this.fillStyle]; }), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = { getChars: () => 'A', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 1, rows: 1, options: {}, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(80, 40); renderer.bindTerminal(terminal as never);
    renderer.draw(0, DEFAULT_CRT_SETTINGS);
    const cursorCall = context.fillRect.mock.calls.findIndex((call) => call[2] === 8 && call[3] === 8);
    expect(cursorCall).toBeGreaterThanOrEqual(0);
    expect(context.fillRect.mock.invocationCallOrder[cursorCall]).toBeLessThan(context.fillText.mock.invocationCallOrder[0]);
    expect(context.fillText.mock.results.map((result) => result.value)).toContainEqual(['A', '#000000']);
  });

  it('forwards xterm scroll events to the bound callback', () => {
    let scrolled: (viewportY: number) => void = () => {};
    const terminal = {
      onCursorMove: () => ({ dispose() {} }),
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: (listener: (viewportY: number) => void) => { scrolled = listener; return { dispose() {} }; },
    };
    const onScroll = vi.fn();
    new TerminalRenderer().bindTerminal(terminal as never, onScroll);
    scrolled(42);
    expect(onScroll).toHaveBeenCalledWith(42);
  });

  it('centers the rendered grid after cell dimensions are rounded', () => {
    expect(terminalContentOffset(100, 103, 8, 8, { width: 10, height: 10 })).toEqual({ x: 10, y: 11 });
  });

  it('clips each row to the exact cleared row bounds and restores the context', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = { getChars: () => 'A', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    let parsed = () => {};
    const terminal = { cols: 1, rows: 1, options: {}, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: (listener: () => void) => { parsed = listener; return { dispose() {} }; }, onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(80, 40); renderer.bindTerminal(terminal as never);

    renderer.draw(0, DEFAULT_CRT_SETTINGS);

    const clear = context.fillRect.mock.calls.find((call) => call[0] === 0 && call[1] === 15 && call[2] === 80);
    expect(context.rect).toHaveBeenCalledTimes(1);
    expect(context.rect).toHaveBeenCalledWith(...clear!);
    expect(context.save).toHaveBeenCalledTimes(1);
    expect(context.clip).toHaveBeenCalledTimes(1);
    expect(context.restore).toHaveBeenCalledTimes(1);

    context.save.mockClear(); context.restore.mockClear(); context.fillText.mockImplementation(() => { throw new Error('draw failure'); }); parsed();
    expect(() => renderer.draw(.1, DEFAULT_CRT_SETTINGS)).toThrow('draw failure');
    expect(context.restore).toHaveBeenCalledTimes(1);
  });

  it('uses window pixels for aspect-constrained physical modes', () => {
    const output = document.createElement('canvas'); output.width = 1234; output.height = 567;
    for (const id of ['physical-4x3', 'physical-8x5']) {
      const renderer = new TerminalRenderer();
      renderer.resizeSource(output.width, output.height);
      expect(renderer.sourceCanvas).toMatchObject({ width: 1234, height: 567 });
    }
  });

  it('tracks a scroll transition and cancels it safely', () => {
    const context = { drawImage: vi.fn(), clearRect: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const normal = { viewportY: 0, baseY: 0 };
    const terminal = {
      buffer: { active: normal, normal },
      onCursorMove: () => ({ dispose() {} }),
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: () => ({ dispose() {} }),
    };
    const renderer = new TerminalRenderer();
    renderer.resizeSource(80, 40);
    renderer.bindTerminal(terminal as never);

    expect(renderer.beginBufferScroll(0, 1)).toBe(true);
    expect(renderer.isScrollAnimating).toBe(true);
    expect(renderer.consumeScrollStart()).toBe(true);
    context.drawImage.mockClear();
    renderer.cancelScroll();
    expect(renderer.isScrollAnimating).toBe(false);
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it('retargets scrollback without replacing its source snapshot', () => {
    const context = { drawImage: vi.fn(), clearRect: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const normal = { viewportY: 0, baseY: 0 };
    const terminal = {
      buffer: { active: normal, normal },
      onCursorMove: () => ({ dispose() {} }),
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: () => ({ dispose() {} }),
    };
    const renderer = new TerminalRenderer();
    renderer.resizeSource(80, 40);
    renderer.bindTerminal(terminal as never);
    renderer.beginBufferScroll(0, 3);
    context.drawImage.mockClear();

    renderer.beginBufferScroll(3, 6);

    expect(renderer.isScrollAnimating).toBe(true);
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it('snaps a saturated region backlog instead of retargeting past its clip', () => {
    const context = { drawImage: vi.fn(), clearRect: vi.fn() };
    vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const alternate = {};
    const terminal = {
      rows: 6,
      buffer: { active: alternate },
      onCursorMove: () => ({ dispose() {} }),
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: () => ({ dispose() {} }),
    };
    const renderer = new TerminalRenderer();
    renderer.resizeSource(80, 120);
    renderer.bindTerminal(terminal as never);

    for (let count = 0; count < 5; count += 1) expect(renderer.beginRegionScroll({ deltaRows: 1, topRow: 0, bottomRow: 6 })).toBe(true);
    expect(renderer.beginRegionScroll({ deltaRows: 1, topRow: 0, bottomRow: 6 })).toBe(false);
    expect(renderer.isScrollAnimating).toBe(false);
  });

  it('captures the current frame for an incompatible scroll direction', () => {
    const context = { drawImage: vi.fn(), clearRect: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const normal = { viewportY: 0, baseY: 0 };
    const terminal = {
      buffer: { active: normal, normal },
      onCursorMove: () => ({ dispose() {} }),
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: () => ({ dispose() {} }),
    };
    const renderer = new TerminalRenderer();
    renderer.resizeSource(80, 40);
    renderer.bindTerminal(terminal as never);
    renderer.beginBufferScroll(0, 3);
    context.drawImage.mockClear();

    renderer.beginBufferScroll(3, 0);

    expect(renderer.isScrollAnimating).toBe(true);
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    expect(context.drawImage.mock.calls[0][0]).not.toBe(renderer.compositedCanvas);
    expect(context.drawImage.mock.calls[0][0]).toBe((renderer as unknown as { scrollFrameCanvas: HTMLCanvasElement }).scrollFrameCanvas);
    expect((renderer as unknown as { scrollTransition: { fromPosition?: number } }).scrollTransition?.fromPosition).toBeCloseTo(0, 1);
  });

  it('redraws only a changed terminal row', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = (chars: string) => ({ getChars: () => chars, getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false });
    const rows = [[cell('A'), cell('B')], [cell('C'), cell('D')]]; let parsed = () => {};
    const terminal = { cols: 2, rows: 2, options: {}, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell(''), getLine: (row: number) => ({ getCell: (column: number) => rows[row]?.[column] }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: (listener: () => void) => { parsed = listener; return { dispose() {} }; }, onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(80, 40); renderer.bindTerminal(terminal as never);
    expect(renderer.hasMeasuredLuma).toBe(false);
    expect(renderer.draw(0, DEFAULT_CRT_SETTINGS)).toBe(true); context.fillText.mockClear();
    expect(renderer.hasMeasuredLuma).toBe(true);
    rows[0][0] = cell('X'); parsed();
    expect(renderer.draw(.1, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(context.fillText).toHaveBeenCalledTimes(2);
  });

  it('renders static text attributes and decorations', () => {
    const fillRect = vi.fn();
    const fillText = vi.fn();
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect, fillText, save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = {
      getChars: () => 'A', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0,
      isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false,
      isInverse: () => false, isDim: () => false, isInvisible: () => false,
      isBold: () => 1, isItalic: () => 1, isUnderline: () => 1, isStrikethrough: () => 1, isOverline: () => 1,
    };
    const terminal = { cols: 1, rows: 1, options: {}, _core: { coreService: { isCursorHidden: true } }, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(20, 20); renderer.bindTerminal(terminal as never);

    renderer.draw(0, DEFAULT_CRT_SETTINGS);

    expect(context.font).toMatch(/^italic bold 16px/);
    expect(fillText).toHaveBeenCalledWith('A', expect.any(Number), expect.any(Number), expect.any(Number));
    expect(fillRect.mock.calls.filter((call) => call[2] === 8 && call[3] === 1)).toHaveLength(3);
  });

  it('redraws when only a text attribute changes', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    let bold = false;
    const cell = { getChars: () => 'A', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false, isBold: () => Number(bold), isItalic: () => 0, isUnderline: () => 0, isStrikethrough: () => 0, isOverline: () => 0 };
    let parsed = () => {};
    const terminal = { cols: 1, rows: 1, options: {}, _core: { coreService: { isCursorHidden: true } }, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: (listener: () => void) => { parsed = listener; return { dispose() {} }; }, onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(20, 20); renderer.bindTerminal(terminal as never);

    renderer.draw(0, DEFAULT_CRT_SETTINGS); context.fillText.mockClear(); bold = true; parsed();

    expect(renderer.draw(.1, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(context.fillText).toHaveBeenCalledTimes(1);
    expect(context.font).toMatch(/^bold 16px/);
  });

  it('renders attributes from a real xterm buffer', async () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const terminal = new Terminal({ cols: 4, rows: 1 });
    await new Promise<void>((resolve) => terminal.write('\x1b[1;3;4;9;53mA', resolve));
    const renderer = new TerminalRenderer(); renderer.resizeSource(40, 20); renderer.bindTerminal(terminal);

    expect(renderer.draw(0, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(context.font).toMatch(/^italic bold 16px/);
  });

  it.each(['│', '▎'])('repeats the measured vertical raster through the cell for %s', (chars) => {
    const pixels = new Uint8ClampedArray(8 * 4); pixels[2 * 4 + 3] = 128; pixels[3 * 4 + 3] = 128; pixels[5 * 4 + 3] = 255; pixels[6 * 4 + 3] = 255;
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), getImageData: vi.fn(() => ({ data: pixels })), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = { getChars: () => chars, getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 1, rows: 1, options: {}, _core: { coreService: { isCursorHidden: true } }, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(20, 20); renderer.bindTerminal(terminal as never);

    expect(renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, cellHeightAdjustment: 2 })).toBe(true);
    expect(context.fillText).toHaveBeenCalledTimes(1); // profile extraction canvas
    expect(context.getImageData).toHaveBeenCalledWith(0, 6, 8, 1);
    expect(context.fillRect).toHaveBeenCalledWith(8, 4, 2, 12);
    expect(context.fillRect).toHaveBeenCalledWith(11, 4, 2, 12);
  });

  it('keeps native font drawing when seamless pseudographics are disabled', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = { getChars: () => '─', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 1, rows: 1, options: {}, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };

    const renderer = new TerminalRenderer(); renderer.resizeSource(20, 20); renderer.bindTerminal(terminal as never);
    renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, seamlessPseudographics: false });

    expect(context.fillText).toHaveBeenCalledWith('─', expect.any(Number), expect.any(Number), expect.any(Number));
  });

  it.each(['▀', '▄', '▌', '▐'])('keeps native %s drawing when seamless pseudographics are disabled', (chars) => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = { getChars: () => chars, getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 1, rows: 1, options: {}, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(20, 20); renderer.bindTerminal(terminal as never);

    renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, seamlessPseudographics: false });

    expect(context.fillText).toHaveBeenCalledWith(chars, expect.any(Number), expect.any(Number), expect.any(Number));
  });

  it('keeps native vertical glyph drawing when seamless pseudographics are disabled', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = { getChars: () => '│', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 1, rows: 1, options: {}, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(20, 20); renderer.bindTerminal(terminal as never);

    renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, seamlessPseudographics: false });

    expect(context.fillText).toHaveBeenCalledWith('│', expect.any(Number), expect.any(Number), expect.any(Number));
  });

  it('redraws when a cell changes color mode with the same numeric colors', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    let rgb = true;
    const cell = { getChars: () => 'A', getWidth: () => 1, getFgColor: () => 1, getBgColor: () => 2, isFgRGB: () => rgb, isBgRGB: () => rgb, isFgPalette: () => !rgb, isBgPalette: () => !rgb, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    let parsed = () => {};
    const terminal = { cols: 1, rows: 1, options: {}, _core: { coreService: { isCursorHidden: true } }, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: (listener: () => void) => { parsed = listener; return { dispose() {} }; }, onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(80, 40); renderer.bindTerminal(terminal as never);

    expect(renderer.draw(0, DEFAULT_CRT_SETTINGS)).toBe(true);
    context.fillText.mockClear();
    rgb = false;
    parsed();
    expect(renderer.draw(.1, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(context.fillText).toHaveBeenCalledTimes(1);
  });

  it('memoizes fontCellSize and reuses measurement context when none is supplied', () => {
    const measureTextSpy = vi.fn().mockReturnValue({ width: 10, fontBoundingBoxAscent: 12, fontBoundingBoxDescent: 3 });
    const mockCtx = { font: '', measureText: measureTextSpy };
    const createElementSpy = vi.spyOn(document, 'createElement').mockReturnValue({
      getContext: vi.fn().mockReturnValue(mockCtx),
    } as unknown as HTMLCanvasElement);

    const size1 = fontCellSize(14, 'CustomTestFont');
    expect(size1).toEqual({ width: 10, height: 15 });
    const size2 = fontCellSize(14, 'CustomTestFont');
    expect(size2).toEqual({ width: 10, height: 15 });

    // Repeated call with same font should hit cache and not call measureText or createElement again
    expect(measureTextSpy).toHaveBeenCalledTimes(1);
    createElementSpy.mockRestore();
  });

  it('registers native font bytes for canvas rendering', async () => {
    const add = vi.fn();
    const face = { load: vi.fn().mockResolvedValue('loaded-face') };
    const FontFaceMock = vi.fn(function FontFaceMock() { return face; });
    const fonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    vi.stubGlobal('FontFace', FontFaceMock);
    Object.defineProperty(document, 'fonts', { configurable: true, value: { add } });
    await loadCanvasFont('Native Test Font', [0, 1, 2]);
    expect(FontFaceMock).toHaveBeenCalledWith('Native Test Font', expect.any(Uint8Array));
    expect(add).toHaveBeenCalledWith('loaded-face');
    expect(canvasFontLoad('Native Test Font')).toBeDefined();
    if (fonts) Object.defineProperty(document, 'fonts', fonts);
  });

  it('caches native font loading, including the loader promise', async () => {
    const loader = vi.fn().mockResolvedValue(null);
    const first = canvasFontLoad('In-flight Font', loader)!;
    const second = canvasFontLoad('In-flight Font', vi.fn())!;
    expect(second).toBe(first);
    await first;
    expect(loader).toHaveBeenCalledTimes(1);
    expect(canvasFontLoad('In-flight Font')).toBe(first);
  });

  it('drops a rejected native font load so the next attempt can retry', async () => {
    const failed = canvasFontLoad('Retry Font', () => Promise.reject(new Error('load failed')))!;
    await expect(failed).rejects.toThrow('load failed');
    expect(canvasFontLoad('Retry Font')).toBeUndefined();
    const retry = canvasFontLoad('Retry Font', () => Promise.resolve(null));
    expect(retry).toBeDefined();
    await retry;
  });

  it('applies cell size adjustments without allowing zero-sized cells', () => {
    const context = { font: '', measureText: () => ({ width: 10, fontBoundingBoxAscent: 12, fontBoundingBoxDescent: 3 }) };
    expect(fontCellSize(14, 'AdjustedFont', context as unknown as CanvasRenderingContext2D, 4, -2)).toEqual({ width: 14, height: 13 });
    expect(fontCellSize(14, 'AdjustedFont', context as unknown as CanvasRenderingContext2D, -20, -20)).toEqual({ width: 1, height: 1 });
  });

  it('uses adjusted cells for terminal dimensions and mouse mapping', () => {
    const base = terminalDimensions(400, 400, 16, 'MouseFont');
    const adjusted = terminalDimensions(400, 400, 16, 'MouseFont', 5, 4);
    expect(adjusted.cols).toBeLessThan(base.cols);
    expect(adjusted.rows).toBeLessThan(base.rows);

    const cell = { getChars: () => '', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 5, rows: 5, buffer: { active: { getNullCell: () => cell } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer();
    renderer.resizeSource(100, 100);
    renderer.bindTerminal(terminal as never);
    const output = document.createElement('canvas'); output.width = 100; output.height = 100;
    vi.spyOn(output, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    const unadjusted = renderer.cellAtPoint(30, 10, output, { ...DEFAULT_CRT_SETTINGS, consoleFont: 'MouseFont', cellWidthAdjustment: 0, cellHeightAdjustment: 0 });
    const widened = renderer.cellAtPoint(30, 10, output, { ...DEFAULT_CRT_SETTINGS, consoleFont: 'MouseFont', cellWidthAdjustment: 5, cellHeightAdjustment: 4 });
    expect(widened?.col).not.toBe(unadjusted?.col);
  });

  it('maps source pixels and terminal cells through the last rendered breathing scale', () => {
    const renderer = new TerminalRenderer();
    renderer.resizeSource(100, 100);
    const cell = { getChars: () => '', getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 100, rows: 100, buffer: { active: { getNullCell: () => cell } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    renderer.bindTerminal(terminal as never);
    const output = document.createElement('canvas'); output.width = 100; output.height = 100;
    vi.spyOn(output, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    const cases = [
      { x: 50, y: 50, curvature: 0.13, luma: 0.12, breathing: 0.5, expected: { x: 50, y: 50 } },
      { x: 90, y: 50, curvature: 0.13, luma: 0.12, breathing: 0.5, expected: { x: 91.52748928, y: 50 } },
      { x: 90, y: 90, curvature: 0.25, luma: 0.5, breathing: 0.5, expected: { x: 93.064950404, y: 94.00251271173423 } },
      { x: 90, y: 90, curvature: 0.13, luma: 1, breathing: 0.5, expected: { x: 91.40971442866652, y: 91.83818892544389 } },
      { x: 90, y: 50, curvature: 0.13, luma: 0.5, breathing: 0, expected: { x: 90.52, y: 50 } },
      { x: 75, y: 65, curvature: 0.13, luma: 0.5, breathing: 0, expected: { x: 75.38581128802451, y: 65.35412417474109 } },
    ];
    const cellSize = fontCellSize(1, DEFAULT_CRT_SETTINGS.consoleFont, undefined, 0, 0, DEFAULT_CRT_SETTINGS.fallbackFont);
    const offset = terminalContentOffset(100, 100, terminal.cols, terminal.rows, cellSize);
    for (const { x, y, curvature, luma, breathing, expected } of cases) {
      const rasterScale = breathing > 0 ? 1.03 - (0.004 + luma * 0.038) * 1.2 * breathing : 1;
      const settings = { ...DEFAULT_CRT_SETTINGS, consoleFontSize: 1, curvature, breathing };
      renderer.setRasterScale(rasterScale);
      const sourcePoint = renderer.sourcePointAt(x, y, output, settings)!;
      expect(sourcePoint.x).toBeCloseTo(expected.x, 8);
      expect(sourcePoint.y).toBeCloseTo(expected.y, 8);
      expect(renderer.cellAtPoint(x, y, output, settings)?.col).toBe(Math.floor((expected.x - offset.x) / cellSize.width) + 1);
      expect(renderer.cellAtPoint(x, y, output, settings)?.row).toBe(Math.floor((expected.y - offset.y) / cellSize.height) + 1);
    }
    renderer.setRasterScale(1.25);
    const settings = { ...DEFAULT_CRT_SETTINGS, consoleFontSize: 1, curvature: 0, breathing: 0.5 };
    expect(renderer.sourcePointAt(4, 50, output, { ...settings, bezelThickness: 10 })).toEqual({ x: -7.5, y: 50 });
    expect(renderer.sourcePointAt(75, 50, output, { ...settings, crtEmulation: false })).toEqual({ x: 75, y: 50 });
  });

  it('uses the full source raster for breathing luma, not a single glyph cell', () => {
    const cell = { getChars: () => 'X', getWidth: () => 1, getFgColor: () => 0xffffff, getBgColor: () => 0, isFgRGB: () => true, isBgRGB: () => true, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false };
    const terminal = { cols: 1, rows: 1, buffer: { active: { viewportY: 0, getNullCell: () => cell, getLine: () => ({ getCell: () => cell }) } } };
    expect(terminalAverageLuma(terminal as never, colorProfile('dos-vga'), { width: 100, height: 100, cellWidth: 10, cellHeight: 10, padding: 0 })).toBeCloseTo(0.0008);
  });

  it('renders cursor according to terminal cursor options', () => {
    const fillRectSpy = vi.fn();
    const fillTextSpy = vi.fn();
    const context = {
      fillStyle: '',
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'middle',
      fillRect: fillRectSpy,
      fillText: fillTextSpy,
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
      measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = (chars: string) => ({ getChars: () => chars, getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false });
    const rows = [[cell('A'), cell('B')]];
    const terminal = {
      cols: 2,
      rows: 1,
      options: {},
      buffer: {
        active: {
          viewportY: 0,
          baseY: 0,
          cursorX: 0,
          cursorY: 0,
          getNullCell: () => cell(''),
          getLine: (row: number) => ({ getCell: (column: number) => rows[row]?.[column] }),
        },
      },
      onCursorMove: () => ({ dispose() {} }),
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: () => ({ dispose() {} }),
    };

    const renderer = new TerminalRenderer();
    renderer.resizeSource(80, 40);
    renderer.bindTerminal(terminal as never);

    // Test 'underline'
    fillRectSpy.mockClear();
    renderer.markDirty();
    renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, cursorStyle: 'underline' });
    const underlineCall = fillRectSpy.mock.calls.find((call) => call[2] === 8 && call[3] === 2);
    expect(underlineCall).toBeDefined();

    // Terminal state overrides the persisted style while an application controls it.
    fillRectSpy.mockClear();
    terminal.options.cursorStyle = 'bar';
    renderer.markDirty();
    renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, cursorStyle: 'block' });
    const barCall = fillRectSpy.mock.calls.find((call) => call[2] === 3 && call[3] === 10);
    expect(barCall).toBeDefined();

    // Test 'block'
    fillRectSpy.mockClear();
    renderer.markDirty();
    terminal.options.cursorStyle = 'block';
    renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, cursorStyle: 'underline' });
    const blockCall = fillRectSpy.mock.calls.find((call) => call[2] === 8 && call[3] === 8);
    expect(blockCall).toBeDefined();
    terminal.options.cursorBlink = false;
    renderer.setFocused(true);
    expect(renderer.isCursorBlinkActive()).toBe(false);
  });

  it('does not blink cursor while moving or typing, and only blinks when stationary', () => {
    const fillRectSpy = vi.fn();
    const context = {
      fillStyle: '',
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'middle',
      fillRect: fillRectSpy,
      fillText: vi.fn(),
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
      measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = (chars: string) => ({ getChars: () => chars, getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false });
    const rows = [[cell('A'), cell('B'), cell('C'), cell('D'), cell('E')]];
    let onCursorMoveCallback = () => {};
    const terminalBuffer = {
      viewportY: 0,
      baseY: 0,
      cursorX: 0,
      cursorY: 0,
      getNullCell: () => cell(''),
      getLine: (row: number) => ({ getCell: (column: number) => rows[row]?.[column] }),
    };
    const terminal = {
      cols: 5,
      rows: 1,
      options: {},
      buffer: { active: terminalBuffer },
      onCursorMove: (cb: () => void) => { onCursorMoveCallback = cb; return { dispose() {} }; },
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: () => ({ dispose() {} }),
    };

    const renderer = new TerminalRenderer();
    renderer.resizeSource(80, 40);
    renderer.bindTerminal(terminal as never);

    // Initial frame at t = 0: cursor at (0, 0) should be drawn (visible)
    fillRectSpy.mockClear();
    expect(renderer.draw(0, DEFAULT_CRT_SETTINGS)).toBe(true);
    // Cursor leaves a one-pixel gap above and below its cell.
    expect(fillRectSpy.mock.calls.some((c) => c[0] === 20 && c[1] === 16 && c[2] === 8 && c[3] === 8)).toBe(true);

    // After remaining stationary for > 0.5s (t = 0.55): cursor blinks off
    fillRectSpy.mockClear();
    expect(renderer.draw(0.55, DEFAULT_CRT_SETTINGS)).toBe(true);
    // Row 0 background is cleared/redrawn, but cursor is NOT drawn
    expect(fillRectSpy.mock.calls.some((c) => c[2] === 8 && c[3] === 8)).toBe(false);

    // Cursor moves while in the "off" phase: t = 0.60, cursorX = 1
    terminalBuffer.cursorX = 1;
    onCursorMoveCallback();
    fillRectSpy.mockClear();
    expect(renderer.draw(0.60, DEFAULT_CRT_SETTINGS)).toBe(true);
    // Cursor MUST immediately be visible at col 1 (x = 28)
    expect(fillRectSpy.mock.calls.some((c) => c[0] === 28 && c[1] === 16 && c[2] === 8 && c[3] === 8)).toBe(true);

    // Continue moving (t = 0.70, cursorX = 2): stays visible
    terminalBuffer.cursorX = 2;
    onCursorMoveCallback();
    fillRectSpy.mockClear();
    expect(renderer.draw(0.70, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(fillRectSpy.mock.calls.some((c) => c[0] === 36 && c[1] === 16 && c[2] === 8 && c[3] === 8)).toBe(true);

    // Continue moving (t = 0.80, cursorX = 3): stays visible
    terminalBuffer.cursorX = 3;
    onCursorMoveCallback();
    fillRectSpy.mockClear();
    expect(renderer.draw(0.80, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(fillRectSpy.mock.calls.some((c) => c[0] === 44 && c[1] === 16 && c[2] === 8 && c[3] === 8)).toBe(true);

    // Stop moving at t = 0.80. At t = 1.10 (0.3s after stopping, < 0.5s): still visible, no redraw needed
    expect(renderer.draw(1.10, DEFAULT_CRT_SETTINGS)).toBe(false);

    // At t = 1.35 (> 0.5s after stopping at 0.80): blinks off
    fillRectSpy.mockClear();
    expect(renderer.draw(1.35, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(fillRectSpy.mock.calls.some((c) => c[2] === 8 && c[3] === 8)).toBe(false);

    // At t = 1.85 (> 1.0s after stopping at 0.80): blinks on again
    fillRectSpy.mockClear();
    expect(renderer.draw(1.85, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(fillRectSpy.mock.calls.some((c) => c[0] === 44 && c[1] === 16 && c[2] === 8 && c[3] === 8)).toBe(true);
  });

  it('pauses cursor blinking when unfocused and keeps cursor solid visible', () => {
    const fillRectSpy = vi.fn();
    const context = {
      fillStyle: '',
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'middle',
      fillRect: fillRectSpy,
      fillText: vi.fn(),
      save: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      restore: vi.fn(),
      measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = (chars: string) => ({ getChars: () => chars, getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false });
    const rows = [[cell('A')]];
    const terminal = {
      cols: 1,
      rows: 1,
      options: {},
      buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell(''), getLine: () => ({ getCell: () => rows[0][0] }) } },
      onCursorMove: () => ({ dispose() {} }),
      onWriteParsed: () => ({ dispose() {} }),
      onScroll: () => ({ dispose() {} }),
    };

    const renderer = new TerminalRenderer();
    renderer.resizeSource(80, 40);
    renderer.bindTerminal(terminal as never);

    // Focus lost: blinking is paused
    renderer.setFocused(false);
    expect(renderer.isCursorBlinkActive()).toBe(false);
    expect(renderer.getCursorBlinkPhase(0)).toBe(0);
    expect(renderer.getCursorBlinkPhase(0.75)).toBe(0);
    expect(renderer.getCursorBlinkPhase(2.5)).toBe(0);

    // When drawn while unfocused, cursor is solid ON
    fillRectSpy.mockClear();
    expect(renderer.draw(0.75, DEFAULT_CRT_SETTINGS)).toBe(true);
    expect(fillRectSpy.mock.calls.some((c) => c[2] === 8 && c[3] === 8)).toBe(true);

    // Subsequent draws while unfocused and idle return false (no blink redraws)
    expect(renderer.draw(1.25, DEFAULT_CRT_SETTINGS)).toBe(false);
    expect(renderer.draw(1.75, DEFAULT_CRT_SETTINGS)).toBe(false);

    // Regain focus: cursor resets move time and starts solid ON
    renderer.setFocused(true);
    expect(renderer.isCursorBlinkActive()).toBe(true);
  });

  it('formats canvas font strings with and without fallback font', () => {
    expect(canvasFont(16, 'MyFont')).toBe('16px "MyFont", Consolas, "Courier New", monospace');
    expect(canvasFont(14, 'Primary Font', 'Fallback Font')).toBe('14px "Primary Font", "Fallback Font", Consolas, "Courier New", monospace');
    expect(canvasFont(14, 'Primary Font', '')).toBe('14px "Primary Font", Consolas, "Courier New", monospace');
    expect(canvasFont(14, 'Primary Font', 'Primary Font')).toBe('14px "Primary Font", Consolas, "Courier New", monospace');
  });

  it('applies fallback font in draw loop when configured in settings', () => {
    const context = { fillStyle: '', globalAlpha: 1, font: '', textAlign: 'left', textBaseline: 'middle', fillRect: vi.fn(), fillText: vi.fn(), save: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), restore: vi.fn(), measureText: () => ({ width: 8, fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 }) };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const cell = (chars: string) => ({ getChars: () => chars, getWidth: () => 1, getFgColor: () => 0, getBgColor: () => 0, isFgRGB: () => false, isBgRGB: () => false, isFgPalette: () => false, isBgPalette: () => false, isInverse: () => false, isDim: () => false, isInvisible: () => false });
    const terminal = { cols: 2, rows: 2, options: {}, buffer: { active: { viewportY: 0, baseY: 0, cursorX: 0, cursorY: 0, getNullCell: () => cell(''), getLine: () => ({ getCell: () => cell('A') }) } }, onCursorMove: () => ({ dispose() {} }), onWriteParsed: () => ({ dispose() {} }), onScroll: () => ({ dispose() {} }) };
    const renderer = new TerminalRenderer(); renderer.resizeSource(80, 40); renderer.bindTerminal(terminal as never);

    renderer.draw(0, { ...DEFAULT_CRT_SETTINGS, consoleFont: 'CustomFont', fallbackFont: 'SecondaryFont' });
    expect(context.font).toBe('16px "CustomFont", "SecondaryFont", Consolas, "Courier New", monospace');
  });

});
