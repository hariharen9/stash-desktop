export { cleanTag, isUrl, normalizeUrl } from "./detect";
import { hostname, normalizeUrl } from "./detect";

export function getHostnameFallback(url: string): string {
  return hostname(normalizeUrl(url));
}
