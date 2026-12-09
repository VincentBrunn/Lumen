// Top bar: which board, link state and firmware, the summary chip, findings (export / import / clear),
// settings, theme, and Stop all (always visible; Esc does the same).
import { Fragment, useEffect, useRef, useState } from "react";
import { Box, Button, CloseButton, Dialog, Field, Flex, Input, Menu, Portal, SegmentGroup, Spinner, Switch, Text } from "@chakra-ui/react";
import { ChevronDown, CircleCheck, CircleDashed, FileDown, FileUp, OctagonX, Settings, Trash2, Unplug } from "lucide-react";
import { webSerialSupported, type BoardKind } from "../board";
import { DEFAULT_LANDMARKS, summarize, useFindings } from "../state/findings";
import { applyImport, downloadExport, exportFileName } from "../state/exportFile";
import { useSession } from "../state/session";
import { STATUS } from "../theme";
import { useUi, goTo } from "../state/ui";
import { ThemeMenu, notify } from "./chrome";
import { FlashButton } from "./FlashDialog";
import { STATUS_LOOK } from "./kit";

function BoardPicker() {
  const kind = useSession((s) => s.kind);
  const connect = useSession((s) => s.connect);
  const usb = webSerialSupported();
  return (
    <SegmentGroup.Root size="sm" value={kind} onValueChange={(e) => e.value && e.value !== kind && void connect(e.value as BoardKind)} aria-label="Board">
      <SegmentGroup.Indicator />
      <SegmentGroup.Items
        items={[
          { value: "sim", label: "Simulated board" },
          { value: "serial", label: "USB", disabled: !usb },
        ]}
        fontSize="14px"
        px="12px"
      />
    </SegmentGroup.Root>
  );
}

function LinkState() {
  const link = useSession((s) => s.link);
  const hello = useSession((s) => s.hello);
  const kind = useSession((s) => s.kind);
  const error = useSession((s) => s.error);
  const connect = useSession((s) => s.connect);
  // The "Not connected" toast is raised from a store subscription, not from an effect that reacts to `error`:
  // Chakra's toaster.create calls flushSync, which React refuses (and logs) while it is committing effects. The
  // subscription fires from session.connect's own code path (after an await), outside any React render or commit.
  useEffect(
    () =>
      useSession.subscribe((s, prev) => {
        const key = (e: typeof s.error) => (e ? `${e.code}:${e.msg}` : null);
        const k = key(s.error);
        if (k && k !== key(prev.error)) notify("Not connected", { tone: "error", description: s.error!.msg });
      }),
    [],
  );

  let icon = <CircleDashed size={16} aria-hidden />;
  let word = "Not connected";
  if (link === "open") {
    icon = <CircleCheck size={16} aria-hidden />;
    word = "Connected";
  } else if (link === "opening") {
    icon = <Spinner size="xs" />;
    word = "Connecting…";
  } else if (link === "lost") {
    icon = <OctagonX size={16} aria-hidden color={STATUS.fault} fill={STATUS.fault} stroke="#FFFFFF" />;
    word = "Connection lost";
  }
  // One line under the board picker, at its natural width: the firmware version is never cut. The firmware part is
  // shown only while the link is open (it is what the board said on this link).
  return (
    <Flex align="center" gap="6px" whiteSpace="nowrap" lineHeight="1.2" minH="24px" data-testid="link-state" data-link={link}>
      {icon}
      <Text as="span" fontSize="14px" fontWeight="600">
        {word}
      </Text>
      {link === "open" && hello && (
        <Text as="span" fontSize="13px" color="inkMuted" data-testid="fw-version">
          · firmware {hello.fw}, reset: {hello.reset}
        </Text>
      )}
      {(link === "closed" || link === "lost") && (
        <Button
          size="xs"
          h="24px"
          fontSize="13px"
          variant="outline"
          borderColor="edge"
          color="ink"
          onClick={() => void connect(kind)}
          title={kind === "serial" ? "Chrome asks which port" : undefined}
          data-testid="connect"
        >
          {link === "lost" ? "Reconnect" : "Connect"}
          {kind === "serial" ? "…" : ""}
        </Button>
      )}
    </Flex>
  );
}

/** Which board and the state of the link to it, stacked so the top bar keeps its width for the summary. */
function Connection() {
  return (
    <Flex direction="column" align="flex-start" gap="4px" flexShrink={0}>
      <BoardPicker />
      <LinkState />
    </Flex>
  );
}

