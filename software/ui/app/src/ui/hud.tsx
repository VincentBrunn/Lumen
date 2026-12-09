// Shared UI primitives on Chakra: cards, status chips (IEC colour + shape + word), Stop, numbers, empty states.
import type { ReactNode } from "react";
import { Box, Button, Flex, Text, type BoxProps } from "@chakra-ui/react";
import NumberFlow from "@number-flow/react";
import { Diamond, Info, OctagonX, type LucideIcon } from "lucide-react";
import { SIM_BADGE, arcMm, fmt } from "@pm/core";
import { useApp } from "@pm/core/react";
import { STATUS } from "../theme";

/** A rail or content card. Light: white with a soft shadow. Dark: lighter surface with a hairline border. */
export function Card({ children, title, aside, ...rest }: Omit<BoxProps, "title"> & { title?: ReactNode; aside?: ReactNode }) {
  return (
    <Box bg="surface" borderWidth="1px" borderColor="line" borderRadius="card" boxShadow="card" p="20px" color="ink" minW={0} pointerEvents="auto" {...rest}>
      {(title || aside) && (
        <Flex align="center" justify="space-between" gap="12px" mb="12px">
          {title && (
            <Text as="h2" fontSize="22px" fontWeight="600" lineHeight="1.2">
              {title}
            </Text>
          )}
          {aside}
        </Flex>
      )}
      {children}
    </Box>
  );
}
/** Kept for screens not yet moved to the rail. */
export const Hud = Card;

type Kind = "fault" | "caution" | "notice";
const CHIP: Record<Kind, { bg: string; fg: string; Icon: typeof Info }> = {
  fault: { bg: STATUS.fault, fg: "#FFFFFF", Icon: OctagonX },
  caution: { bg: STATUS.caution, fg: "#000000", Icon: Diamond },
  notice: { bg: STATUS.notice, fg: "#000000", Icon: Info },
};

export function StatusChip({ kind, children, size = 20 }: { kind: Kind; children: ReactNode; size?: number }) {
  const { bg, fg, Icon } = CHIP[kind];
  return (
    <Flex
      as="span"
      display="inline-flex"
      align="center"
      gap="8px"
      bg={bg}
      color={fg}
      borderRadius="full"
      px={`${Math.round(size * 0.6)}px`}
      py={`${Math.round(size * 0.22)}px`}
      fontSize={`${size}px`}
      fontWeight="650"
      lineHeight="1.2"
      whiteSpace="nowrap"
      role="status"
    >
      <Icon size={size * 1.05} strokeWidth={2.4} aria-hidden />
      {children}
    </Flex>
  );
}

export function SimBadge() {
  const sim = useApp((s) => s.sourceKind === "simulator");
  if (!sim) return null;
  return <StatusChip kind="notice">{SIM_BADGE}</StatusChip>;
}

export function StopButton({ size = "lg", label = "Stop" }: { size?: "md" | "lg" | "xl"; label?: string }) {
  return (
    <Button colorPalette="red" variant="solid" size={size} onClick={() => void useApp.getState().stopAll()} fontWeight="700" px="20px" fontSize="19px" title="Stop everything now (Esc)">
      <OctagonX strokeWidth={2.6} aria-hidden />
      {label}
    </Button>
  );
}

export function Big({ children, size = 56, color }: { children: ReactNode; size?: number | string; color?: string }) {
  return (
    <Text as="span" className="disp" fontSize={typeof size === "number" ? `${size}px` : size} color={color ?? "strong"} display="block">
      {children}
    </Text>
  );
}

/** A number that counts to its new value (NumberFlow); a cut when reduce motion is on. */
export function Count({ value, decimals = 0, suffix }: { value: number; decimals?: number; suffix?: string }) {
  const reduce = useApp((s) => s.settings.reduceMotion);
  if (!Number.isFinite(value)) return <>–</>;
  return (
    <NumberFlow
      value={value}
      suffix={suffix}
      animated={!reduce}
      format={{ maximumFractionDigits: decimals, minimumFractionDigits: decimals, useGrouping: true }}
      transformTiming={{ duration: 240, easing: "cubic-bezier(0.2, 0, 0, 1)" }}
      spinTiming={{ duration: 240, easing: "cubic-bezier(0.2, 0, 0, 1)" }}
      opacityTiming={{ duration: 120, easing: "ease-out" }}
    />
  );
}

export function Label({ children, size = 20, color = "inkMuted" }: { children: ReactNode; size?: number | string; color?: string }) {
  return (
    <Text as="span" fontSize={typeof size === "number" ? `${size}px` : size} color={color} fontWeight="500" display="block" lineHeight="1.25">
      {children}
    </Text>
  );
}

/** Empty state: an icon, one sentence, and the next action. */
export function Empty({ icon: Icon, text, children }: { icon: LucideIcon; text: ReactNode; children?: ReactNode }) {
  return (
    <Flex direction="column" align="flex-start" gap="14px" py="8px">
      <Flex w="52px" h="52px" borderRadius="full" bg="raised" align="center" justify="center" color="inkMuted">
        <Icon size={26} aria-hidden />
      </Flex>
      <Text fontSize="20px" lineHeight="1.4" maxW="40ch">
        {text}
      </Text>
      {children && (
        <Flex gap="10px" wrap="wrap">
          {children}
        </Flex>
      )}
    </Flex>
  );
}

/** Angle in the unit the operator picked (degrees or arc length on the wall). */
export function useThetaFmt() {
  const unit = useApp((s) => s.settings.thetaUnits);
  return (deg: number, d = 0) => (unit === "mm" ? `${arcMm(deg).toFixed(d)} mm arc` : fmt.deg(deg, d));
}

export function Brackets(props: BoxProps) {
  return <Box className="brackets" aria-hidden {...props} />;
}
