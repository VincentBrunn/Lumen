// Settings: display, scan defaults, simulator, clear local data. A centred column of three cards (no rail).
import { useState } from "react";
import { Box, Button, Dialog, Field, Flex, Grid, Kbd, NativeSelect, Portal, SegmentGroup, Switch, Text } from "@chakra-ui/react";
import { Trash2 } from "lucide-react";
import { COLORMAPS, COLORMAP_IDS, POCKETS, legendGradient, type ColormapId, type PocketContents } from "@pm/core";
import { useApp } from "@pm/core/react";
import { Card } from "../ui/hud";
import { NumField } from "../ui/fields";
import { notify, useThemeSwitch, THEMES } from "../ui/chrome";
import { usePrefs, useColormap } from "../prefs";
import { useMode } from "../theme";

const CONTENTS: { value: PocketContents; label: string }[] = [
  { value: "hard", label: "Hard" },
  { value: "soft", label: "Soft" },
  { value: "normal", label: "Normal" },
  { value: "empty", label: "Empty" },
];
const OPTION_STYLE = { background: "var(--chakra-colors-surface)", color: "var(--chakra-colors-ink)" };

function Section({ children }: { children: string }) {
  return (
    <Text as="h3" fontSize="19px" fontWeight="600" color="ink">
      {children}
    </Text>
  );
}
function FieldName({ id, children }: { id?: string; children: string }) {
  return (
    <Text id={id} fontSize="18px" color="inkMuted" fontWeight="500" mb="6px">
      {children}
    </Text>
  );
}

/** Labelled switch on semantic tokens (help text stays ≥ 4.5:1 in both themes). */
function Toggle({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Switch.Root size="lg" checked={checked} onCheckedChange={(e) => onChange(e.checked)} alignItems="flex-start" gap="12px">
      <Switch.HiddenInput />
      <Switch.Control mt="2px" borderWidth="1px" borderColor="edge">
        <Switch.Thumb />
      </Switch.Control>
      <Switch.Label fontSize="19px" fontWeight="500" color="ink" lineHeight="1.3">
        {label}
        {help && (
          <Text as="span" display="block" color="inkMuted" fontSize="18px" fontWeight="400" mt="2px">
            {help}
          </Text>
        )}
      </Switch.Label>
    </Switch.Root>
  );
}

