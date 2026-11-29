import { describe, expect, it } from 'vitest';
import { DEFAULT_CRT_SETTINGS } from '../src/core/defaults';
import { defaultScreenProfile, legacyPresetFromProfile, normalizeProfile, profileFromLegacyPreset, profileToJSON, profileToRenderSettings, type ScreenProfile } from '../src/core/profile';
import { BUILT_IN_PROFILES } from '../src/presets/builtins';

describe('ScreenProfile', () => {
  it('normalizes the legacy preset into the canonical shape', () => {
    const profile = normalizeProfile({ version: 1, resolution: '640x480', crt: { ...DEFAULT_CRT_SETTINGS, consoleFont: 'Cascadia Mono' } }, defaultScreenProfile(), [{ id: '640x480' }]);
    expect(profile?.schemaVersion).toBe(1);
    expect(profile?.virtualScreen.modeId).toBe('640x480');
    expect(profile?.terminal.fontFamily).toBe('Cascadia Mono');
    expect(profile?.terminal.cursorBlink).toBe(true);
    expect(profile?.crt.curvature).toBe(DEFAULT_CRT_SETTINGS.curvature);
  });

  it('keeps the fallback mode when the saved mode is unavailable', () => {
    const fallback = defaultScreenProfile('1024x768');
    const profile = normalizeProfile({ schemaVersion: 1, virtualScreen: { modeId: 'missing' }, terminal: {}, crt: {} }, fallback, [{ id: '640x480' }]);
    expect(profile?.virtualScreen.modeId).toBe('640x480');
  });

  it('renames the old Circadia profile id', () => {
    const profile = normalizeProfile({ schemaVersion: 1, virtualScreen: {}, terminal: { colorProfile: 'circadia' }, crt: {} }, defaultScreenProfile(), [{ id: '640x480' }]);
    expect(profile?.terminal.colorProfile).toBe('chalkbox');
  });

  it('round-trips the canonical profile without losing render settings', () => {
    const original = profileFromLegacyPreset({ version: 1, resolution: '800x600', crt: { ...DEFAULT_CRT_SETTINGS, glow: 1.5 } });
    const normalized = normalizeProfile(JSON.parse(profileToJSON(original)), defaultScreenProfile(), [{ id: '800x600' }]);
    expect(normalized?.virtualScreen.modeId).toBe('800x600');
    expect(normalized?.crt.glow).toBe(1.5);
    expect(profileToRenderSettings(normalized!).consoleFont).toBe(DEFAULT_CRT_SETTINGS.consoleFont);
  });

  it('preserves valid missing Lua palette references through normalization', () => {
    const profile = normalizeProfile({ schemaVersion: 1, virtualScreen: {}, terminal: { colorProfile: 'lua:users' }, crt: {} }, defaultScreenProfile());
    expect(profile?.terminal.colorProfile).toBe('lua:users');
    const invalid = normalizeProfile({ schemaVersion: 1, virtualScreen: {}, terminal: { colorProfile: 'custom-profile' }, crt: {} }, defaultScreenProfile());
    expect(invalid?.terminal.colorProfile).toBe(defaultScreenProfile().terminal.colorProfile);
  });

  it('defaults seamless pseudographics on for migrated profiles and preserves explicit false', () => {
    expect(defaultScreenProfile().terminal.seamlessPseudographics).toBe(true);
    expect(Object.values(BUILT_IN_PROFILES).every((profile) => profile.terminal.seamlessPseudographics)).toBe(true);
    const legacy = profileFromLegacyPreset({ version: 1, resolution: '640x480', crt: DEFAULT_CRT_SETTINGS });
    expect(legacy.terminal.seamlessPseudographics).toBe(true);
    const oldTypedProfile: ScreenProfile = structuredClone(legacy);
    delete oldTypedProfile.terminal.seamlessPseudographics;
    expect(profileToRenderSettings(oldTypedProfile).seamlessPseudographics).toBe(true);
    const canonical = normalizeProfile({ ...legacy, terminal: { ...legacy.terminal, seamlessPseudographics: false } });
    expect(canonical?.terminal.seamlessPseudographics).toBe(false);
    expect(profileToRenderSettings(canonical!).seamlessPseudographics).toBe(false);
    expect(profileFromLegacyPreset(legacyPresetFromProfile(canonical!)).terminal.seamlessPseudographics).toBe(false);
    const oldShape = profileFromLegacyPreset({ version: 1, resolution: '640x480', crt: { ...DEFAULT_CRT_SETTINGS, seamlessPseudographics: false } });
    expect(oldShape.terminal.seamlessPseudographics).toBe(false);
  });
});
