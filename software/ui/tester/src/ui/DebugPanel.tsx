// Debug mode: the live level of the 12 assigned GPIOs and a slow 1 Hz pulse on the output pins that may be
// pulsed, so a meter or an LED can trace a wire. Only the assigned pins: never strapping, USB or UART pins.
import { useEffect, useState } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { Bug, Circle, CircleDot, PowerOff, Square, Waves } from "lucide-react";
import { ASSIGNED_PINS, LIM, type PinInfo } from "../board";
import { explain, useSession } from "../state/session";
import { useUi } from "../state/ui";

/** Where each pin goes (docs/bench/wiring-pinmap.md). */
const GOES_TO: Record<number, string> = {
  4: "U2 A4988 STEP (advance)",
  5: "U2 DIR (advance)",
  6: "U2 and U3 EN (active-low; the carriers pull it low, so enabled until driven)",
  7: "U3 A4988 STEP (rotation)",
  15: "U3 DIR (rotation)",
  16: "M3 MG90S signal (orange)",
  18: "S2 LM393 slot sensor DO",
  8: "U6 AS5600 SDA",
  9: "U6 AS5600 SCL",
  12: "U5 HX711 DT (DOUT)",
  13: "U5 HX711 SCK",
  14: "S1 lever switch NC (C to GND)",
};

/** Why a pin cannot be pulsed, in plain words. */
const NO_PULSE: Record<number, string> = {
  16: "Not pulsed: a long pulse would drive the servo to an end. Attach the servo instead: orange to brown reads about 0.25 V DC.",
  18: "Input: watch the level while you pass a card.",
  8: "Shared I²C bus: not pulsed. Both lines read high at rest.",
  9: "Shared I²C bus: not pulsed. Both lines read high at rest.",
  12: "Input: High nearly all the time, even on a working HX711: the board reads each sample within a millisecond of DOUT going low. Judge the HX711 by the Rate on card 9.",
  14: "Input: low at rest, high when pressed.",
};

/** What to look for while a pin pulses. */
const PULSE_HINT: Record<number, string> = {
  4: "Meter U2 STEP to GND: 0 V and 3.3 V, once a second. The motor does not step (the drivers are released).",
  5: "Meter U2 DIR to GND: 0 V and 3.3 V, once a second.",
  6: "The drivers energise for half of every second: both shafts lock and free once a second. Meter EN: 0 V (locked) and 3.3 V (free).",
  7: "Meter U3 STEP to GND: 0 V and 3.3 V, once a second.",
  15: "Meter U3 DIR to GND: 0 V and 3.3 V, once a second.",
  13: "Meter HX711 SCK to GND. The HX711 sleeps while SCK is high, so the load cell shows no samples meanwhile.",
};

