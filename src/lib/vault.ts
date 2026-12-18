import type { Clip, VaultItem } from "./types";

/** Convert a decrypted vault item into a Clip shape so existing previews can render it. */
export function vaultItemToClip(item: VaultItem): Clip {
  return {
    id: item.id,
    kind: item.kind,
    text: item.text,
    title: item.title,
    description: item.description,
    siteName: item.siteName,
    thumbnailUrl: item.thumbnailUrl,
    faviconUrl: item.faviconUrl,
    html: item.html,
    rtf: item.rtf,
    files: item.files ?? [],
    thumbData: item.thumbData,
    imageWidth: item.imageWidth,
    imageHeight: item.imageHeight,
    ocrText: item.ocrText,
    sourceApp: item.sourceApp,
    sourceWindow: item.sourceWindow,
    tags: item.tags,
    note: item.note,
    status: item.status,
    pinned: item.pinned,
    saved: true,
    archived: false,
    sensitive: item.sensitive,
    loading: false,
    useCount: 1,
    createdAt: item.createdAt,
    lastUsedAt: item.updatedAt,
    trashedAt: item.trashedAt ?? undefined,
    contentHash: `vault:${item.id}`,
    sizeBytes: 0,
  };
}
