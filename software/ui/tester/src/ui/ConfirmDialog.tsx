// A small confirm dialog for commands that make something jump (attaching the servo).
import type { ReactNode } from "react";
import { Button, CloseButton, Dialog, Portal, Text } from "@chakra-ui/react";
import { TriangleAlert } from "lucide-react";

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirm,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  children: ReactNode;
  confirm: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(e) => onOpenChange(e.open)} placement="center" role="alertdialog">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="surface" color="ink" borderWidth="1px" borderColor="line" boxShadow="float" borderRadius="14px" maxW="520px">
            <Dialog.Header display="flex" gap="10px" alignItems="center">
              <TriangleAlert size={22} aria-hidden />
              <Dialog.Title fontSize="20px">{title}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Text fontSize="16px" lineHeight="1.5">
                {children}
              </Text>
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.ActionTrigger asChild>
                <Button variant="outline" borderColor="edge" color="ink" fontSize="15px">
                  Cancel
                </Button>
              </Dialog.ActionTrigger>
              <Button
                bg="ink"
                color="onInk"
                fontSize="15px"
                _hover={{ bg: "inkMuted" }}
                onClick={() => {
                  onOpenChange(false);
                  onConfirm();
                }}
                data-testid="confirm-dialog-ok"
              >
                {confirm}
              </Button>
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
