import { type CRTFilterOptions, type CRTSettings } from './CRTFilter.js';
import { OverlayCompositor, type ScreenOverlay } from './overlays.js';
export declare class VirtualScreenRenderer {
    readonly output: HTMLCanvasElement;
    readonly compositor: OverlayCompositor;
    private filter;
    private channelSwitchStartedAt;
    private readonly asyncShaderCompilation;
    constructor(output: HTMLCanvasElement, crtEnabled?: boolean, options?: CRTFilterOptions);
    prepare(settings: CRTSettings): boolean;
    render(source: HTMLCanvasElement, settings: CRTSettings, overlays?: readonly ScreenOverlay[], sourceChanged?: boolean): void;
    get rasterScale(): number;
    isValid(): boolean;
    restartBreathing(): void;
    clearPersistence(): void;
    isChannelSwitchAnimating(): boolean;
    startChannelSwitch(): void;
    joinChannelSwitch(): void;
    dispose(): void;
}
//# sourceMappingURL=VirtualScreenRenderer.d.ts.map