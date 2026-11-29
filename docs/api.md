# Public API

[← Architecture](./architecture.md) · [Integration →](./integration.md)

SVS has three independent entrypoints. Import only what the host uses.

| Entrypoint | Purpose | Optional peer |
|---|---|---|
| `scanline-virtual-screen/core` | profiles, modes, overlays, compositor, CRT and renderer facade | none |
| `scanline-virtual-screen/terminal` | xterm buffer-to-canvas renderer and terminal helpers | `@xterm/xterm` |
| `scanline-virtual-screen/react` | controlled settings sections | `react` |

## `core`

### Profiles

- `ScreenProfile`, `TerminalSettings`, `CRTVisualSettings`, `RenderSettings`
- `ScreenMode` — `{ id, label?, width?, height? }`; only the host interprets dimensions.
- `defaultScreenProfile(modeId?)`
- `normalizeProfile(input, fallback?, availableModes?)`
- `profileToRenderSettings(profile)` and `profileFromRenderSettings(settings, modeId)`
- `profileToJSON(profile)`
- `profileFromLegacyPreset(preset, modes?)` and `legacyPresetFromProfile(profile)`
- `replaceCustomColorProfiles(profiles)` validates and atomically replaces the `lua:` palette registry; `getCustomColorProfiles()` returns a read-only snapshot.

`normalizeProfile()` returns `null` for a payload that is neither the canonical nor supported legacy schema. It clamps supported numeric values, rejects invalid enum values, maps historical terminal colour profile aliases, and chooses a valid fallback mode. Syntactically valid `lua:` palette IDs are preserved when their definition is not currently registered; rendering uses the built-in fallback until the host loads that palette.

Custom ANSI palettes use `id: "lua:<name>"`, a nonempty `label`, `foreground`, `background`, optional `cursor`, and exactly 16 or 256 `#RRGGBB` colors. Register the host's current definitions before rendering. Replacing a palette under the same ID updates future terminal renders; built-in IDs cannot be replaced.

### Rendering

```ts
const screen = new VirtualScreenRenderer(outputCanvas, true);
screen.render(sourceCanvas, renderSettings, overlays, sourceChanged);
screen.clearPersistence();
screen.dispose();
```

For hosts that cannot tolerate synchronous first-use shader compilation, pass
`{ asyncShaderCompilation: true, maxProgramVariants: 4 }` as the third
constructor argument and call `screen.prepare(renderSettings)` each frame. Render
only after it returns `true`; it returns `false` while KHR parallel compilation
is pending. This mode requires `KHR_parallel_shader_compile` and throws when the
extension is unavailable or compilation fails. See [host integration](./integration.md).

- `VirtualScreenRenderer` owns an `OverlayCompositor` and optional `CRTFilter`.
- `render()` accepts an `HTMLCanvasElement` source and ready `RenderSettings`.
- `sourceChanged` informs the CRT pipeline whether its source frame changed.
- `rasterScale` exposes the last rendered content expansion for input hit testing; it is `1` before a frame, with CRT disabled, or when WebGL is unavailable. Breathing responds to source luma one frame later so the shader and hit tests use the same scale without a same-frame GPU readback. The terminal renderer accepts the value through `setRasterScale()`.
- `isValid()`, `restartBreathing()`, and `startChannelSwitch()` expose CRT lifecycle controls.

`CRTFilter`, `CRTSettings`, `DEFAULT_CRT_SETTINGS`, `COLOR_PROFILES`, and built-in preset exports are also available from `core`. Treat `VirtualScreenRenderer` and `ScreenProfile` as the normal integration surface; use `CRTFilter` directly only when the facade cannot meet a host requirement.

### Overlays

```ts
type ScreenOverlay = {
  id: string;
  source: CanvasImageSource;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  opacity?: number;
};
```

- `OverlayCompositor.compose(source, overlays)` returns whether Canvas 2D composition succeeded.
- `normalizedOverlay(overlay, virtualWidth, virtualHeight, zIndex?)` maps a normalized overlay into virtual pixels.

## `terminal`

`TerminalRenderer` binds an xterm `Terminal`, tracks dirty rows, and paints its source canvas. It is an optional source adapter, not part of the core render loop contract.

`CRTSettings.seamlessPseudographics` defaults to enabled. The renderer uses the active font raster to preserve box-drawing junctions while extending their arms to cell edges; dashed horizontal lines retain their font pattern, shade blocks repeat two native font rows, and `█` fills the cell. Set it to `false` to draw pseudographic characters through the font unchanged.

Hosts that combine `VirtualScreenRenderer` with `TerminalRenderer` should copy `screen.rasterScale` to `terminalRenderer.setRasterScale()` after each rendered frame so terminal and overlay hit tests follow the visible breathing expansion.

Smooth scrolling is explicit: `beginBufferScroll(fromViewportY, toViewportY)` animates a normal-buffer viewport, while `beginRegionScroll({ deltaRows, topRow, bottomRow })` animates a host-selected region in either buffer. SVS validates row bounds and animates the supplied operation; it does not infer scrolling from screen contents. `cancelScroll()`, `consumeScrollStart()`, and `isScrollAnimating` expose lifecycle state.

Exported helpers include `terminalDimensions`, `fontCellSize`, `canvasFont`, terminal colour helpers, selection types, and `TextHighlightRange`. `TerminalRenderer.setTextHighlights()` paints host-provided ranges without knowing how they were produced. Search, matching, navigation and search state remain host responsibilities. The terminal entrypoint is intended for hosts that already use xterm; it does not create or manage a shell, PTY, tab, or persistence layer.

## `react`

All React sections are controlled. They receive current host state and emit whole updated values; they do not access storage or create a renderer.

- `DisplaySettingsSection({ value, modes, onChange })` — virtual mode, independent anti-moiré output resolve, and source pixel smoothing.
- `TerminalSettingsSection({ value, fonts, onChange, smoothScrolling? })` — built-in and registered user ANSI profiles, font, cell metrics, cursor, seamless pseudographics, and optional host-owned scroll controls.
- `AdvancedCRTSettingsSection({ value, onChange })` — the complete CRT panel; `CRTSettingsSection` remains its compatibility alias.
- `PresetSettingsSection({ value, names, disabled?, onNameChange, onLoad, onSave })`
- `Knob`, `Switch`, `SegmentedControl`, and `formatValue` for a host's adjacent settings.
- `SETTING_HELP` maps the visible setting labels to short descriptions so hosts can show consistent help tooltips.

Import `scanline-virtual-screen/react/styles.css` when the host wants the supplied base styles. The three screen sections are independent fieldsets, so a nonterminal host can mount only Display and CRT.
