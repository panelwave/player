/**
 * Runtime id of one video layer instance: the panel key plus the layer id.
 *
 * Layer ids are only unique within their panel — the format has no work-wide
 * rule, and a video import gives every panel the same `layer-video`. The video
 * sequencer and the video controller key their registries by this id, so a
 * bare layer id let the panels of one page overwrite each other: only the
 * last panel's video stayed registered, and the sequence held for the dwell
 * time of all panels before it (≈ 100 s on Glass Half) before anything played.
 *
 * `/` cannot occur in an `Identifier` (`^[a-zA-Z0-9][a-zA-Z0-9._:-]*$`), so the
 * joined id never collides with a real layer id. Without a panel key the layer
 * id is used as is.
 */
export function videoInstanceId(panelId: string | null | undefined, layerId: string): string {
  return panelId ? `${panelId}/${layerId}` : layerId;
}
