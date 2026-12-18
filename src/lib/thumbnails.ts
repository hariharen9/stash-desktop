import { api } from "./api";

const cache = new Map<string, string | null>();
const MAX_CACHE_ENTRIES = 250;

/** Lazy, bounded cache for image clip thumbnails (list payloads omit them). */
export async function getClipThumbnail(id: string): Promise<string | null> {
  if (cache.has(id)) return cache.get(id) ?? null;
  let result: string | null = null;
  try {
    result = await api.getClipThumbnail(id);
  } catch {
    result = null;
  }
  cache.set(id, result);
  if (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return result;
}
