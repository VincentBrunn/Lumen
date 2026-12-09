// App chrome: theme menu (Light / Dark / System), side rail, toaster, keyboard shortcuts and their help dialog.
import { useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Box, type BoxProps, Button, CloseButton, Dialog, Flex, IconButton, Kbd, Menu, Portal, Stack, Table, Text, Toast, Toaster, createToaster } from "@chakra-ui/react";
import { useTheme } from "next-themes";
import { CircleCheck, Diamond, Info, Monitor, Moon, OctagonX, PanelRightClose, PanelRightOpen, Sun } from "lucide-react";
import { SCREENS, type ScreenId } from "@pm/core";
import { useApp } from "@pm/core/react";
import { usePrefs, useRailOpen } from "../prefs";

// ---------- theme ----------
export type ThemeChoice = "light" | "dark" | "system";

/** Switch theme with a short cross-fade (View Transitions API); a cut under reduced motion. */
export function useThemeSwitch() {
  const { theme, setTheme } = useTheme();
  const reduce = useApp((s) => s.settings.reduceMotion);
  const set = (t: ThemeChoice) => {
    const apply = () => flushSync(() => setTheme(t));
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!reduce && doc.startViewTransition && !navigator.webdriver) doc.startViewTransition(apply);
    else apply();
  };
  return { theme: (theme ?? "system") as ThemeChoice, set };
}

export const THEMES: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "Match system", Icon: Monitor },
];

