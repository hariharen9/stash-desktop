import { LibraryApp } from "./components/LibraryApp";
import { QuickPanel } from "./components/QuickPanel";
import { getWindowLabel } from "./lib/api";

export function App() {
  const label = getWindowLabel();
  return label === "panel" ? <QuickPanel /> : <LibraryApp />;
}
