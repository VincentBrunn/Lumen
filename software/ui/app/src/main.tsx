import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ChakraProvider } from "@chakra-ui/react";
import { ThemeProvider } from "next-themes";
import { initConceptDefaults, installDemoDriver } from "@pm/core/react";
import "@fontsource-variable/mona-sans/wdth.css";
import "uplot/dist/uPlot.min.css";
import "./global.css";
import { system } from "./theme";
import App from "./App";
import { usePrefs } from "./prefs";

initConceptDefaults({ colormap: "berlin", theme: "app" });
installDemoDriver();
(window as unknown as { __pmPrefs: typeof usePrefs }).__pmPrefs = usePrefs;

// next-themes injects an inline script meant for SSR; on a client-only app React warns about it. Marking it a data
// block silences that; index.html already sets the theme class before first paint.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ChakraProvider value={system}>
      <ThemeProvider attribute="class" storageKey="pm-theme" defaultTheme="system" enableSystem disableTransitionOnChange scriptProps={{ type: "application/json" }}>
        <App />
      </ThemeProvider>
    </ChakraProvider>
  </StrictMode>,
);
