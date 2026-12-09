// Flash firmware from the page (esp-web-tools). Uses the committed image in firmware/image, served at /firmware/
// by vite.config.ts, so no toolchain is needed on the day. The manifest names two parts that skip the NVS
// partition and sets new_install_prompt_erase, so esp-web-tools asks before erasing (box unticked by default)
// instead of wiping the whole chip; left unticked, the stored direction fixes and servo limits survive a reflash.
import { useEffect, useState, type DetailedHTMLProps, type HTMLAttributes } from "react";
import { Box, Button, CloseButton, Code, Dialog, Flex, Portal, Spinner, Text } from "@chakra-ui/react";
import { CircleCheck, HardDriveDownload, OctagonX, Unplug } from "lucide-react";
import { FW_VERSION } from "../board";
import { useSession } from "../state/session";
import { useUi } from "../state/ui";
import { STATUS } from "../theme";

declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "esp-web-install-button": DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { manifest?: string };
    }
  }
}

export const MANIFEST_URL = "/firmware/manifest.json";
const UPLOAD_CMD = 'PLATFORMIO_CORE_DIR="$PWD/firmware/.platformio" firmware/.venv/bin/pio run -d firmware -e esp32s3 -t upload';

interface Manifest {
  name: string;
  version: string;
  builds: { chipFamily: string; parts: { path: string; offset: number }[] }[];
}
type ImageState = { state: "loading" } | { state: "ready"; m: Manifest; sizes: number[] } | { state: "error"; msg: string };

/** Fetch the manifest and check that every part it names is there. */
async function checkImage(): Promise<ImageState> {
  try {
    const r = await fetch(MANIFEST_URL, { cache: "no-store" });
    if (!r.ok) return { state: "error", msg: `The manifest is missing (${r.status}). Build the firmware once (firmware/README.md).` };
    const m = (await r.json()) as Manifest;
    const parts = m.builds?.[0]?.parts ?? [];
    if (!parts.length) return { state: "error", msg: "The manifest names no image parts." };
    const sizes: number[] = [];
    for (const p of parts) {
      const b = await fetch(new URL(p.path, new URL(MANIFEST_URL, location.href)), { cache: "no-store" });
      if (!b.ok) return { state: "error", msg: `${p.path} is missing (${b.status}).` };
      sizes.push((await b.arrayBuffer()).byteLength);
    }
    return { state: "ready", m, sizes };
  } catch (e) {
    return { state: "error", msg: e instanceof Error ? e.message : String(e) };
  }
}

export function FlashButton() {
  const setOpen = useUi((s) => s.setFlashOpen);
  return (
    <Button size="sm" fontSize="14px" variant="outline" borderColor="edge" color="ink" bg="surface" gap="6px" flexShrink={0} onClick={() => setOpen(true)} title="Flash firmware" aria-label="Flash firmware" data-testid="flash-open">
      <HardDriveDownload size={17} aria-hidden /> Flash
    </Button>
  );
}

