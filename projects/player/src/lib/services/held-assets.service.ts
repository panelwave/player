/**
 * Files held in memory for a live reading (stage mode, concept §10.5): the
 * stage preloader fetches the range's pictures and sounds before Start and
 * keeps them as blobs; this map hands the renderers and the audio engine the
 * blob's object URL instead of the network address. So neither the decoded
 * image cache nor an expired signed URL can force a fetch mid-show.
 *
 * Keys are the resolved network URLs (what `AssetUrlService.url()` and
 * `resolveAudioAsset()` give). Empty outside a reading: then nothing changes.
 */
import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class HeldAssetsService {
  private readonly held = new Map<string, string>();

  /** How many URLs are served from memory. */
  get size(): number {
    return this.held.size;
  }

  /** The held copy of a resolved URL, else the URL itself. */
  resolve(url: string): string {
    return (url && this.held.get(url)) || url;
  }

  /** Serve `url` from `objectUrl` from now on. */
  hold(url: string, objectUrl: string): void {
    if (url && objectUrl) this.held.set(url, objectUrl);
  }

  /** Back to the network for `url`. */
  release(url: string): void {
    this.held.delete(url);
  }

  /** Back to the network for everything. */
  clear(): void {
    this.held.clear();
  }
}
