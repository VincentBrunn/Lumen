// The Diagnose panel: opens under a card when its verdict is "No response". Ordered likely causes (src/cards/
// diagnose.ts), re-ordered live by what the page sees and by what the person noticed, each with a check and,
// where the page can help, a button (debug mode on the right pin, an I²C scan, the flash dialog, another card).
import { useId, useState } from "react";
import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { Bug, CircleSlash, Eye, HardDriveDownload, ListChecks, Radar, RefreshCw, TriangleAlert } from "lucide-react";
import { DIAGNOSE, rankCauses, type DiagHelp, type RankedCause } from "../cards/diagnose";
import { cardDef, type CardId } from "../cards/defs";
import { useFindings } from "../state/findings";
import { runOnCard, useSession } from "../state/session";
import { useSimBench } from "../state/simBench";
import { goTo, useUi } from "../state/ui";

/** What the simulated bench felt on the last move, in the card's observation words. */
function useSimObservation(id: CardId): string | null {
  const feel = useSimBench((s) => s.lastFeel);
  const sim = useSimBench((s) => s.phys !== null);
  if (!sim) return null;
  if (id === "adv" || id === "rot") {
    const f = feel[id];
    return f === "buzzing" ? "buzz" : f === "free" ? "free" : f === "holding" ? "held" : null;
  }
  if (id === "servo") return feel.servo === "silent" ? "silent" : feel.servo === "stalled" ? "buzz" : null;
  return null;
}

