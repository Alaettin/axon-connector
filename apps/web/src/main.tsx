import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { Api } from "@/bereiche/Api";
import { AssetsUndWerte } from "@/bereiche/AssetsUndWerte";
import { Datenmodell } from "@/bereiche/Datenmodell";
import { Dokumente } from "@/bereiche/Dokumente";
import { Einstellungen } from "@/bereiche/Einstellungen";
import { Monitoring } from "@/bereiche/Monitoring";
import { KonnektorRahmen } from "@/layout/KonnektorRahmen";
import { AnmeldungRoute } from "@/routes/AnmeldungRoute";
import { KonnektorenRoute } from "@/routes/KonnektorenRoute";
import { Waechter } from "@/routes/Waechter";
import { useAuth } from "@/store/auth";
import "@/styles/tokens.css";

/**
 * Fragt einmal beim Start, wer angemeldet ist.
 *
 * Genau einmal, und auf der Wurzel: jede Route selbst fragen zu lassen hiesse, bei jedem
 * Wechsel neu zu fragen.
 */
function Wurzel() {
  const pruefe = useAuth((z) => z.pruefe);
  useEffect(() => {
    void pruefe();
  }, [pruefe]);
  return <Waechter />;
}

const router = createBrowserRouter([
  { path: "/anmeldung", element: <AnmeldungRoute /> },
  {
    element: <Wurzel />,
    children: [
      { path: "/", element: <Navigate to="/konnektoren" replace /> },
      { path: "/konnektoren", element: <KonnektorenRoute /> },
      {
        path: "/k/:konnektorId",
        element: <KonnektorRahmen />,
        children: [
          { index: true, element: <Navigate to="assets" replace /> },
          { path: "assets", element: <AssetsUndWerte /> },
          { path: "datenmodell", element: <Datenmodell /> },
          { path: "dokumente", element: <Dokumente /> },
          { path: "api", element: <Api /> },
          { path: "monitoring", element: <Monitoring /> },
          { path: "einstellungen", element: <Einstellungen /> },
        ],
      },
    ],
  },
]);

const wurzel = document.getElementById("wurzel");
if (wurzel === null) throw new Error("Das Wurzelelement fehlt in der index.html.");

createRoot(wurzel).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
