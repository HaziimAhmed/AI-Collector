import type { ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

// A confirmation step before an action that changes the owner's store. Built on the
// Radix dialog the app already uses (focus is trapped, Escape and Cancel close it).
// Nothing happens until the owner presses the confirm button.
export function ConfirmDialog({ open, onOpenChange, title, body, confirmLabel, cancelLabel, onConfirm, pending = false, destructive = false, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  pending?: boolean;
  destructive?: boolean;
  children?: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => { if (!pending) onOpenChange(o); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          data-testid="confirm-dialog"
          className="fixed left-1/2 top-1/2 z-50 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-lg border bg-background p-5 shadow-xl"
        >
          <DialogPrimitive.Title className="text-base font-semibold">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description asChild><div className="space-y-2 text-sm text-muted-foreground">{body}</div></DialogPrimitive.Description>
          {children}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogPrimitive.Close asChild><Button variant="outline" disabled={pending} data-testid="confirm-cancel">{cancelLabel}</Button></DialogPrimitive.Close>
            <Button variant={destructive ? 'destructive' : 'default'} disabled={pending} onClick={onConfirm} data-testid="confirm-ok">
              {pending && <Loader2 className="animate-spin" />}{confirmLabel}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
