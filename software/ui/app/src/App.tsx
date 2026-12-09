// App shell: top bar, the persistent 3D bore on the left, a collapsible rail on the right, footer.
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { SCREENS } from "@pm/core";
import { useMoving, useReducedMotionDefault, useScanShortcuts, useScreen, useApp } from "@pm/core/react";
import { BoreScene } from "./scene/BoreScene";
import { SimBadge, StopButton } from "./ui/hud";
import { AppToaster, HelpButton, RAIL_SCREENS, ShortcutsDialog, ThemeMenu, railWidth, useAppShortcuts } from "./ui/chrome";
import { useRailOpen } from "./prefs";
import { ConnectScreen } from "./screens/Connect";
import { DemoScreen } from "./screens/Demo";
import { SetupScreen } from "./screens/Setup";
import { LiveScreen } from "./screens/Live";
import { ResultsScreen } from "./screens/Results";
import { TrialsScreen } from "./screens/Trials";
import { SettingsScreen } from "./screens/Settings";
import { useEvents } from "./events";

export const TOP = 72;
export const FOOT = 0;

export default function App() {
  const [screen, go] = useScreen();
  const moving = useMoving();
  const reduce = useApp((s) => s.settings.reduceMotion);
  const railOpen = useRailOpen(screen);
  const { help, setHelp } = useAppShortcuts(screen, go);
  useScanShortcuts();
  useReducedMotionDefault();
  useEvents();
  const hasRail = RAIL_SCREENS.includes(screen);
  const railW = railWidth(screen, railOpen);

  return (
    <Box position="fixed" inset={0} overflow="hidden" bg="canvas" className={reduce ? "reduce-motion" : undefined}>
      <Flex as="header" position="absolute" top={0} left={0} right={0} h={`${TOP}px`} px="24px" align="center" gap="16px" bg="surface" borderBottomWidth="1px" borderColor="line" zIndex={3}>
        <Text as="h1" className="wide" fontSize="24px" fontWeight="600" whiteSpace="nowrap" color="ink" letterSpacing="0.01em" mr="8px">
          Lumen
        </Text>
        <Flex as="nav" aria-label="Screens" gap="4px" flex="1" minW={0}>
          {SCREENS.map((s, i) => {
            const active = s.id === screen;
            return (
              <Button
                key={s.id}
                asChild
                variant="ghost"
                size="md"
                fontSize="18px"
                fontWeight={active ? "650" : "500"}
                color={active ? "ink" : "inkMuted"}
                bg={active ? "raised" : undefined}
                _hover={{ bg: active ? "raised" : "raisedHi", color: "ink" }}
                borderRadius="full"
                px="16px"
              >
                <a href={`#/${s.id}`} aria-current={active ? "page" : undefined} title={`${s.label} (${i + 1})`} onClick={(e) => (e.preventDefault(), go(s.id))}>
                  {s.label}
                </a>
              </Button>
            );
          })}
        </Flex>
        <SimBadge />
        <HelpButton onClick={() => setHelp(true)} />
        <ThemeMenu />
        <Box minW="132px" display="flex" justifyContent="flex-end">
          {moving && <StopButton />}
        </Box>
      </Flex>

      <Box
        position="absolute"
        top={`${TOP}px`}
        bottom={`${FOOT}px`}
        left={0}
        right={0}
        style={{ ["--rail-w" as string]: railW }}
      >
        <Box position="absolute" top={0} left={0} bottom={0} right={hasRail ? "var(--rail-w)" : 0} transition="right 240ms cubic-bezier(0.2, 0, 0, 1)">
          <BoreScene screen={screen} />
        </Box>
        {!hasRail && screen !== "demo" && <Box position="absolute" inset={0} bg="scrim" css={{ backdropFilter: "blur(8px)" }} />}
        <Box as="main" position="absolute" inset={0} zIndex={1} pointerEvents="none">
          {screen === "connect" && <ConnectScreen />}
          {screen === "demo" && <DemoScreen />}
          {screen === "setup" && <SetupScreen go={go} />}
          {screen === "live" && <LiveScreen go={go} />}
          {screen === "results" && <ResultsScreen go={go} />}
          {screen === "trials" && <TrialsScreen go={go} />}
          {screen === "settings" && <SettingsScreen />}
        </Box>
      </Box>

      <ShortcutsDialog open={help} onOpenChange={setHelp} />
      <AppToaster />
    </Box>
  );
}
