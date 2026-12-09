// Bench tester entry (task 03a). One page, one card per part; runs on the simulated board or a real one over USB.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ChakraProvider } from "@chakra-ui/react";
import { ThemeProvider } from "next-themes";
import "@fontsource-variable/mona-sans/wdth.css";
import "./global.css";
import { system } from "./theme";
import App from "./App";
import { useFindings } from "./state/findings";
import { useSession } from "./state/session";

// Handles for the end-to-end tests (ui/qa); harmless in normal use.
(window as unknown as { __pmTester: unknown }).__pmTester = { session: useSession, findings: useFindings };

// next-themes injects an inline script meant for SSR; index.html already sets the theme class before first paint.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ChakraProvider value={system}>
      <ThemeProvider attribute="class" storageKey="pm-tester-theme" defaultTheme="system" enableSystem disableTransitionOnChange scriptProps={{ type: "application/json" }}>
        <App />
      </ThemeProvider>
    </ChakraProvider>
  </StrictMode>,
);
