// Starting motion takes two clicks (app-feel rule 10): Start opens this summary; Stop never asks.
import { Button, CloseButton, Dialog, Flex, Portal, Text } from "@chakra-ui/react";
import { Play } from "lucide-react";
import { fmt } from "@pm/core";
import { DEFAULT_RING, estimatesFor, ringEstimate, ringLimits, useApp, useShallow } from "@pm/core/react";
import { Big, Label } from "./hud";

export function StartDialog({ open, onOpenChange, onStart }: { open: boolean; onOpenChange: (o: boolean) => void; onStart: () => void }) {
  const { setup, grid, limits, sourceKind } = useApp(useShallow((s) => ({ setup: s.setup, grid: s.settings.grid, limits: s.settings.limits, sourceKind: s.sourceKind })));
  const isRing = setup.preset === "ring";
  const ring = setup.ring ?? DEFAULT_RING;
  const est = isRing ? ringEstimate(ring) : estimatesFor(setup.region, grid, sourceKind, limits)[setup.mode];
  const where = setup.preset === "full" ? "the full tube" : isRing ? (ring.rings > 1 ? `around ${ring.rings} test rings` : "around one test ring") : "the demo sector";
  const lim = isRing ? ringLimits(ring) : limits;
  return (
    <Dialog.Root open={open} onOpenChange={(e) => onOpenChange(e.open)} placement="center" motionPreset="scale" role="alertdialog">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="16px" maxW="600px">
            <Dialog.Header>
              <Dialog.Title fontSize="26px">{isRing ? "Start the test ring?" : `Start the ${setup.mode} scan?`}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Text fontSize="19px" color="inkMuted" mb="16px">
                The probe will move and press {where}{sourceKind === "simulator" ? " (simulated)" : ""}.
              </Text>
              <Flex gap="36px" wrap="wrap">
                <div>
                  <Big size={56}>{fmt.int(est.presses)}</Big>
                  <Label size={18}>presses, about</Label>
                </div>
                <div>
                  <Big size={56}>{fmt.minutes(est.minutes)}</Big>
                  <Label size={18}>scan time, about</Label>
                </div>
              </Flex>
              <Text fontSize="19px" mt="18px">
                {isRing
                  ? `Each press tares first, stops ${lim.maxDepth} mm past contact or at ${ring.forceCounts.toLocaleString()} counts, then retracts.`
                  : `Each press stops at ${lim.maxDepth} mm or ${lim.maxForce} N, whichever comes first.`}{" "}
                Stop or Esc halts everything at once.
              </Text>
            </Dialog.Body>
            <Dialog.Footer gap="10px">
              <Dialog.ActionTrigger asChild>
                <Button variant="outline" size="lg" fontSize="19px">
                  Cancel
                </Button>
              </Dialog.ActionTrigger>
              <Button size="lg" fontSize="20px" variant="solid" onClick={() => (onOpenChange(false), onStart())} data-autofocus>
                <Play aria-hidden /> Start scan
              </Button>
            </Dialog.Footer>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="md" aria-label="Close" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
