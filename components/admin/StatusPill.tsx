// Order statuses, worded for the people doing the work rather than for the
// database. One place, so every screen says the same thing.

export const ORDER_STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'] as const;

export const ORDER_STATUS_LABELS: Record<string, string> = {
  paid: 'To ship',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  pending: 'Awaiting payment',
};

// Colour is a second signal only: the label always says the status in words.
const TONES: Record<string, 'attention' | 'progress' | 'good' | 'bad' | 'waiting'> = {
  paid: 'attention',
  shipped: 'progress',
  delivered: 'good',
  cancelled: 'bad',
  pending: 'waiting',
};

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] ?? status;
}

export default function StatusPill({ status }: { status: string }) {
  return (
    <span className="adm-pill" data-tone={TONES[status] ?? 'waiting'}>
      {orderStatusLabel(status)}
    </span>
  );
}
