// The bench tester page: top bar, the bring-up ladder on the left, the 11 cards in bring-up order, footer.
import { useEffect } from "react";
import { Box, Flex, Grid, Text } from "@chakra-ui/react";
import { CARDS } from "./cards/defs";
import { AdvanceCard, BoardCard, EnableCard, RotationCard, ServoCard } from "./cards/MotionCards";
import { AdvHomeCard, DepthCard, ForceCard, RotHomeCard } from "./cards/SensorCards";
import { AllTogetherCard, MeterCard } from "./cards/OtherCards";
import { statusOf, useFindings } from "./state/findings";
import { useSession } from "./state/session";
import { PageToaster, useStopKey } from "./ui/chrome";
import { STATUS_LOOK } from "./ui/kit";
import { TopBar } from "./ui/TopBar";
import { DebugPanel } from "./ui/DebugPanel";
import { FlashDialog } from "./ui/FlashDialog";
import { SimBench } from "./ui/SimBench";
import { useSimBenchFeed } from "./state/simBench";

function Ladder() {
  const cards = useFindings((s) => s.cards);
  const meter = useFindings((s) => s.meter);
  return (
    <Box as="nav" aria-label="Bring-up order" position="sticky" top="84px" alignSelf="start" data-testid="ladder">
      <Text fontSize="14px" color="inkMuted" fontWeight="500" mb="8px" px="10px">
        Bring-up order
      </Text>
      <Box as="ol" className="ladder" listStyleType="none" m="0" p="0" display="flex" flexDirection="column" gap="4px">
        {CARDS.map((d) => {
          const st = statusOf(d.id, cards[d.id], meter);
          const l = STATUS_LOOK[st.kind];
          return (
            <li key={d.id}>
              <Flex
                asChild
                align="center"
                gap="10px"
                px="10px"
                py="6px"
                borderRadius="10px"
                color="ink"
                textDecoration="none"
                _hover={{ bg: "raised" }}
                data-testid={`ladder-${d.id}`}
                data-status={st.kind}
              >
                <a href={`#card-${d.id}`}>
                  <Flex
                    as="span"
                    w="36px"
                    h="36px"
                    flexShrink={0}
                    borderRadius="full"
                    align="center"
                    justify="center"
                    borderWidth="1.5px"
                    borderStyle={st.kind === "unchecked" ? "dashed" : "solid"}
                    style={{ borderColor: l.border, background: st.kind === "unchecked" ? "var(--chakra-colors-surface)" : l.bg, color: l.fg }}
                  >
                    {st.kind === "unchecked" ? (
                      <Text as="span" className="wide" fontSize="14px" fontWeight="600">
                        {d.n}
                      </Text>
                    ) : (
                      <l.Icon size={18} aria-hidden strokeWidth={2.4} />
                    )}
                  </Flex>
                  <Box minW={0} lineHeight="1.25">
                    <Text fontSize="15px" fontWeight="550" truncate>
                      {st.kind !== "unchecked" && (
                        <Text as="span" color="inkMuted" fontWeight="400">
                          {d.n}{" "}
                        </Text>
                      )}
                      {d.title}
                    </Text>
                    <Text fontSize="13px" color="inkMuted" truncate>
                      {st.word}
                    </Text>
                  </Box>
                </a>
              </Flex>
            </li>
          );
        })}
      </Box>
    </Box>
  );
}

function SimNotice() {
  const kind = useSession((s) => s.kind);
  return (
    <Text fontSize="15px" color="inkMuted" lineHeight="1.45" data-testid="board-notice">
      {kind === "sim"
        ? "Simulated board: the firmware runs in this page on a pretend bench. Nothing here touches hardware. Switch to USB in the top bar to test the real board."
        : "Real board over USB. Not yet proven on hardware: the firmware and this link were tested only against the simulator. Keep a hand near the 12 V switch."}
    </Text>
  );
}

let started = false;

export default function App() {
  useStopKey();
  useSimBenchFeed();
  useEffect(() => {
    if (started) return;
    started = true;
    void useSession.getState().connect("sim");
  }, []);
  return (
    <Flex direction="column" minH="100vh">
      <TopBar />
      <Grid as="main" flex="1" templateColumns={{ base: "1fr", lg: "250px minmax(0, 1fr)" }} gap="24px" px="20px" py="20px" maxW="1680px" w="100%" mx="auto">
        <Box display={{ base: "none", lg: "block" }}>
          <Ladder />
        </Box>
        <Flex direction="column" gap="14px" minW={0}>
          <SimNotice />
          <SimBench />
          <DebugPanel />
          <BoardCard />
          <MeterCard />
          <EnableCard />
          <AdvanceCard />
          <RotationCard />
          <ServoCard />
          <AdvHomeCard />
          <RotHomeCard />
          <ForceCard />
          <DepthCard />
          <AllTogetherCard />
        </Flex>
      </Grid>
      <Flex as="footer" px="20px" py="14px" borderTopWidth="1px" borderColor="line" bg="rail" justify="space-between" gap="16px" wrap="wrap" fontSize="14px">
        <Text fontWeight="600">Student prototype, not a medical device.</Text>
        <Text color="inkMuted">ME 571 Palpation Mapper, bench tester. Verdicts and notes stay in this browser; settings live on the board.</Text>
      </Flex>
      <FlashDialog />
      <PageToaster />
    </Flex>
  );
}