export function DiagnosePanel({ id }: { id: CardId }) {
  const def = DIAGNOSE[id];
  const io = useSession((s) => s.io);
  const link = useSession((s) => s.link);
  const hello = useSession((s) => s.hello);
  const partCodes = useSession((s) => s.partCodes);
  const cards = useFindings((s) => s.cards);
  const meter = useFindings((s) => s.meter);
  const setReadings = useFindings((s) => s.setReadings);
  const saved = useFindings((s) => s.cards[id].readings.noticed);
  const simObs = useSimObservation(id);
  const [obs, setObs] = useState<string | null>(() => {
    const hit = def?.ask?.options.find((o) => o.label === saved);
    return hit ? hit.value : null;
  });
  const headId = useId();
  const askId = useId();
  if (!def) return null;

  const ranked = rankCauses(def, { link, hello, io, partCodes, cards, meter, obs });
  const live = ranked.filter((c) => !c.ruledOutText);
  const out = ranked.filter((c) => c.ruledOutText);
  const simWord = simObs ? def.ask?.options.find((o) => o.value === simObs)?.label : null;

  const choose = (v: string) => {
    const next = v === obs ? null : v;
    setObs(next);
    setReadings(id, { noticed: next ? def.ask!.options.find((o) => o.value === next)!.label : null });
  };

  return (
    <Box
      as="section"
      aria-labelledby={headId}
      mt="18px"
      borderTopWidth="1px"
      borderColor="line"
      pt="16px"
      data-testid={`diagnose-${id}`}
      data-top={live[0]?.id ?? ""}
      data-order={live.map((c) => c.id).join(",")}
      data-ruled-out={out.map((c) => c.id).join(",")}
    >
      <Flex align="center" gap="10px" wrap="wrap">
        <Flex as="span" align="center" justify="center" w="30px" h="30px" borderRadius="full" bg="fault" color="white" flexShrink={0}>
          <ListChecks size={18} aria-hidden />
        </Flex>
        <Text as="h3" id={headId} fontSize="19px" fontWeight="650" color="strong">
          Diagnose: why {cardDef(id).title.toLowerCase()} might not respond
        </Text>
      </Flex>
      <Text fontSize="15px" color="inkMuted" mt="4px" maxW="80ch">
        Most likely first. The order follows what the page reads from the board{def.ask ? " and what you noticed" : ""}. Work down the list; note what you find.
      </Text>

      {def.note && (
        <Flex gap="8px" align="flex-start" mt="10px" fontSize="15px" lineHeight="1.45" maxW="90ch" data-testid={`diagnose-note-${id}`}>
          <TriangleAlert size={18} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
          <Text>{def.note}</Text>
        </Flex>
      )}

      {def.ask && (
        <Box mt="12px">
          <Text id={askId} fontSize="15px" fontWeight="600">
            {def.ask.question}
          </Text>
          <Flex role="radiogroup" aria-labelledby={askId} gap="8px" wrap="wrap" mt="6px">
            {def.ask.options.map((o) => {
              const on = obs === o.value;
              return (
                <Button
                  key={o.value}
                  role="radio"
                  aria-checked={on}
                  size="sm"
                  fontSize="15px"
                  variant="outline"
                  bg={on ? "ink" : "surface"}
                  color={on ? "onInk" : "ink"}
                  borderColor={on ? "ink" : "edge"}
                  _hover={on ? {} : { bg: "raised" }}
                  onClick={() => choose(o.value)}
                  data-testid={`diag-obs-${id}-${o.value}`}
                >
                  {o.label}
                </Button>
              );
            })}
          </Flex>
          {simWord && (
            <Text fontSize="14px" color="inkMuted" mt="6px" data-testid={`diag-sim-${id}`}>
              Simulated bench, last try: “{simWord}”.
            </Text>
          )}
        </Box>
      )}

      <Box as="ol" listStyleType="none" m="0" p="0" mt="14px" display="flex" flexDirection="column" gap="10px">
        {live.map((c, i) => (
          <CauseItem key={c.id} id={id} n={i + 1} c={c} />
        ))}
      </Box>

      {out.length > 0 && (
        <Box mt="14px" data-testid={`diagnose-out-${id}`}>
          <Text fontSize="14px" color="inkMuted" fontWeight="600">
            Ruled out by what the page reads
          </Text>
          <Box as="ul" listStyleType="none" m="0" p="0" mt="4px">
            {out.map((c) => (
              <Flex as="li" key={c.id} gap="8px" align="flex-start" fontSize="14px" color="inkMuted" py="2px" data-cause={c.id}>
                <CircleSlash size={16} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
                <Text>
                  <Text as="span" fontWeight="600">
                    {c.title}.
                  </Text>{" "}
                  {c.ruledOutText}
                </Text>
              </Flex>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
}

function CauseItem({ id, n, c }: { id: CardId; n: number; c: RankedCause }) {
  const first = n === 1;
  return (
    <Box as="li" bg={first ? "raised" : "transparent"} borderRadius="10px" borderWidth="1px" borderColor={first ? "edge" : "line"} px="14px" py="10px" data-cause={c.id}>
      <Flex gap="12px" align="flex-start">
        <Text as="span" className="wide" fontSize="18px" fontWeight="650" color={first ? "strong" : "inkMuted"} minW="18px" lineHeight="1.3" aria-hidden>
          {n}
        </Text>
        <Box flex="1" minW={0}>
          <Flex gap="12px" align="flex-start" justify="space-between" wrap="wrap">
            <Text fontSize="17px" fontWeight="650" color="strong" lineHeight="1.3">
              <Text as="span" srOnly>
                {n}.{" "}
              </Text>
              {c.title}
            </Text>
            {c.help && <HelpButton id={id} help={c.help} />}
          </Flex>
          {(c.seenText || c.fits) && (
            <Flex gap="6px" align="flex-start" mt="4px" fontSize="15px" fontWeight="600" data-testid={`seen-${id}-${c.id}`}>
              <Eye size={17} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
              <Text>{[c.seenText, c.fits ? "Fits what you noticed." : null].filter(Boolean).join(" ")}</Text>
            </Flex>
          )}
          <Text fontSize="15px" lineHeight="1.45" mt="4px" maxW="88ch">
            <Text as="span" color="inkMuted">
              Why:{" "}
            </Text>
            {c.why}
          </Text>
          <Text fontSize="15px" lineHeight="1.45" mt="2px" maxW="88ch">
            <Text as="span" color="inkMuted">
              Check:{" "}
            </Text>
            {c.check}
          </Text>
        </Box>
      </Flex>
    </Box>
  );
}

function HelpButton({ id, help }: { id: CardId; help: DiagHelp }) {
  const open = useSession((s) => s.link === "open");
  const running = useSession((s) => s.running);
  const kind = useSession((s) => s.kind);
  const common = { size: "sm" as const, fontSize: "14px", variant: "outline" as const, borderColor: "edge", color: "ink", bg: "surface", gap: "6px", flexShrink: 0, _hover: { bg: "raisedHi" } };
  switch (help.kind) {
    case "debug":
      return (
        <Button
          {...common}
          disabled={!open}
          onClick={async () => {
            useUi.getState().setPinFocus(help.gpio);
            if (!useSession.getState().debug) await useSession.getState().setDebug(true);
            goTo("debug-panel");
          }}
          data-testid={`diag-help-${id}`}
        >
          <Bug size={16} aria-hidden /> {help.label ?? `GPIO${help.gpio} in debug mode`}
        </Button>
      );
    case "i2c":
      return (
        <Button
          {...common}
          disabled={!open || running !== null}
          onClick={() =>
            void runOnCard(
              id,
              "Scanning the I²C bus…",
              (b) => b.action("bench.i2c.scan", {}, { timeoutMs: 6000 }),
              (r) => {
                const found = Array.isArray(r.end.found) ? (r.end.found as number[]) : [];
                if (r.end.bus === "stuck") return "I²C scan: the bus is stuck (SDA or SCL held low).";
                if (found.includes(0x36)) return "I²C scan found the AS5600 at 0x36.";
                return found.length ? `I²C scan found ${found.map((a) => `0x${a.toString(16).toUpperCase()}`).join(", ")}, but nothing at 0x36.` : "I²C scan found nothing on the bus.";
              },
            )
          }
          data-testid={`diag-help-${id}`}
        >
          <Radar size={16} aria-hidden /> Run the I²C scan
        </Button>
      );
    case "flash":
      return (
        <Button {...common} onClick={() => useUi.getState().setFlashOpen(true)} data-testid={`diag-help-${id}`}>
          <HardDriveDownload size={16} aria-hidden /> Flash firmware
        </Button>
      );
    case "reconnect":
      return (
        <Button {...common} disabled={open} onClick={() => void useSession.getState().connect(kind)} data-testid={`diag-help-${id}`}>
          <RefreshCw size={16} aria-hidden /> Connect
        </Button>
      );
    case "card":
      return (
        <Button {...common} onClick={() => goTo(`card-${help.id}`)} data-testid={`diag-help-${id}`}>
          {help.label}
        </Button>
      );
  }
}
