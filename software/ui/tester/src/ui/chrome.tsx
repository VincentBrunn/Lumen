// Page chrome: theme menu, toasts, the global Esc = Stop all key.
import { useEffect } from "react";
import { Button, CloseButton, IconButton, Menu, Portal, Stack, Toast, Toaster, createToaster } from "@chakra-ui/react";
import { useTheme } from "next-themes";
import { CircleCheck, Diamond, Info, Monitor, Moon, OctagonX, Sun } from "lucide-react";
import { useSession } from "../state/session";

export type ThemeChoice = "light" | "dark" | "system";
const THEMES: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "Match system", Icon: Monitor },
];

export function ThemeMenu() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const Cur = resolvedTheme === "dark" ? Moon : Sun;
  return (
    <Menu.Root positioning={{ placement: "bottom-end" }}>
      <Menu.Trigger asChild>
        <IconButton variant="ghost" size="md" aria-label={`Theme: ${theme ?? "system"}. Change theme`} title="Theme" color="ink">
          <Cur aria-hidden />
        </IconButton>
      </Menu.Trigger>
      {/* Not portalled: the menu stays inside the top bar's banner landmark (axe region rule). */}
      <Menu.Positioner>
        <Menu.Content minW="200px" bg="surface" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="12px" p="6px">
          <Menu.RadioItemGroup value={theme ?? "system"} onValueChange={(e) => setTheme(e.value)}>
            {THEMES.map(({ value, label, Icon }) => (
              <Menu.RadioItem key={value} value={value} fontSize="16px" py="8px" px="10px" borderRadius="8px" gap="10px" color="ink">
                <Icon size={18} aria-hidden />
                <Menu.ItemText>{label}</Menu.ItemText>
                <Menu.ItemIndicator />
              </Menu.RadioItem>
            ))}
          </Menu.RadioItemGroup>
        </Menu.Content>
      </Menu.Positioner>
    </Menu.Root>
  );
}

// ---------------------------------------------------------------- toasts
export const toaster = createToaster({ placement: "bottom-end", pauseOnPageIdle: true, max: 3, overlap: false, gap: 12 });

type Tone = "success" | "info" | "warning" | "error";
export function notify(title: string, opts: { tone?: Tone; description?: string } = {}) {
  toaster.create({ title, description: opts.description, type: opts.tone ?? "success", duration: opts.tone === "error" ? 8000 : 5000 });
}

const TOAST_ICON: Record<string, { Icon: typeof Info; bg?: string; fg?: string }> = {
  success: { Icon: CircleCheck },
  info: { Icon: Info },
  warning: { Icon: Diamond, bg: "#F5C518", fg: "#000000" },
  error: { Icon: OctagonX, bg: "#B3261E", fg: "#FFFFFF" },
};

export function PageToaster() {
  return (
    <Portal>
      <Toaster toaster={toaster} insetInline={{ mdDown: "4" }}>
        {(t) => {
          const k = TOAST_ICON[t.type ?? "success"] ?? TOAST_ICON.success;
          return (
            <Toast.Root
              width="400px"
              bg={k.bg ?? "surface"}
              color={k.fg ?? "ink"}
              borderWidth="1px"
              borderColor={k.bg ?? "line"}
              boxShadow="float"
              borderRadius="12px"
              px="14px"
              py="12px"
              gap="10px"
            >
              <k.Icon size={22} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
              <Stack gap="2px" flex="1" maxWidth="100%">
                {t.title && (
                  <Toast.Title fontSize="16px" fontWeight="600">
                    {t.title}
                  </Toast.Title>
                )}
                {t.description && (
                  <Toast.Description fontSize="15px" color={k.fg ? undefined : "inkMuted"}>
                    {t.description}
                  </Toast.Description>
                )}
              </Stack>
              {t.action && (
                <Toast.ActionTrigger asChild>
                  <Button size="sm" variant="outline" color="inherit" borderColor="currentColor">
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

/** Esc stops everything, from anywhere on the page (also inside a text field: safety first). */
export function useStopKey() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      void useSession.getState().stopAll();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);
}