export function SummaryChip() {
  const cards = useFindings((s) => s.cards);
  const meter = useFindings((s) => s.meter);
  const s = summarize(cards, meter);
  const kind = s.dead ? "dead" : s.reversed || s.attention ? "reversed" : s.retest ? "retest" : s.checked === s.total && s.ok === s.total ? "ok" : "unchecked";
  const l = STATUS_LOOK[kind];
  const parts = s.text.split(" · ");
  return (
    <Flex
      align="center"
      gap="7px"
      px="12px"
      py="3px"
      minH="34px"
      borderRadius="17px"
      borderWidth="1.5px"
      borderStyle={kind === "unchecked" ? "dashed" : "solid"}
      style={{ borderColor: l.border, background: l.bg, color: l.fg }}
      fontSize="14px"
      fontWeight="600"
      lineHeight="1.25"
      flexShrink={1}
      minW="0"
      ml="auto"
      title={s.text}
      data-testid="summary"
      role="status"
      aria-live="polite"
    >
      <l.Icon size={17} aria-hidden strokeWidth={2.25} style={{ flexShrink: 0 }} />
      {/* A long summary wraps onto a second line between its parts ("1 no response" never splits), so nothing is
          cut at 1440 px. Only on a bar narrower than the page is built for would a third line be clipped. */}
      <Text as="span" lineClamp={2} minW="0">
        {parts.map((p, i) => (
          <Fragment key={i}>
            {i > 0 && " "}
            <Text as="span" whiteSpace="nowrap">
              {p}
              {i < parts.length - 1 && " ·"}
            </Text>
          </Fragment>
        ))}
      </Text>
    </Flex>
  );
}

function FindingsMenu() {
  const file = useRef<HTMLInputElement>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const clearAll = useFindings((s) => s.clearAll);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = applyImport(await f.text());
      notify("Findings imported", {
        description: `${r.count} card${r.count === 1 ? "" : "s"} restored from ${f.name}. Device settings were not changed; they live on the board.`,
      });
    } catch (e) {
      notify("Import failed", { tone: "error", description: e instanceof Error ? e.message : String(e) });
    }
    if (file.current) file.current.value = "";
  };
  return (
    <>
      <Menu.Root positioning={{ placement: "bottom-end" }}>
        <Menu.Trigger asChild>
          <Button size="sm" fontSize="14px" variant="outline" borderColor="edge" color="ink" bg="surface" gap="6px" data-testid="findings-menu">
            Findings <ChevronDown size={16} aria-hidden />
          </Button>
        </Menu.Trigger>
        {/* Not portalled: the menu stays inside the top bar's banner landmark (axe region rule). */}
        <Menu.Positioner>
          <Menu.Content minW="240px" bg="surface" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="12px" p="6px">
            <Menu.Item
              value="export"
              fontSize="15px"
              py="8px"
              gap="10px"
              color="ink"
              onSelect={() => {
                downloadExport();
                notify("Findings exported", { description: exportFileName() });
              }}
              data-testid="export"
            >
              <FileDown size={18} aria-hidden /> Export findings (JSON)
            </Menu.Item>
            <Menu.Item value="import" fontSize="15px" py="8px" gap="10px" color="ink" onSelect={() => file.current?.click()} data-testid="import">
              <FileUp size={18} aria-hidden /> Import findings…
            </Menu.Item>
            <Menu.Separator borderColor="line" />
            <Menu.Item value="clear" fontSize="15px" py="8px" gap="10px" color="ink" onSelect={() => setClearOpen(true)} data-testid="clear">
              <Trash2 size={18} aria-hidden /> Clear all verdicts and notes…
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Menu.Root>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void onFile(e.target.files?.[0])} data-testid="import-file" aria-label="Findings file to import" />
      <Dialog.Root open={clearOpen} onOpenChange={(e) => setClearOpen(e.open)} placement="center" role="alertdialog">
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="14px" maxW="480px">
              <Dialog.Header>
                <Dialog.Title fontSize="20px">Clear all verdicts and notes?</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body fontSize="16px" lineHeight="1.5">
                Every card goes back to Not checked and the meter readings are emptied. Export first if you want to keep them. Settings on the board are not
                touched.
              </Dialog.Body>
              <Dialog.Footer>
                <Dialog.ActionTrigger asChild>
                  <Button variant="outline" borderColor="edge" color="ink">
                    Cancel
                  </Button>
                </Dialog.ActionTrigger>
                <Button
                  bg="fault"
                  color="white"
                  _hover={{ bg: "#8E1D17" }}
                  onClick={() => {
                    clearAll();
                    setClearOpen(false);
                    notify("Cleared", { tone: "info", description: "All cards are Not checked again." });
                  }}
                  data-testid="clear-confirm"
                >
                  Clear all
                </Button>
              </Dialog.Footer>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" aria-label="Close" />
              </Dialog.CloseTrigger>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </>
  );
}