export function DebugPanel() {
  const debug = useSession((s) => s.debug);
  const io = useSession((s) => s.io);
  const open = useSession((s) => s.link === "open");
  const running = useSession((s) => s.running);
  const focus = useUi((s) => s.pinFocus);
  const [msg, setMsg] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pulsing = io?.pulse ?? null;
  const pins = io?.pins;

  // A pulse ends by itself after 60 s, or by Stop all: say so instead of leaving the old line.
  useEffect(() => {
    if (pulsing === null) setMsg((m) => (m?.tone === "info" ? null : m));
  }, [pulsing]);

  if (!debug) return null;

  const send = async (fn: () => Promise<unknown>, ok: string | null) => {
    const b = useSession.getState().board;
    if (!b) return;
    setBusy(true);
    try {
      await fn();
      setMsg(ok ? { tone: "info", text: ok } : null);
    } catch (e) {
      const code = (e as { code?: string }).code;
      setMsg({ tone: "error", text: code === "busy" ? `Refused: ${(e as Error).message}.` : explain(e) });
    } finally {
      setBusy(false);
    }
  };
  const pulse = (p: PinInfo) =>
    send(
      () => useSession.getState().board!.request("bench.pulse", { gpio: p.gpio, on: true }),
      `Pulsing GPIO${p.gpio} (${p.net}) at 1 Hz. It stops by itself after ${LIM.PULSE_MAX_MS / 1000} s, or press Stop pulse.`,
    );
  const stopPulse = () => send(() => useSession.getState().board!.request("bench.pulse", { on: false }), null);
  const release = () => send(() => useSession.getState().board!.request("bench.enable", { on: false }), "Motors released. Now a pin can be pulsed.");

  return (
    <Box
      as="section"
      id="debug-panel"
      tabIndex={-1}
      aria-labelledby="debug-title"
      bg="surface"
      borderWidth="1.5px"
      borderStyle="dashed"
      borderColor="edge"
      borderRadius="card"
      px="22px"
      py="18px"
      scrollMarginTop="88px"
      data-testid="debug-panel"
      outline="none"
    >
      <Flex align="flex-start" justify="space-between" gap="14px" wrap="wrap">
        <Box minW={0}>
          <Flex align="center" gap="10px">
            <Bug size={22} aria-hidden />
            <Text as="h2" id="debug-title" fontSize="22px" fontWeight="650" color="strong">
              Debug mode: raw pins
            </Text>
          </Flex>
          <Text fontSize="15px" color="inkMuted" mt="4px" maxW="90ch" lineHeight="1.45">
            The level of each assigned pin, read 10 times a second. Pulse an output once a second to follow its wire with a meter or an LED. Only these 12 pins:
            the strapping pins (0, 3, 45, 46), USB (19, 20) and the UART bridge (43, 44) are never touched.
          </Text>
        </Box>
        <Flex gap="8px" wrap="wrap">
          {io?.en && (
            <Button size="sm" fontSize="14px" variant="outline" borderColor="edge" color="ink" bg="surface" gap="6px" onClick={release} disabled={!open || busy || running !== null} data-testid="debug-release">
              <PowerOff size={16} aria-hidden /> Release motors
            </Button>
          )}
          <Button
            size="sm"
            fontSize="14px"
            variant="outline"
            borderColor="edge"
            color="ink"
            bg="surface"
            onClick={() => {
              useUi.getState().setPinFocus(null);
              void useSession.getState().setDebug(false);
            }}
            data-testid="debug-off"
          >
            Turn debug mode off
          </Button>
        </Flex>
      </Flex>

      <Text fontSize="14px" color="inkMuted" mt="8px">
        Pulsing needs the motors released and nothing moving.{io?.en ? " The motors are energised now." : ""} Stop all (Esc) also ends a pulse.
      </Text>

      {msg && (
        <Text role="status" aria-live="polite" fontSize="15px" mt="8px" fontWeight={msg.tone === "error" ? 600 : 400} data-testid="debug-msg" data-tone={msg.tone}>
          {msg.text}
        </Text>
      )}

      <Box as="table" w="100%" mt="12px" style={{ borderCollapse: "collapse" }} data-testid="pin-table">
        <Box as="thead">
          <Box as="tr" textAlign="left" fontSize="14px" color="inkMuted">
            {["GPIO", "Net", "Goes to", "Level now", "1 Hz pulse"].map((h) => (
              <Box as="th" key={h} fontWeight="500" pb="6px" pr="14px">
                {h}
              </Box>
            ))}
          </Box>
        </Box>
        <Box as="tbody">
          {ASSIGNED_PINS.map((p) => {
            const lv = pins ? pins[String(p.gpio)] : undefined;
            const level = lv === undefined ? null : lv === 1;
            const me = pulsing === p.gpio;
            const focused = focus === p.gpio || (focus === 8 && p.gpio === 9);
            return (
              <Box
                as="tr"
                key={p.gpio}
                borderTopWidth="1px"
                borderColor="line"
                bg={focused ? "raised" : undefined}
                data-testid={`pin-${p.gpio}`}
                data-level={level === null ? "" : level ? "1" : "0"}
                data-focus={focused ? "true" : undefined}
              >
                <Box as="td" py="7px" pr="14px">
                  <Text className="num" fontSize="20px">
                    {p.gpio}
                  </Text>
                </Box>
                <Box as="td" py="7px" pr="14px">
                  <Text fontSize="15px" fontWeight="600">
                    {p.net}
                  </Text>
                  <Text fontSize="13px" color="inkMuted">
                    {p.dir === "out" ? "output" : p.dir === "in" ? "input" : "in and out"}
                  </Text>
                </Box>
                <Box as="td" py="7px" pr="14px" fontSize="15px">
                  {GOES_TO[p.gpio]}
                </Box>
                <Box as="td" py="7px" pr="14px">
                  <Flex align="center" gap="7px" minW="86px">
                    {level !== null && (level ? <CircleDot size={20} aria-hidden fill="currentColor" fillOpacity={0.3} strokeWidth={2.5} /> : <Circle size={20} aria-hidden />)}
                    <Text fontSize="16px" fontWeight={level ? 650 : 400}>
                      {level === null ? "–" : level ? "High" : "Low"}
                    </Text>
                  </Flex>
                </Box>
                <Box as="td" py="7px" fontSize="14px" maxW="420px">
                  {p.pulse ? (
                    me ? (
                      <Flex direction="column" gap="4px" align="flex-start">
                        <Button size="sm" fontSize="14px" bg="ink" color="onInk" _hover={{ bg: "inkMuted" }} gap="6px" onClick={stopPulse} disabled={!open || busy} data-testid={`pulse-stop-${p.gpio}`}>
                          <Square size={14} aria-hidden /> Stop pulse
                        </Button>
                        <Text color="inkMuted">{PULSE_HINT[p.gpio]}</Text>
                      </Flex>
                    ) : (
                      <Button
                        size="sm"
                        fontSize="14px"
                        variant="outline"
                        borderColor="edge"
                        color="ink"
                        bg="surface"
                        gap="6px"
                        onClick={() => pulse(p)}
                        disabled={!open || busy || running !== null || pulsing !== null}
                        data-testid={`pulse-${p.gpio}`}
                      >
                        <Waves size={16} aria-hidden /> Pulse
                      </Button>
                    )
                  ) : (
                    <Text color="inkMuted">{NO_PULSE[p.gpio]}</Text>
                  )}
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>
      {!pins && open && (
        <Text fontSize="14px" color="inkMuted" mt="8px">
          Waiting for the first pin levels from the board…
        </Text>
      )}
    </Box>
  );
}
