const rasterCache = new Map();
const extendedCache = new Map();
const shadeCache = new Map();
const advanceCache = new Map();
const CACHE_LIMIT = 512;
const BOX_DRAWING = /^[\u2500-\u2570\u2574-\u257f]$/;
const SHADE = /^[▓▒░]$/;
const DASHED_HORIZONTAL = /^[\u2504\u2505\u2508\u2509\u254c\u254d]$/;
const LEFT = 1;
const RIGHT = 2;
const UP = 4;
const DOWN = 8;
const directions = new Map();
function directionRange(start, end, arms) { for (let code = start; code <= end; code++)
    directions.set(String.fromCodePoint(code), arms); }
directionRange(0x2500, 0x2501, LEFT | RIGHT);
directionRange(0x2502, 0x2503, UP | DOWN);
directionRange(0x2504, 0x2505, LEFT | RIGHT);
directionRange(0x2506, 0x2507, UP | DOWN);
directionRange(0x2508, 0x2509, LEFT | RIGHT);
directionRange(0x250a, 0x250b, UP | DOWN);
directionRange(0x250c, 0x250f, RIGHT | DOWN);
directionRange(0x2510, 0x2513, LEFT | DOWN);
directionRange(0x2514, 0x2517, RIGHT | UP);
directionRange(0x2518, 0x251b, LEFT | UP);
directionRange(0x251c, 0x2523, UP | RIGHT | DOWN);
directionRange(0x2524, 0x252b, UP | LEFT | DOWN);
directionRange(0x252c, 0x2533, LEFT | RIGHT | DOWN);
directionRange(0x2534, 0x253b, LEFT | RIGHT | UP);
directionRange(0x253c, 0x254b, LEFT | RIGHT | UP | DOWN);
directionRange(0x254c, 0x254d, LEFT | RIGHT);
directionRange(0x254e, 0x254f, UP | DOWN);
directionRange(0x2550, 0x2550, LEFT | RIGHT);
directionRange(0x2551, 0x2551, UP | DOWN);
directionRange(0x2552, 0x2554, RIGHT | DOWN);
directionRange(0x2555, 0x2557, LEFT | DOWN);
directionRange(0x2558, 0x255a, RIGHT | UP);
directionRange(0x255b, 0x255d, LEFT | UP);
directionRange(0x255e, 0x2560, UP | RIGHT | DOWN);
directionRange(0x2561, 0x2563, UP | LEFT | DOWN);
directionRange(0x2564, 0x2566, LEFT | RIGHT | DOWN);
directionRange(0x2567, 0x2569, LEFT | RIGHT | UP);
directionRange(0x256a, 0x256c, LEFT | RIGHT | UP | DOWN);
directionRange(0x256d, 0x256d, RIGHT | DOWN);
directionRange(0x256e, 0x256e, LEFT | DOWN);
directionRange(0x256f, 0x256f, LEFT | UP);
directionRange(0x2570, 0x2570, RIGHT | UP);
directionRange(0x2574, 0x2574, LEFT);
directionRange(0x2575, 0x2575, UP);
directionRange(0x2576, 0x2576, RIGHT);
directionRange(0x2577, 0x2577, DOWN);
directionRange(0x2578, 0x2578, LEFT);
directionRange(0x2579, 0x2579, UP);
directionRange(0x257a, 0x257a, RIGHT);
directionRange(0x257b, 0x257b, DOWN);
directionRange(0x257c, 0x257c, LEFT | RIGHT);
directionRange(0x257d, 0x257d, UP | DOWN);
directionRange(0x257e, 0x257e, LEFT | RIGHT);
directionRange(0x257f, 0x257f, UP | DOWN);
function cache(key, value) {
    if (rasterCache.size >= CACHE_LIMIT)
        rasterCache.delete(rasterCache.keys().next().value);
    rasterCache.set(key, value);
    return value;
}
function raster(ctx, chars, x, cell) {
    const width = Math.max(1, Math.ceil(cell.width));
    const height = Math.max(1, Math.ceil(cell.height));
    const phase = x - Math.floor(x);
    const key = `${ctx.font}:${chars}:${width}:${height}:${phase.toFixed(3)}`;
    if (rasterCache.has(key))
        return rasterCache.get(key) ?? null;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const sample = canvas.getContext('2d', { willReadFrequently: true });
        if (!sample)
            return cache(key, null);
        sample.font = ctx.font;
        sample.textAlign = 'left';
        sample.textBaseline = 'middle';
        sample.fillStyle = '#fff';
        sample.fillText(chars, phase, height / 2);
        const rgba = sample.getImageData(0, 0, width, height).data;
        const alpha = new Uint8Array(width * height);
        for (let i = 0; i < alpha.length; i++)
            alpha[i] = rgba[i * 4 + 3];
        return cache(key, alpha);
    }
    catch {
        return cache(key, null);
    }
}
function fontAdvance(ctx, chars) {
    const key = `${ctx.font}:${chars}`;
    let advance = advanceCache.get(key);
    if (advance === undefined) {
        advance = ctx.measureText(chars).width;
        if (!(advance > 0))
            return null;
        if (advanceCache.size >= CACHE_LIMIT)
            advanceCache.delete(advanceCache.keys().next().value);
        advanceCache.set(key, advance);
    }
    return advance;
}
function edgeReferences(chars) {
    if (chars === '╭' || chars === '╮' || chars === '╯' || chars === '╰')
        return { horizontal: '─', vertical: '│' };
    const code = chars.codePointAt(0);
    if (code === undefined || code < 0x2552 || code > 0x256c)
        return null;
    const variant = (code - 0x2552) % 3;
    return { horizontal: variant === 1 ? '─' : '═', vertical: variant === 0 ? '│' : '║' };
}
function inkBounds(profile) {
    let first = 0;
    while (first < profile.length && !profile[first])
        first++;
    if (first === profile.length)
        return null;
    let last = profile.length - 1;
    while (!profile[last])
        last--;
    return [first, last];
}
function runs(ctx, chars, x, cell) {
    const width = Math.max(1, Math.ceil(cell.width));
    const height = Math.max(1, Math.ceil(cell.height));
    const cacheKey = `extended:${ctx.font}:${chars}:${width}:${height}:${(x - Math.floor(x)).toFixed(3)}`;
    if (extendedCache.has(cacheKey))
        return extendedCache.get(cacheKey) ?? null;
    const data = raster(ctx, chars, x, cell);
    if (!data)
        return null;
    const extended = data.slice();
    const arms = directions.get(chars);
    if (!arms)
        return null;
    let horizontalReference = null;
    let verticalReference = null;
    const code = chars.codePointAt(0);
    const preserveJointEnvelope = code !== undefined && code >= 0x2552 && code <= 0x256c;
    let horizontalJointBounds = null;
    let verticalJointBounds = null;
    const references = edgeReferences(chars);
    if (references) {
        const horizontal = raster(ctx, references.horizontal, x, cell);
        const vertical = raster(ctx, references.vertical, x, cell);
        const advance = fontAdvance(ctx, references.horizontal);
        if (!horizontal || !vertical || advance === null)
            return null;
        const phase = x - Math.floor(x);
        const center = Math.min(width - 1, Math.max(0, Math.floor(phase + Math.min(advance, width - phase) / 2)));
        const midRow = Math.floor(height / 2);
        horizontalReference = new Uint8Array(height);
        verticalReference = new Uint8Array(width);
        for (let py = 0; py < height; py++)
            horizontalReference[py] = horizontal[py * width + center];
        for (let px = 0; px < width; px++)
            verticalReference[px] = vertical[midRow * width + px];
        if (!horizontalReference.some(Boolean) || !verticalReference.some(Boolean))
            return null;
        if (preserveJointEnvelope) {
            // Keep the copied arm outside the crossing rail so it cannot erase its antialiased edge lane.
            horizontalJointBounds = inkBounds(verticalReference);
            verticalJointBounds = inkBounds(horizontalReference);
            if (!horizontalJointBounds || !verticalJointBounds)
                return null;
        }
    }
    const continuousHorizontal = chars === '─' || chars === '━' || chars === '═';
    if (continuousHorizontal) {
        const advance = fontAdvance(ctx, chars);
        if (advance === null)
            return null;
        const phase = x - Math.floor(x);
        const center = Math.min(width - 1, Math.max(0, Math.floor(phase + Math.min(advance, width - phase) / 2)));
        for (let y = 0; y < height; y++)
            extended.fill(data[y * width + center], y * width, (y + 1) * width);
    }
    const probes = (size, positive) => {
        if (size < 5)
            return null;
        const inner = Math.floor(size * .22);
        const outer = Math.floor(size * .32);
        if (inner === outer) {
            const point = positive ? size - 1 - inner : inner;
            return [point, point];
        }
        return positive ? [size - 1 - outer, size - 1 - inner] : [inner, outer];
    };
    const extendX = (right, reference, jointBounds) => {
        if (reference && jointBounds) {
            const start = right ? jointBounds[1] + 1 : 0;
            const end = right ? width : jointBounds[0];
            if (start >= end)
                return true;
            for (let y = 0; y < height; y++)
                for (let px = start; px < end; px++)
                    extended[y * width + px] = reference[y];
            return true;
        }
        const sample = probes(width, right);
        if (!sample)
            return false;
        const [first, second] = sample;
        const edge = right ? second : first;
        let sampled = false;
        for (let y = 0; y < height; y++) {
            const value = reference ? reference[y] : Math.min(data[y * width + first], data[y * width + second]);
            if (value)
                sampled = true;
            if (right)
                for (let px = edge; px < width; px++)
                    extended[y * width + px] = value;
            else
                for (let px = 0; px <= edge; px++)
                    extended[y * width + px] = value;
        }
        return sampled;
    };
    const extendY = (bottom, reference, jointBounds) => {
        if (reference && jointBounds) {
            const start = bottom ? jointBounds[1] + 1 : 0;
            const end = bottom ? height : jointBounds[0];
            if (start >= end)
                return true;
            for (let py = start; py < end; py++)
                for (let px = 0; px < width; px++)
                    extended[py * width + px] = reference[px];
            return true;
        }
        const sample = probes(height, bottom);
        if (!sample)
            return false;
        const [first, second] = sample;
        const edge = bottom ? second : first;
        let sampled = false;
        for (let px = 0; px < width; px++) {
            const value = reference ? reference[px] : Math.min(data[first * width + px], data[second * width + px]);
            if (value)
                sampled = true;
            if (bottom)
                for (let py = edge; py < height; py++)
                    extended[py * width + px] = value;
            else
                for (let py = 0; py <= edge; py++)
                    extended[py * width + px] = value;
        }
        return sampled;
    };
    const extensionArms = continuousHorizontal ? 0 : arms;
    if (((extensionArms & LEFT) && !extendX(false, horizontalReference ?? undefined, horizontalJointBounds)) || ((extensionArms & RIGHT) && !extendX(true, horizontalReference ?? undefined, horizontalJointBounds)) || ((extensionArms & UP) && !extendY(false, verticalReference ?? undefined, verticalJointBounds)) || ((extensionArms & DOWN) && !extendY(true, verticalReference ?? undefined, verticalJointBounds))) {
        if (extendedCache.size >= CACHE_LIMIT)
            extendedCache.delete(extendedCache.keys().next().value);
        extendedCache.set(cacheKey, null);
        return null;
    }
    const output = [];
    const active = new Map();
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width;) {
            const alpha = extended[y * width + x] / 255;
            if (!alpha) {
                x++;
                continue;
            }
            let end = x + 1;
            while (end < width && extended[y * width + end] === extended[y * width + x])
                end++;
            const key = `${x}:${end - x}:${extended[y * width + x]}`;
            const previous = active.get(key);
            if (previous && previous.y + previous.height === y)
                previous.height++;
            else {
                const run = { x, y, width: end - x, height: 1, alpha };
                output.push(run);
                active.set(key, run);
            }
            x = end;
        }
    if (extendedCache.size >= CACHE_LIMIT)
        extendedCache.delete(extendedCache.keys().next().value);
    extendedCache.set(cacheKey, output.length ? output : null);
    return output.length ? output : null;
}
export function drawSeamlessPseudographic(ctx, chars, x, top, cell, absoluteY) {
    const width = Math.max(1, Math.ceil(cell.width));
    const height = Math.max(1, Math.ceil(cell.height));
    if (chars === '█') {
        ctx.fillRect(Math.floor(x), top, width, height);
        return true;
    }
    if (chars === '▀' || chars === '▄') {
        const split = Math.floor(height / 2);
        const blockTop = chars === '▀' ? top : top + split;
        const blockHeight = chars === '▀' ? split : height - split;
        if (blockHeight > 0)
            ctx.fillRect(Math.floor(x), blockTop, width, blockHeight);
        return true;
    }
    if (chars === '▌' || chars === '▐') {
        const split = Math.floor(width / 2);
        const blockLeft = Math.floor(x) + (chars === '▌' ? 0 : split);
        const blockWidth = chars === '▌' ? split : width - split;
        if (blockWidth > 0)
            ctx.fillRect(blockLeft, top, blockWidth, height);
        return true;
    }
    if (DASHED_HORIZONTAL.test(chars)) {
        const advance = fontAdvance(ctx, chars);
        if (advance === null)
            return false;
        ctx.save();
        try {
            ctx.translate(x, top + cell.height / 2);
            ctx.scale(cell.width / advance, 1);
            ctx.fillText(chars, 0, 0);
        }
        finally {
            ctx.restore();
        }
        return true;
    }
    if (SHADE.test(chars)) {
        const pixels = raster(ctx, chars, x, cell);
        if (!pixels)
            return false;
        const sourceWidth = width;
        const sourceHeight = height;
        const first = Math.max(0, Math.floor(sourceHeight / 2) - 1);
        const key = `shade:${ctx.font}:${chars}:${sourceWidth}:${sourceHeight}:${(x - Math.floor(x)).toFixed(3)}:${absoluteY & 1}:${ctx.fillStyle}`;
        const cached = shadeCache.get(key);
        if (cached) {
            ctx.drawImage(cached, Math.floor(x), top);
            return true;
        }
        const canvas = document.createElement('canvas');
        canvas.width = sourceWidth;
        canvas.height = sourceHeight;
        const tile = canvas.getContext('2d');
        if (!tile)
            return false;
        tile.fillStyle = ctx.fillStyle;
        tile.fillRect(0, 0, sourceWidth, sourceHeight);
        const image = tile.createImageData(sourceWidth, sourceHeight);
        for (let y = 0; y < sourceHeight; y++)
            for (let px = 0; px < sourceWidth; px++) {
                const sampleRow = Math.min(sourceHeight - 1, first + ((absoluteY + y) & 1));
                const from = sampleRow * sourceWidth + px;
                const to = (y * sourceWidth + px) * 4;
                image.data[to + 3] = pixels[from];
            }
        if (!image.data.some((_, i) => (i & 3) === 3 && image.data[i] > 0))
            return false;
        const mask = document.createElement('canvas');
        mask.width = sourceWidth;
        mask.height = sourceHeight;
        const maskContext = mask.getContext('2d');
        if (!maskContext)
            return false;
        maskContext.putImageData(image, 0, 0);
        tile.globalCompositeOperation = 'destination-in';
        tile.drawImage(mask, 0, 0);
        if (shadeCache.size >= CACHE_LIMIT)
            shadeCache.delete(shadeCache.keys().next().value);
        shadeCache.set(key, canvas);
        ctx.drawImage(canvas, Math.floor(x), top);
        return true;
    }
    if (!BOX_DRAWING.test(chars))
        return false;
    if (/^[\u2506\u2507\u250a\u250b\u254e\u254f]$/.test(chars))
        return false;
    if (chars === '│' || chars === '┃' || chars === '║' || chars === '▎')
        return false;
    const profile = runs(ctx, chars, x, cell);
    if (!profile?.length)
        return false;
    const left = Math.floor(x);
    for (const run of profile) {
        ctx.globalAlpha *= run.alpha;
        ctx.fillRect(left + run.x, top + run.y, run.width, run.height);
        ctx.globalAlpha /= run.alpha;
    }
    return true;
}
export function clearPseudographicCache() { rasterCache.clear(); extendedCache.clear(); shadeCache.clear(); advanceCache.clear(); }
//# sourceMappingURL=pseudographics.js.map