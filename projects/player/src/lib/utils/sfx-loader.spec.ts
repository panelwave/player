/**
 * The sound-effect chunk is loaded on demand: one request, the engine behind
 * `loadSfxEngine()`, and no request for panels without a sound effect.
 */
import type { PanelWaveManifest } from '../types';
import { loadSfxEngine, loadSfxRuntime, sfxRuntime, sfxRuntimeSettled, warmSfxFonts } from './sfx-loader';

describe('sfx-loader', () => {
  it('loads the chunk once and hands it out at once afterwards', async () => {
    const first = loadSfxRuntime();
    expect(loadSfxRuntime()).toBe(first);
    const runtime = await first;
    expect(typeof runtime.SfxLettering).toBe('function');
    // (a module namespace has no toString: Jasmine cannot print it, so no toBe)
    expect(sfxRuntime() === runtime).toBeTrue();
    await expectAsync(sfxRuntimeSettled()).toBeResolved();
  });

  it('gives hosts the lettering engine', async () => {
    const engine = await loadSfxEngine();
    const style = engine.resolveSfxStyle({ fontFamily: 'sans-serif' });
    const paint = engine.layoutSfx({ text: 'Boom', style, width: 400, height: 200, seed: 'a', measure: engine.canvasSfxMeasure });
    expect(paint.empty).toBeFalse();
    expect(engine.sfxPaintToSvgElement(paint, 'spec', 'BOOM')).toContain('<svg');
    expect(engine.DEFAULT_SFX_STYLE.enter).toBe('none');
    expect(engine.SFX_NOMINAL_SIZE).toBe(100);
  });

  it('asks for the faces of the next panels\' sound effects, and for nothing when they have none', async () => {
    const check = spyOn(document.fonts, 'check').and.returnValue(true);
    const manifest = { meta: { default_locale: 'en-US' }, settings: { typography: { sfx_style: { fontFamily: 'sans-serif' } } } } as unknown as PanelWaveManifest;

    warmSfxFonts([{ layers: [{ kind: 'image', id: 'bg' }] }, null, undefined] as never, manifest, 'en-US');
    await loadSfxRuntime();
    await Promise.resolve();
    expect(check).not.toHaveBeenCalled();

    warmSfxFonts([{ layers: [{ kind: 'sfx', id: 's', text: { 'en-US': 'Loader spec' } }] }] as never, manifest, 'en-US');
    await loadSfxRuntime();
    await Promise.resolve();
    expect(check).toHaveBeenCalledOnceWith('100px sans-serif', 'LOADER SPEC');
  });
});
