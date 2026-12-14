import { createRoot } from "react-dom/client"
import { App } from "./App"
import "./styles"

// The editor's HTML (tokenEditorProvider) always carries the root element.
createRoot(document.getElementById("root")!).render(<App />)