function SettingsDialog() {
  const open = useUi((s) => s.settingsOpen);
  const setOpen = useUi((s) => s.setSettingsOpen);
  const lm = useFindings((s) => s.landmarks);
  const setLandmarks = useFindings((s) => s.setLandmarks);
  return (
    <Dialog.Root open={open} onOpenChange={(e) => setOpen(e.open)} placement="center">
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="sm" color="ink" aria-label="Settings" title="Settings" data-testid="settings" px="8px">
          <Settings size={20} aria-hidden />
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="14px" maxW="560px">
            <Dialog.Header>
              <Dialog.Title fontSize="20px">Rotation words</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body display="flex" flexDirection="column" gap="16px">
              <Text fontSize="15px" lineHeight="1.5" color="inkMuted">
                Rotation has no landmark-free name, so the θ buttons carry a phrase. Rename it to a part of the machine if that is clearer, for example “toward the
                motor bracket”. The viewpoint stays fixed: standing at the drive end, looking toward the phantom.
              </Text>
              <Field.Root>
                <Field.Label fontSize="14px" color="inkMuted">
                  θ+ phrase
                </Field.Label>
                <Input value={lm.plus} onChange={(e) => setLandmarks({ plus: e.target.value })} borderColor="edge" fontSize="15px" data-testid="landmark-plus" />
              </Field.Root>
              <Field.Root>
                <Field.Label fontSize="14px" color="inkMuted">
                  θ− phrase
                </Field.Label>
                <Input value={lm.minus} onChange={(e) => setLandmarks({ minus: e.target.value })} borderColor="edge" fontSize="15px" data-testid="landmark-minus" />
              </Field.Root>
            </Dialog.Body>
            <Dialog.Footer>
              <Button variant="ghost" color="ink" onClick={() => setLandmarks(DEFAULT_LANDMARKS)}>
                Back to the defaults
              </Button>
              <Dialog.ActionTrigger asChild>
                <Button bg="ink" color="onInk" _hover={{ bg: "inkMuted" }}>
                  Done
                </Button>
              </Dialog.ActionTrigger>
            </Dialog.Footer>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="sm" aria-label="Close" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}

/** Debug mode: off by default. Turning it on shows the raw pin panel above the cards. */
function DebugToggle() {
  const debug = useSession((s) => s.debug);
  const open = useSession((s) => s.link === "open");
  return (
    <Switch.Root
      size="md"
      checked={debug}
      disabled={!open && !debug}
      onCheckedChange={async (e) => {
        const err = await useSession.getState().setDebug(e.checked);
        if (err) notify(e.checked ? "Debug mode did not start" : "Debug mode did not stop", { tone: "error", description: err });
        else if (e.checked) goTo("debug-panel");
        else useUi.getState().setPinFocus(null);
      }}
      data-testid="debug-toggle"
      gap="8px"
      flexShrink={0}
    >
      <Switch.HiddenInput />
      <Switch.Control bg={debug ? "ink" : "raisedHi"} borderWidth="1px" borderColor="edge">
        <Switch.Thumb bg={debug ? "onInk" : "ink"} />
      </Switch.Control>
      <Switch.Label fontSize="14px" fontWeight="600" color="ink">
        Debug
      </Switch.Label>
    </Switch.Root>
  );
}

export function StopAll() {
  const stopAll = useSession((s) => s.stopAll);
  return (
    <Button
      size="md"
      bg="fault"
      color="white"
      fontSize="15px"
      fontWeight="650"
      gap="8px"
      _hover={{ bg: "#8E1D17" }}
      onClick={() => void stopAll()}
      aria-keyshortcuts="Escape"
      data-testid="stop-all"
      px="16px"
      flexShrink={0}
    >
      <OctagonX size={20} aria-hidden /> Stop all
      <Text as="span" fontSize="12px" fontWeight="600" borderWidth="1px" borderColor="whiteAlpha.700" borderRadius="4px" px="5px" py="0">
        Esc
      </Text>
    </Button>
  );
}

export function TopBar() {
  return (
    <Flex
      as="header"
      position="sticky"
      top="0"
      zIndex="sticky"
      h="68px"
      px="20px"
      gap="12px"
      align="center"
      bg="rail"
      borderBottomWidth="1px"
      borderColor="line"
    >
      <Flex align="center" gap="10px" flexShrink={0}>
        <Unplug size={22} aria-hidden />
        <Box lineHeight="1.15">
          <Text as="h1" fontSize="18px" fontWeight="700" className="wide" color="strong">
            Bench tester
          </Text>
          <Text fontSize="12px" color="inkMuted">
            Palpation Mapper
          </Text>
        </Box>
      </Flex>
      <Connection />
      <SummaryChip />
      <DebugToggle />
      <FlashButton />
      <FindingsMenu />
      <Flex gap="2px">
        <SettingsDialog />
        <ThemeMenu />
      </Flex>
      <StopAll />
    </Flex>
  );
}
