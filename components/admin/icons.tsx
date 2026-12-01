// The admin's whole icon set: one grid (24px), one stroke (1.5px), round caps.
// Decorative by default; the label next to each one carries the meaning.

const paths = {
  today: <><rect x="3.75" y="5.25" width="16.5" height="15" rx="1.5" /><path d="M3.75 9.75h16.5M8.25 3v3.75M15.75 3v3.75M8.5 14.5l2.25 2.25 4.75-4.75" /></>,
  orders: <><path d="M3.75 7.5 12 3l8.25 4.5v9L12 21l-8.25-4.5v-9Z" /><path d="M3.75 7.5 12 12l8.25-4.5M12 12v9" /></>,
  products: <><path d="M9 3.75 3 6.75l1.5 4.5 2.25-.75v9.75h10.5V10.5l2.25.75 1.5-4.5-6-3a3 3 0 0 1-6 0Z" /></>,
  stock: <><path d="m12 3.75 8.25 4.5L12 12.75l-8.25-4.5L12 3.75Z" /><path d="m3.75 12 8.25 4.5 8.25-4.5M3.75 15.75l8.25 4.5 8.25-4.5" /></>,
  customers: <><circle cx="12" cy="8.25" r="3.75" /><path d="M4.5 20.25a7.5 7.5 0 0 1 15 0" /></>,
  enquiries: <><rect x="3" y="5.25" width="18" height="13.5" rx="1.5" /><path d="m3.75 6.75 8.25 6 8.25-6" /></>,
  discounts: <><path d="M3.75 12.6V5.25a1.5 1.5 0 0 1 1.5-1.5h7.35l7.65 7.65a1.5 1.5 0 0 1 0 2.1l-6.75 6.75a1.5 1.5 0 0 1-2.1 0L3.75 12.6Z" /><circle cx="8.25" cy="8.25" r="1.1" /></>,
  collections: <><rect x="3.75" y="3.75" width="6.75" height="6.75" rx="1" /><rect x="13.5" y="3.75" width="6.75" height="6.75" rx="1" /><rect x="3.75" y="13.5" width="6.75" height="6.75" rx="1" /><rect x="13.5" y="13.5" width="6.75" height="6.75" rx="1" /></>,
  media: <><rect x="3" y="4.5" width="18" height="15" rx="1.5" /><circle cx="8.25" cy="9.75" r="1.5" /><path d="m3.75 17.25 5.25-5.25 3.75 3.75 2.25-2.25 5.25 5.25" /></>,
  emails: <><path d="M21 3 10.5 13.5M21 3l-6.75 18-3.75-7.5L3 9.75 21 3Z" /></>,
  settings: <><path d="M4.5 7.5h9M17.25 7.5h2.25M4.5 16.5h2.25M10.5 16.5h9" /><circle cx="15.375" cy="7.5" r="1.875" /><circle cx="8.625" cy="16.5" r="1.875" /></>,
  more: <><circle cx="5.25" cy="12" r="1.1" /><circle cx="12" cy="12" r="1.1" /><circle cx="18.75" cy="12" r="1.1" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m5.25 12.75 4.5 4.5 9-10.5" />,
  chevronLeft: <path d="m14.25 6-6 6 6 6" />,
  chevronRight: <path d="m9.75 6 6 6-6 6" />,
  signOut: <><path d="M14.25 8.25V5.25a1.5 1.5 0 0 0-1.5-1.5h-7.5a1.5 1.5 0 0 0-1.5 1.5v13.5a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5v-3" /><path d="M9.75 12h11.25M17.75 8.75 21 12l-3.25 3.25" /></>,
  download: <path d="M12 3.75v11.5M7.5 11.25l4.5 4.5 4.5-4.5M4.5 20.25h15" />,
  print: <><path d="M7.5 8.25v-4.5h9v4.5M7.5 17.25H5.25a1.5 1.5 0 0 1-1.5-1.5v-6a1.5 1.5 0 0 1 1.5-1.5h13.5a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H16.5" /><rect x="7.5" y="14.25" width="9" height="6" /></>,
} as const;

export type IconName = keyof typeof paths;

export default function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
