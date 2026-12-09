// The simulated bench (sim only): break a part on purpose and see what a person at the bench would see and feel.
// This is how every Diagnose path can be tried without hardware.
import { Box, Button, Collapsible, Flex, Grid, NativeSelect, Text } from "@chakra-ui/react";
import { ChevronDown, FlaskConical } from "lucide-react";
import { useState } from "react";
import { PART_FAULTS, SIM_PARTS, SimBoard, type FaultKind, type MotorFeel, type SimPart } from "../board";
import { cardDef, type CardId } from "../cards/defs";
import { useSession } from "../state/session";
import { useSimBench } from "../state/simBench";
import { fmt } from "./kit";

const FEEL: Record<MotorFeel, string> = { free: "free (turns by hand)", holding: "held firm", turning: "turning", buzzing: "buzzing, not turning" };

export function SimBench() {
  const board = useSession((s) => s.board);
  const phys = useSimBench((s) => s.phys);
  // Faults live on the simulated hardware (tests may set them too); re-render after a change here, and with every
  // physical update (5 times a second) for changes made elsewhere.
  const [, bump] = useState(0);
  if (!(board instanceof SimBoard)) return null;
  const current = (p: SimPart) => board.hardware.fault(p);
  const set = (p: SimPart, v: string) => {
    board.setFault(p, v ? (v as FaultKind) : null);
    bump((n) => n + 1);
  };
  const broken = SIM_PARTS.filter((p) => current(p));
  return (
    <Collapsible.Root data-testid="sim-bench">
      <Box borderWidth="1.5px" borderStyle="dashed" borderColor="edge" borderRadius="card" bg="surface" px="16px" py="10px">
        <Collapsible.Trigger asChild>
          <Button variant="plain" w="100%" justifyContent="space-between" px="0" h="auto" py="4px" color="ink" data-testid="sim-bench-toggle">
            <Flex align="center" gap="10px" textAlign="left">
              <FlaskConical size={20} aria-hidden />
              <Box>
                <Text fontSize="17px" fontWeight="650">
                  Simulated bench: break a part, see what you would feel
                </Text>
                <Text fontSize="14px" color="inkMuted" fontWeight="400">
                  {broken.length ? `Broken now: ${broken.map((p) => cardDef(p as CardId).title).join(", ")}.` : "Every part works. Inject a fault to try a Diagnose panel."}
                </Text>
              </Box>
            </Flex>
            <ChevronDown size={20} aria-hidden />
          </Button>
        </Collapsible.Trigger>
        <Collapsible.Content>
          <Grid templateColumns={{ base: "1fr", lg: "minmax(0, 1.5fr) minmax(0, 1fr)" }} gap="22px" mt="12px" alignItems="start">
            <Grid templateColumns="repeat(auto-fill, minmax(260px, 1fr))" gap="10px 16px">
              {SIM_PARTS.map((p) => (
                <Box key={p}>
                  <Text asChild fontSize="14px" color="inkMuted" fontWeight="500">
                    <label htmlFor={`fault-${p}`}>
                      {cardDef(p as CardId).n}. {cardDef(p as CardId).title}
                    </label>
                  </Text>
                  <NativeSelect.Root size="sm" mt="2px">
                    <NativeSelect.Field
                      id={`fault-${p}`}
                      value={current(p) ?? ""}
                      onChange={(e) => set(p, e.currentTarget.value)}
                      fontSize="14px"
                      bg="surface"
                      borderColor="edge"
                      color="ink"
                      data-testid={`fault-${p}`}
                    >
                      <option value="">Works</option>
                      {PART_FAULTS[p].map((f) => (
                        <option key={f.kind} value={f.kind}>
                          {f.label}
                        </option>
                      ))}
                    </NativeSelect.Field>
                    <NativeSelect.Indicator />
                  </NativeSelect.Root>
                </Box>
              ))}
            </Grid>
            <Box fontSize="15px" lineHeight="1.6" data-testid="sim-phys">
              <Text fontSize="14px" color="inkMuted" fontWeight="500" mb="2px">
                What you would see and feel now
              </Text>
              {phys ? (
                <>
                  <Text>RGB LED: {phys.led ? "lit" : "off"}</Text>
                  <Text>Drivers: {phys.driversLive ? "energised" : "off"}</Text>
                  <Text>
                    Carriage: {fmt(phys.adv.mm, 1)} mm from the home switch, motor {FEEL[phys.adv.feel]}
                    {phys.adv.atHardStop ? ", at a hard stop" : ""}
                  </Text>
                  <Text>
                    Probe shaft: {fmt((((phys.rot.deg % 360) + 360) % 360), 0)}°, motor {FEEL[phys.rot.feel]}
                  </Text>
                  <Text>
                    Servo: {phys.servo.pulses ? "getting pulses" : "no pulses"}, horn at {fmt(phys.servo.hornDeg, 0)}°{phys.servo.stalled ? ", pushing on the rack end" : ""}
                  </Text>
                  <Text>
                    Home switch {phys.advSwitchPressed ? "pressed" : "free"}; vane {phys.vaneInSlot ? "in the slot" : "clear of the slot"}; push on the tip {fmt(phys.tipPushN, 1)} N
                  </Text>
                </>
              ) : (
                <Text color="inkMuted">–</Text>
              )}
            </Box>
          </Grid>
        </Collapsible.Content>
      </Box>
    </Collapsible.Root>
  );
}
