// Small labelled Chakra field wrappers used by Setup and Settings.
import { Field, NumberInput, Switch, Text } from "@chakra-ui/react";

export function NumField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  w = "150px",
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  w?: string;
}) {
  return (
    <Field.Root w="auto">
      <Field.Label fontSize="18px" color="inkMuted" fontWeight="500">
        {label}
        {unit ? ` (${unit})` : ""}
      </Field.Label>
      <NumberInput.Root
        size="lg"
        w={w}
        value={String(value)}
        min={min}
        max={max}
        step={step}
        onValueChange={(e) => Number.isFinite(e.valueAsNumber) && onChange(e.valueAsNumber)}
      >
        <NumberInput.Control>
          <NumberInput.IncrementTrigger aria-label={`Increase ${label}`} />
          <NumberInput.DecrementTrigger aria-label={`Decrease ${label}`} />
        </NumberInput.Control>
        <NumberInput.Input fontSize="20px" />
      </NumberInput.Root>
    </Field.Root>
  );
}

export function SwitchField({ label, checked, onChange, help }: { label: string; checked: boolean; onChange: (v: boolean) => void; help?: string }) {
  return (
    <Switch.Root size="lg" checked={checked} onCheckedChange={(e) => onChange(e.checked)} alignItems="flex-start" gap="12px">
      <Switch.HiddenInput />
      <Switch.Control mt="2px" />
      <Switch.Label fontSize="19px" fontWeight="500" color="ink" lineHeight="1.3">
        {label}
        {help && (
          <Text as="span" display="block" color="inkMuted" fontSize="18px" fontWeight="400">
            {help}
          </Text>
        )}
      </Switch.Label>
    </Switch.Root>
  );
}
