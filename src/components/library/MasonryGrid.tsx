import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

function getColumnCount(width: number): number {
  if (width >= 1200) return 4;
  if (width >= 860) return 3;
  if (width >= 540) return 2;
  return 1;
}

/**
 * Distributes items left-to-right across N independent flex columns so the
 * top row always reads newest-first (#1, #2, #3, #4) while packing vertically
 * with zero dead row gaps and zero CSS multi-column scroll jank.
 */
export function MasonryGrid<T extends { id: string }>({
  items,
  renderItem,
}: {
  items: T[];
  renderItem: (item: T) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(4);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = getColumnCount(el.clientWidth);
      setCols((prev) => (prev === next ? prev : next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const columns = useMemo(() => {
    const buckets: T[][] = Array.from({ length: cols }, () => []);
    for (let i = 0; i < items.length; i++) {
      buckets[i % cols].push(items[i]);
    }
    return buckets;
  }, [items, cols]);

  return (
    <div
      ref={ref}
      className="masonry-grid"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {columns.map((col, idx) => (
        <div key={idx} className="masonry-col">
          {col.map((item) => (
            <div key={item.id} className="masonry-item">
              {renderItem(item)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