export function ThemeMenu() {
  const { theme, set } = useThemeSwitch();
  const { resolvedTheme } = useTheme();
  const Cur = resolvedTheme === "light" ? Sun : Moon;
  return (
    <Menu.Root positioning={{ placement: "bottom-end" }}>
      <Menu.Trigger asChild>
        <IconButton variant="ghost" size="lg" aria-label={`Theme: ${theme}. Change theme (T)`} title="Theme (T)" color="ink">
          <Cur aria-hidden />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="220px" bg="surface" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="12px" p="6px">
            <Menu.RadioItemGroup value={theme} onValueChange={(e) => set(e.value as ThemeChoice)}>
              {THEMES.map(({ value, label, Icon }) => (
                <Menu.RadioItem key={value} value={value} fontSize="18px" py="10px" px="12px" borderRadius="8px" gap="10px" color="ink">
                  <Icon size={20} aria-hidden />
                  <Menu.ItemText>{label}</Menu.ItemText>
                  <Menu.ItemIndicator />
                </Menu.RadioItem>
              ))}
            </Menu.RadioItemGroup>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}

// ---------- rail ----------
export const RAIL_W: Partial<Record<ScreenId, string>> = { results: "clamp(460px, 29vw, 560px)" };
export const RAIL_DEFAULT_W = "clamp(400px, 25vw, 480px)";
export const RAIL_CLOSED_W = "64px";
/** Screens that use a rail; Trials and Settings use a centred column instead. */
export const RAIL_SCREENS: ScreenId[] = ["connect", "setup", "live", "results"];

export function railWidth(screen: ScreenId, open: boolean) {
  if (!RAIL_SCREENS.includes(screen)) return "0px";
  return open ? (RAIL_W[screen] ?? RAIL_DEFAULT_W) : RAIL_CLOSED_W;
}

/** Right-hand rail: a column of cards that scrolls; collapses to a 64 px strip ([ key). */
export function Rail({ screen, label, children, footer }: { screen: ScreenId; label: string; children: ReactNode; footer?: ReactNode }) {
  const open = useRailOpen(screen);
  const presenter = usePrefs((p) => p.presenter);
  const setRail = usePrefs((p) => p.setRail);
  const toggle = () => (screen === "live" && presenter ? usePrefs.getState().setPresenter(false) : setRail(screen, !open));
  return (
    <Flex as="aside" aria-label={label} direction="column" h="100%" bg="rail" borderLeftWidth="1px" borderColor="line" pointerEvents="auto" minW={0}>
      {open ? (
        <>
          <Flex align="center" justify="space-between" px="20px" pt="14px" pb="4px" gap="12px">
            <Text as="h2" fontSize="18px" fontWeight="600" color="inkMuted">
              {label}
            </Text>
            <IconButton variant="ghost" size="md" aria-label="Collapse panel ([)" title="Collapse panel ([)" onClick={toggle} color="inkMuted">
              <PanelRightClose aria-hidden />
            </IconButton>
          </Flex>
          <Stack flex="1" minH={0} overflowY="auto" gap="12px" px="16px" pb="16px" pt="6px">
            {children}
          </Stack>
          {footer && (
            <Box px="16px" py="14px" borderTopWidth="1px" borderColor="line" bg="rail">
              {footer}
            </Box>
          )}
        </>
      ) : (
        <Flex direction="column" align="center" pt="14px">
          <IconButton variant="ghost" size="lg" aria-label={`Show ${label.toLowerCase()} ([)`} title="Show panel ([)" onClick={toggle} color="ink">
            <PanelRightOpen aria-hidden />
          </IconButton>
        </Flex>
      )}
    </Flex>
  );
}

// ---------- toasts ----------
export const toaster = createToaster({ placement: "bottom-end", pauseOnPageIdle: true, max: 3, overlap: false, gap: 12 });

type Tone = "success" | "info" | "warning" | "error";
export function notify(title: string, opts: { tone?: Tone; description?: string; action?: { label: string; onClick: () => void } } = {}) {
  toaster.create({ title, description: opts.description, type: opts.tone ?? "success", duration: opts.action ? 8000 : 4000, action: opts.action });
}

const TOAST_ICON: Record<string, { Icon: typeof Info; bg?: string; fg?: string }> = {
  success: { Icon: CircleCheck },
  info: { Icon: Info },
  warning: { Icon: Diamond, bg: "#F5C518", fg: "#000000" },
  error: { Icon: OctagonX, bg: "#B3261E", fg: "#FFFFFF" },
};

export function AppToaster() {
  return (
    <Portal>
      <Toaster toaster={toaster} insetInline={{ mdDown: "4" }}>
        {(t) => {
          const k = TOAST_ICON[t.type ?? "success"] ?? TOAST_ICON.success;
          return (
            <Toast.Root
              width="420px"
              bg={k.bg ?? "surface"}
              color={k.fg ?? "ink"}
              borderWidth="1px"
              borderColor={k.bg ?? "line"}
              boxShadow="float"
              borderRadius="14px"
              px="16px"
              py="14px"
              gap="12px"
            >
              <k.Icon size={24} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
              <Stack gap="2px" flex="1" maxWidth="100%">
                {t.title && (
                  <Toast.Title fontSize="19px" fontWeight="600">
                    {t.title}
                  </Toast.Title>
                )}
                {t.description && (
                  <Toast.Description fontSize="18px" color={k.fg ? undefined : "inkMuted"}>
                    {t.description}
                  </Toast.Description>
                )}
              </Stack>
              {t.action && (
                <Toast.ActionTrigger asChild>
                  <Button size="sm" variant="outline" fontSize="17px" color="inherit" borderColor="currentColor">
                    {t.action.label}
                  </Button>
                </Toast.ActionTrigger>
              )}
              <Toast.CloseTrigger asChild>
                <CloseButton size="sm" color="inherit" aria-label="Dismiss" />
              </Toast.CloseTrigger>
            </Toast.Root>
          );
        }}
      </Toaster>
    </Portal>
  );
}

// ---------- keyboard ----------
const SHORTCUTS: [string, string][] = [
  ["Space", "Pause or resume the scan"],
  ["Esc", "Stop everything now (motors off)"],
  ["T", "Switch light / dark theme"],
  ["[", "Collapse or show the side panel"],
  ["P", "Presenter mode on Live"],
  ["1 – 6", "Go to Device, Setup, Live, Results, Trials, Settings"],
  ["?", "Show these shortcuts"],
];

export function useAppShortcuts(screen: ScreenId, go: (s: ScreenId) => void) {
  const { set } = useThemeSwitch();
  const { resolvedTheme } = useTheme();
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable)) return;
      const p = usePrefs.getState();
      if (e.key === "t" || e.key === "T") set(resolvedTheme === "light" ? "dark" : "light");
      else if (e.key === "[") {
        if (screen === "live" && p.presenter) p.setPresenter(false);
        else p.setRail(screen, !(p.railOpen[screen] ?? true));
      } else if ((e.key === "p" || e.key === "P") && screen === "live") p.setPresenter(!p.presenter);
      else if (e.key === "?") setHelp((h) => !h);
      else if (/^[1-7]$/.test(e.key)) go(SCREENS[Number(e.key) - 1].id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, go, set, resolvedTheme]);
  return { help, setHelp };
}

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={(e) => onOpenChange(e.open)} placement="center" motionPreset="scale">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="16px" maxW="620px">
            <Dialog.Header>
              <Dialog.Title fontSize="24px">Keyboard shortcuts</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Table.Root size="md" css={{ "& td": { fontSize: "19px", borderColor: "var(--chakra-colors-line)", py: "10px" } }}>
                <Table.Body>
                  {SHORTCUTS.map(([k, d]) => (
                    <Table.Row key={k} bg="transparent">
                      <Table.Cell w="140px">
                        <Kbd fontSize="17px" bg="raised" color="ink" borderColor="edge">
                          {k}
                        </Kbd>
                      </Table.Cell>
                      <Table.Cell>{d}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Root>
            </Dialog.Body>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="md" aria-label="Close" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}

export function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="lg" onClick={onClick} aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)" color="ink" px="10px" fontSize="20px" fontWeight="650">
      ?
    </Button>
  );
}

// ---------- layout slots ----------
/** The scene area (left of the rail). Screens put overlays here. */
export function SceneLayer(props: BoxProps) {
  return <Box position="absolute" top={0} left={0} bottom={0} right="var(--rail-w)" pointerEvents="none" {...props} />;
}
/** The rail column (right). */
export function RailSlot({ children }: { children: ReactNode }) {
  return (
    <Box position="absolute" top={0} right={0} bottom={0} w="var(--rail-w)" transition="width 240ms cubic-bezier(0.2, 0, 0, 1)" overflow="hidden">
      {children}
    </Box>
  );
}

