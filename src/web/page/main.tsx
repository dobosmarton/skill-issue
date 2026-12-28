import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Page } from "./page.tsx";
import "./style.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no element called root");

createRoot(root).render(
  <StrictMode>
    <Page />
  </StrictMode>
);
