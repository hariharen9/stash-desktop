import { useEffect, useState } from "react";
import { useInView } from "../hooks/useInView";
import { getClipThumbnail } from "../lib/thumbnails";

export function LazyClipImage({
  clipId,
  thumbData,
  className,
  alt = "",
}: {
  clipId: string;
  thumbData?: string;
  className?: string;
  alt?: string;
}) {
  const [setNode, inView] = useInView<HTMLSpanElement>();
  const [src, setSrc] = useState<string | null>(thumbData ?? null);

  useEffect(() => {
    setSrc(thumbData ?? null);
  }, [clipId, thumbData]);

  useEffect(() => {
    if (src || !inView) return;
    let cancelled = false;
    void getClipThumbnail(clipId).then((url) => {
      if (!cancelled && url) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [clipId, inView, src]);

  if (!src) {
    return <span ref={setNode} className="thumb-placeholder" aria-hidden="true" />;
  }
  return (
    <img
      ref={setNode}
      src={src}
      alt={alt}
      className={className}
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}
