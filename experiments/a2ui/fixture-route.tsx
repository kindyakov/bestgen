import { EditorScreen } from "../../features/editor/editor-screen";
import { TrialView } from "../../../../../experiments/a2ui/trial-view";

export default function ExperimentalA2uiPage() {
  const port = process.env.BESTGEN_A2UI_PORT ?? "14313";
  return (
    <main
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) minmax(320px, 480px)",
        height: "100svh",
      }}
    >
      <div style={{ position: "relative", minWidth: 0 }}>
        <EditorScreen />
      </div>
      <TrialView base={`http://127.0.0.1:${port}`} />
    </main>
  );
}
