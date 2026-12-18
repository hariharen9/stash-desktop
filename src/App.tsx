import { LibraryApp } from "./components/LibraryApp";
import { QuickPanel } from "./components/QuickPanel";
import { SnipOverlay } from "./components/SnipOverlay";
import { getWindowLabel } from "./lib/api";

export function App() {
  const label = getWindowLabel();
  if (label === "snip") return <SnipOverlay />;
  return label === "panel" ? <QuickPanel /> : <LibraryApp />;
}