export function SettingsScreen() {
  const s = useApp((st) => st.settings);
  const a = useApp.getState();
  const set = a.setSettings;
  const [confirm, setConfirm] = useState(false);
  const { theme, set: setTheme } = useThemeSwitch();
  const mode = useMode();
  const pick = usePrefs((p) => p.colormap);
  const inUse = useColormap();

  const clear = async () => {
    await a.clearLocalData();
    a.setSettings({ colormap: "berlin", theme: "app" });
    usePrefs.getState().setColormap("auto");
    setConfirm(false);
    notify("Local data cleared", { description: "Saved runs removed and settings reset." });
  };

  return (
    <Box position="absolute" inset="24px" pointerEvents="none">
      <Grid maxW="1600px" h="100%" mx="auto" templateColumns="1fr 1fr 1.15fr" templateRows="minmax(0, 1fr)" gap="16px">
        <Card title="Display" overflowY="auto">
          <Flex direction="column" gap="22px">
            <Box>
              <FieldName id="theme-l">Theme</FieldName>
              <SegmentGroup.Root size="lg" value={theme} onValueChange={(e) => e.value && setTheme(e.value as (typeof THEMES)[number]["value"])} aria-labelledby="theme-l">
                <SegmentGroup.Indicator />
                <SegmentGroup.Items
                  items={THEMES.map(({ value, label, Icon }) => ({
                    value,
                    label: (
                      <Flex as="span" align="center" gap="8px">
                        <Icon size={20} aria-hidden />
                        {label}
                      </Flex>
                    ),
                  }))}
                  fontSize="19px"
                />
              </SegmentGroup.Root>
            </Box>

            <Field.Root>
              <Field.Label fontSize="18px" color="inkMuted" fontWeight="500">
                Colour map
              </Field.Label>
              <NativeSelect.Root size="lg">
                <NativeSelect.Field fontSize="19px" bg="raised" color="ink" borderColor="edge" value={pick} onChange={(e) => usePrefs.getState().setColormap(e.currentTarget.value as "auto" | ColormapId)}>
                  <option value="auto" style={OPTION_STYLE}>
                    Automatic (berlin on dark, vik on light)
                  </option>
                  {COLORMAP_IDS.map((id) => (
                    <option key={id} value={id} style={OPTION_STYLE}>
                      {COLORMAPS[id].label}
                    </option>
                  ))}
                </NativeSelect.Field>
                <NativeSelect.Indicator color="ink" />
              </NativeSelect.Root>
              <Box h="22px" w="100%" mt="10px" borderRadius="6px" borderWidth="1px" borderColor="edge" style={{ background: legendGradient(inUse, 32) }} aria-hidden />
              <Flex justify="space-between" w="100%" fontSize="18px" color="inkMuted" mt="2px">
                <span>← softer</span>
                <span>normal</span>
                <span>stiffer →</span>
              </Flex>
              <Field.HelperText fontSize="18px" color="inkMuted" lineHeight="1.4">
                {pick === "auto" ? `In use on the ${mode} theme: ${COLORMAPS[inUse].label}. ` : ""}
                {COLORMAPS[inUse].note}
              </Field.HelperText>
            </Field.Root>

            <Box>
              <FieldName id="thu">Angle shown as</FieldName>
              <SegmentGroup.Root size="lg" value={s.thetaUnits} onValueChange={(e) => e.value && set({ thetaUnits: e.value as "deg" | "mm" })} aria-labelledby="thu">
                <SegmentGroup.Indicator />
                <SegmentGroup.Items
                  items={[
                    { value: "deg", label: "Degrees" },
                    { value: "mm", label: "mm of arc" },
                  ]}
                  fontSize="19px"
                />
              </SegmentGroup.Root>
            </Box>

            <Toggle label="Reduce motion" help="Camera moves and counters become cuts." checked={s.reduceMotion} onChange={(v) => set({ reduceMotion: v })} />
            <Toggle label="Sound when a scan completes" help="Off by default." checked={s.sound} onChange={(v) => set({ sound: v })} />
            <Toggle label="Show pocket numbers 1–5" help="Validation reference overlay on map and tube." checked={s.showPockets} onChange={(v) => set({ showPockets: v })} />

            <Box borderTopWidth="1px" borderColor="line" pt="16px">
              <FieldName>Keyboard shortcuts</FieldName>
              <Text fontSize="19px" lineHeight="1.6">
                Press{" "}
                <Kbd fontSize="18px" bg="raised" color="ink" borderColor="edge">
                  ?
                </Kbd>{" "}
                anywhere to see them all.{" "}
                <Kbd fontSize="18px" bg="raised" color="ink" borderColor="edge">
                  T
                </Kbd>{" "}
                switches theme,{" "}
                <Kbd fontSize="18px" bg="raised" color="ink" borderColor="edge">
                  Esc
                </Kbd>{" "}
                stops the robot.
              </Text>
            </Box>
          </Flex>
        </Card>

        <Card title="Scan defaults" overflowY="auto">
          <Flex direction="column" gap="16px">
            <Section>Grid</Section>
            <Grid templateColumns="repeat(2, auto)" gap="14px" justifyContent="start">
              <NumField label="Coarse, axial" unit="mm" value={s.grid.coarse.dx} min={2} max={30} onChange={(v) => set({ grid: { ...s.grid, coarse: { ...s.grid.coarse, dx: v } } })} />
              <NumField label="Coarse, angle" unit="°" value={s.grid.coarse.dth} min={2} max={60} onChange={(v) => set({ grid: { ...s.grid, coarse: { ...s.grid.coarse, dth: v } } })} />
              <NumField label="Fine, axial" unit="mm" value={s.grid.fine.dx} min={1} max={15} onChange={(v) => set({ grid: { ...s.grid, fine: { ...s.grid.fine, dx: v } } })} />
              <NumField label="Fine, angle" unit="°" value={s.grid.fine.dth} min={1} max={30} onChange={(v) => set({ grid: { ...s.grid, fine: { ...s.grid.fine, dth: v } } })} />
            </Grid>
            <Section>Press limits</Section>
            <Flex gap="14px" wrap="wrap">
              <NumField label="Max depth" unit="mm" value={s.limits.maxDepth} min={0.5} max={6} step={0.5} onChange={(v) => set({ limits: { ...s.limits, maxDepth: v } })} />
              <NumField label="Max force" unit="nominal N" value={s.limits.maxForce} min={0.5} max={6} step={0.5} onChange={(v) => set({ limits: { ...s.limits, maxForce: v } })} />
            </Flex>
            <Text fontSize="18px" color="inkMuted" mt="-6px">
              Each press stops at whichever limit comes first.
            </Text>
            <Section>Stiffness thresholds, relative to normal wall</Section>
            <Flex gap="14px" wrap="wrap">
              <NumField label="Stiffer at or above" unit="×" value={s.thresholds.stiffer} min={1.1} max={3} step={0.1} onChange={(v) => set({ thresholds: { ...s.thresholds, stiffer: +v.toFixed(2) } })} />
              <NumField label="Softer at or below" unit="×" value={s.thresholds.softer} min={0.3} max={0.95} step={0.05} onChange={(v) => set({ thresholds: { ...s.thresholds, softer: +v.toFixed(2) } })} />
            </Flex>
          </Flex>
        </Card>

        <Card title="Simulator" overflowY="auto">
          <Flex direction="column" gap="16px">
            <Flex gap="14px" wrap="wrap">
              <NumField label="Seed" value={s.simSeed} min={0} max={99999} onChange={(v) => set({ simSeed: Math.round(v) })} />
              <NumField label="Noise" unit="× default" value={s.simNoise} min={0} max={4} step={0.25} onChange={(v) => set({ simNoise: v })} />
            </Flex>
            <Section>Pocket contents in the simulated phantom</Section>
            <Flex direction="column" gap="8px">
              {POCKETS.map((p) => (
                <Flex key={p.id} align="center" gap="12px">
                  <Text w="96px" flexShrink={0} fontSize="19px" id={`sp-${p.id}`}>
                    Pocket {p.id}
                  </Text>
                  <SegmentGroup.Root size="md" value={s.simContents[p.id]} onValueChange={(e) => e.value && set({ simContents: { ...s.simContents, [p.id]: e.value as PocketContents } })} aria-labelledby={`sp-${p.id}`}>
                    <SegmentGroup.Indicator />
                    <SegmentGroup.Items items={CONTENTS} fontSize="18px" />
                  </SegmentGroup.Root>
                </Flex>
              ))}
            </Flex>
            <Toggle label="Include simulated trials" help="Fills Trials and Results with 13 generated runs." checked={s.demoTrials} onChange={(v) => set({ demoTrials: v })} />
            <Box borderTopWidth="1px" borderColor="line" pt="16px">
              <Button size="lg" fontSize="19px" colorPalette="gray" variant="outline" onClick={() => setConfirm(true)}>
                <Trash2 aria-hidden /> Clear local data…
              </Button>
            </Box>
          </Flex>
        </Card>
      </Grid>

      <Dialog.Root open={confirm} onOpenChange={(e) => setConfirm(e.open)} role="alertdialog" placement="center">
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="card" maxW="600px">
              <Dialog.Header>
                <Dialog.Title fontSize="24px">Clear local data?</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body fontSize="19px" lineHeight="1.45">
                This deletes saved runs on this computer and resets every setting. It can’t be undone. Export runs you want to keep first.
              </Dialog.Body>
              <Dialog.Footer>
                <Dialog.ActionTrigger asChild>
                  <Button variant="outline" size="lg" fontSize="19px">
                    Keep data
                  </Button>
                </Dialog.ActionTrigger>
                <Button size="lg" fontSize="19px" variant="solid" onClick={() => void clear()}>
                  <Trash2 aria-hidden /> Clear local data
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </Box>
  );
}
