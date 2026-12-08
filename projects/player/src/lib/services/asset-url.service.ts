import { inject, Injectable } from '@angular/core';
import type { AssetCategory } from '../types';
import { resolveManifestAssetUrl } from '../utils/asset-utils';
import { HeldAssetsService } from './held-assets.service';
import { ManifestService } from './manifest.service';

/**
 * Turns manifest asset references (`src`, poster, portrait, thumbnail…) into
 * loadable URLs: absolute ones pass through, relative ones resolve against
 * the loaded manifest's `assets.base` (per category, then `mediaBase`) and,
 * failing that, the URL the manifest itself came from. One place for the
 * rule every layer/overlay used to re-implement with `baseUrl + src`.
 *
 * During a live reading a file the stage preloader holds in memory is served
 * from there (`HeldAssetsService`).
 */
@Injectable({ providedIn: 'root' })
export class AssetUrlService {
  private readonly manifestService = inject(ManifestService);
  private readonly held = inject(HeldAssetsService);

  /** The URL to load: the copy held in memory for a reading, else the network address. */
  resolve(src: string | undefined | null, category?: AssetCategory): string {
    return this.held.resolve(this.url(src, category));
  }

  /** The network address of an asset reference (no held copy). */
  url(src: string | undefined | null, category?: AssetCategory): string {
    const manifest = this.manifestService.getManifest();
    return resolveManifestAssetUrl(src, manifest?.assets?.base, category, this.manifestService.getManifestUrl());
  }
}