export function FlashDialog() {
  const open = useUi((s) => s.flashOpen);
  const setOpen = useUi((s) => s.setFlashOpen);
  const kind = useSession((s) => s.kind);
  const link = useSession((s) => s.link);
  const hello = useSession((s) => s.hello);
  const [image, setImage] = useState<ImageState>({ state: "loading" });
  const [loaded, setLoaded] = useState(() => !!customElements.get("esp-web-install-button"));
  const holdsPort = kind === "serial" && (link === "open" || link === "opening");

  useEffect(() => {
    if (!open) return;
    let live = true;
    setImage({ state: "loading" });
    void checkImage().then((s) => live && setImage(s));
    if (!customElements.get("esp-web-install-button"))
      import("esp-web-tools")
        .then(() => live && setLoaded(true))
        .catch((e) => live && setImage({ state: "error", msg: `The flasher did not load: ${String(e)}` }));
    return () => {
      live = false;
    };
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={(e) => setOpen(e.open)} placement="center" size="lg">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="14px" maxW="640px" data-testid="flash-dialog">
            <Dialog.Header display="flex" gap="10px" alignItems="center">
              <HardDriveDownload size={22} aria-hidden />
              <Dialog.Title fontSize="20px">Flash firmware</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body display="flex" flexDirection="column" gap="14px" fontSize="16px" lineHeight="1.5">
              <Text>
                Writes the Palpation Mapper firmware {image.state === "ready" ? image.m.version : FW_VERSION} to the ESP32-S3 over USB. Settings stored on the board
                (direction fixes, servo limits) are kept as long as “Erase device” stays unticked: the flash then skips the part of the memory that holds them.
              </Text>
              <Box as="ol" listStyleType="decimal" pl="24px" display="flex" flexDirection="column" gap="4px">
                <li>Plug the board into the Mac with a data cable, either USB-C socket.</li>
                <li>Press “Choose the port and flash”, then pick the board’s port (CP2102N, or “USB JTAG/serial debug unit”).</li>
                <li data-testid="flash-erase-note">
                  <Text as="span" fontWeight="600">Leave “Erase device” unticked</Text> and press Next. Ticking it wipes the stored direction fixes and servo limits.
                </li>
                <li>If it cannot connect: hold BOOT, tap RESET, let go of BOOT, and try again.</li>
                <li>When it says it is done, choose USB in the top bar and press Connect.</li>
              </Box>

              <ImageLine image={image} running={hello ? `${kind === "sim" ? "The simulated board" : "The connected board"} runs ${hello.fw}.` : null} />

              {holdsPort ? (
                <Flex direction="column" gap="8px" align="flex-start">
                  <Text fontWeight="600">The tester holds the board’s port. Let go of it first, then flash.</Text>
                  <Button bg="ink" color="onInk" _hover={{ bg: "inkMuted" }} gap="8px" onClick={() => void useSession.getState().disconnect()} data-testid="flash-disconnect">
                    <Unplug size={18} aria-hidden /> Disconnect from the board
                  </Button>
                </Flex>
              ) : !loaded ? (
                <Flex align="center" gap="8px" color="inkMuted">
                  <Spinner size="sm" /> Loading the flasher…
                </Flex>
              ) : image.state !== "ready" ? null : (
                <esp-web-install-button manifest={MANIFEST_URL} data-testid="flash-install">
                  <Button
                    slot="activate"
                    bg="ink"
                    color="onInk"
                    _hover={{ bg: "inkMuted" }}
                    gap="8px"
                    // esp-web-tools hears this click first (its listener sits on the slot) and opens Chrome's port
                    // chooser; then this dialog closes so the flasher's own dialog can take the keyboard.
                    onClick={() => setOpen(false)}
                    data-testid="flash-activate"
                  >
                    <HardDriveDownload size={18} aria-hidden /> Choose the port and flash
                  </Button>
                  <Text slot="unsupported" fontWeight="600">
                    Flashing needs Chrome or Edge on a desktop computer.
                  </Text>
                  <Text slot="not-allowed" fontWeight="600">
                    Flashing needs the page on localhost or HTTPS. Open it with npm run tester.
                  </Text>
                </esp-web-install-button>
              )}

              <Box fontSize="14px" color="inkMuted">
                <Text>Or from a terminal at the repository root (needs the PlatformIO toolchain in firmware/):</Text>
                <Code display="block" whiteSpace="pre-wrap" wordBreak="break-all" fontSize="13px" mt="4px" px="8px" py="6px" bg="raised" color="ink" data-testid="flash-fallback">
                  {UPLOAD_CMD}
                </Code>
                <Text mt="6px">Not yet tried on a real board: no board was on USB when this was built.</Text>
              </Box>
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.ActionTrigger asChild>
                <Button variant="outline" borderColor="edge" color="ink">
                  Close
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

function ImageLine({ image, running }: { image: ImageState; running: string | null }) {
  if (image.state === "loading")
    return (
      <Flex align="center" gap="8px" color="inkMuted" data-testid="flash-image" data-state="loading">
        <Spinner size="sm" /> Checking the firmware image…
      </Flex>
    );
  if (image.state === "error")
    return (
      <Flex gap="8px" align="flex-start" data-testid="flash-image" data-state="error">
        <OctagonX size={20} aria-hidden color={STATUS.fault} fill={STATUS.fault} stroke="#FFFFFF" style={{ flexShrink: 0, marginTop: 2 }} />
        <Text fontWeight="600">{image.msg}</Text>
      </Flex>
    );
  const parts = image.m.builds[0].parts;
  return (
    <Flex gap="8px" align="flex-start" data-testid="flash-image" data-state="ready" data-version={image.m.version}>
      <CircleCheck size={20} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
      <Box>
        <Text fontWeight="600">
          Image ready: {image.m.name} {image.m.version}, {image.m.builds[0].chipFamily}.
        </Text>
        <Text fontSize="14px" color="inkMuted">
          {parts.map((p, i) => `${p.path} (${Math.round(image.sizes[i] / 1024)} kB) at 0x${p.offset.toString(16).toUpperCase()}`).join("; ")}.
          {running ? ` ${running}` : ""}
        </Text>
      </Box>
    </Flex>
  );
}
