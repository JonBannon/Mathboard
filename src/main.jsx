import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import MathWhiteboard from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <MathWhiteboard />
  </StrictMode>
);
