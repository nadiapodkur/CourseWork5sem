import type { ReactNode, SVGProps } from 'react';

/**
 * Small line icons drawn on a 24×24 grid with `currentColor`, so they follow the text color
 * of the theme. Decorative by default (aria-hidden): the button or link around an icon
 * carries the accessible name.
 */
function Icon({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      {children}
    </svg>
  );
}

type P = SVGProps<SVGSVGElement>;

export const BookIcon = (p: P) => (
  <Icon {...p}><path d="M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2Z" /><path d="M12 6.5v13" /></Icon>
);
export const UserIcon = (p: P) => (
  <Icon {...p}><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5c1.2-3.3 3.8-5 7-5s5.8 1.7 7 5" /></Icon>
);
export const SunIcon = (p: P) => (
  <Icon {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" /></Icon>
);
export const MoonIcon = (p: P) => (
  <Icon {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></Icon>
);
export const SearchIcon = (p: P) => (
  <Icon {...p}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></Icon>
);
export const AlertIcon = (p: P) => (
  <Icon {...p}><path d="M10.3 4.2 2.7 17.5A2 2 0 0 0 4.4 20.5h15.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" /><path d="M12 9.5v4M12 17h.01" /></Icon>
);
export const UsersIcon = (p: P) => (
  <Icon {...p}><circle cx="9" cy="8.5" r="3.2" /><path d="M3 19.5c.9-3 3.2-4.6 6-4.6s5.1 1.6 6 4.6" /><path d="M16 5.6a3.2 3.2 0 0 1 0 6M17.5 14.9c1.7.5 2.9 2 3.5 4.6" /></Icon>
);
export const ChartIcon = (p: P) => (
  <Icon {...p}><path d="M4 20h16" /><rect x="5.5" y="11" width="3" height="6.5" rx="1" /><rect x="10.5" y="5" width="3" height="12.5" rx="1" /><rect x="15.5" y="8.5" width="3" height="9" rx="1" /></Icon>
);
export const PencilIcon = (p: P) => (
  <Icon {...p}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></Icon>
);
export const TrashIcon = (p: P) => (
  <Icon {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5h6V7" /></Icon>
);
export const PlusIcon = (p: P) => (
  <Icon {...p}><path d="M12 5v14M5 12h14" /></Icon>
);
export const ChevronLeftIcon = (p: P) => (
  <Icon {...p}><path d="m15 5-7 7 7 7" /></Icon>
);
export const ChevronRightIcon = (p: P) => (
  <Icon {...p}><path d="m9 5 7 7-7 7" /></Icon>
);
export const QuoteIcon = (p: P) => (
  <Icon {...p}><path d="M5 17.5c2.5-1 3.5-3 3.5-6V8H4.5v4h4M14.5 17.5c2.5-1 3.5-3 3.5-6V8h-4v4h4" /></Icon>
);
export const FlagIcon = (p: P) => (
  <Icon {...p}><path d="M5 21V4.5M5 4.5c4-2 6 2 10 0s4 0 4 0v9s-0 0-4 0-6-2-10 0" /></Icon>
);
