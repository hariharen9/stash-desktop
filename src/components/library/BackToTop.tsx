import { useEffect, useState, type RefObject } from "react";
import { ArrowUp } from "lucide-react";

/**
 * Isolated scroll-to-top button so scrolling past the threshold never
 * triggers a re-render of LibraryApp or any visible ClipCard.
 */
export function BackToTop({ scrollRef }: { scrollRef: RefObject<HTMLElement | null> }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const next = el.scrollTop > 320;
        setShow((prev) => (prev === next ? prev : next));
      });
    };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [scrollRef]);

  return (
    <button
      type="button"
      className={`back-to-top${show ? " show" : ""}`}
      onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
      title="Back to top"
      aria-label="Back to top"
      tabIndex={show ? 0 : -1}
    >
      <ArrowUp size={17} strokeWidth={2.5} />
    </button>
  );
}
