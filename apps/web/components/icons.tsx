type IconProps = { className?: string };

function Icon({ d, className = "h-5 w-5" }: IconProps & { d: string | string[] }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(Array.isArray(d) ? d : [d]).map((p) => <path key={p} d={p} />)}
    </svg>
  );
}

export const Icons = {
  overview: (p: IconProps) => <Icon {...p} d={["M3 11l9-7 9 7", "M5 10v10h5v-6h4v6h5V10"]} />,
  circle: (p: IconProps) => <Icon {...p} d={["M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5", "M16 4.5a3.2 3.2 0 0 1 0 6.2", "M18 14.8c1.8.7 3 2.4 3.5 5.2"]} />,
  journal: (p: IconProps) => <Icon {...p} d={["M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z", "M5 17a3 3 0 0 1 3-3h11", "M9 8h6"]} />,
  wishes: (p: IconProps) => <Icon {...p} d={["M3 7l9 6 9-6", "M3 7h18v11H3z", "M12 9.5c-1-1.2-3-.8-3 .8 0 1.4 3 3 3 3s3-1.6 3-3c0-1.6-2-2-3-.8z"]} />,
  moments: (p: IconProps) => <Icon {...p} d={["M4 10h16v10H4z", "M3 7h18v3H3z", "M12 7v13", "M12 7c-2-3.5-6-3.5-5-.8.6 1.5 5 .8 5 .8s4.4.7 5-.8c1-2.7-3-2.7-5 .8z"]} />,
  muse: (p: IconProps) => <Icon {...p} d={["M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z", "M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"]} />,
  memories: (p: IconProps) => <Icon {...p} d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />,
  calendar: (p: IconProps) => <Icon {...p} d={["M4 6h16v14H4z", "M4 10h16", "M8 3v4", "M16 3v4"]} />,
  flow: (p: IconProps) => <Icon {...p} d={["M21 3L10 14", "M21 3l-7 18-4-7-7-4z"]} />,
  gifts: (p: IconProps) => <Icon {...p} d={["M4 11h16v9H4z", "M3 7h18v4H3z", "M12 7v13", "M12 7S10.5 3 8 3.5 7.5 7 12 7z", "M12 7s1.5-4 4-3.5S16.5 7 12 7z"]} />,
  settings: (p: IconProps) => <Icon {...p} d={["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"]} />,
  collapse: (p: IconProps) => <Icon {...p} d={["M15 6l-6 6 6 6"]} />,
  expand: (p: IconProps) => <Icon {...p} d={["M9 6l6 6-6 6"]} />,
  arrowRight: (p: IconProps) => <Icon {...p} d={["M5 12h14", "M13 6l6 6-6 6"]} />,
  pen: (p: IconProps) => <Icon {...p} d={["M4 20h4L19 9l-4-4L4 16z", "M13.5 6.5l4 4"]} />,
  lock: (p: IconProps) => <Icon {...p} d={["M6 11h12v9H6z", "M8.5 11V8a3.5 3.5 0 0 1 7 0v3"]} />,
  plus: (p: IconProps) => <Icon {...p} d={["M12 5v14", "M5 12h14"]} />,
  search: (p: IconProps) => <Icon {...p} d={["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M20 20l-4-4"]} />,
  upload: (p: IconProps) => <Icon {...p} d={["M12 16V4", "M7 9l5-5 5 5", "M4 16v4h16v-4"]} />,
  download: (p: IconProps) => <Icon {...p} d={["M12 4v12", "M7 11l5 5 5-5", "M4 20h16"]} />,
  grid: (p: IconProps) => <Icon {...p} d={["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"]} />,
  list: (p: IconProps) => <Icon {...p} d={["M8 6h12", "M8 12h12", "M8 18h12", "M4 6h.01", "M4 12h.01", "M4 18h.01"]} />,
  star: (p: IconProps) => <Icon {...p} d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />,
  archive: (p: IconProps) => <Icon {...p} d={["M3 5h18v4H3z", "M5 9v10h14V9", "M10 13h4"]} />,
  trash: (p: IconProps) => <Icon {...p} d={["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13"]} />,
  merge: (p: IconProps) => <Icon {...p} d={["M6 3v6a6 6 0 0 0 6 6h6", "M6 21v-6", "M15 12l3 3-3 3"]} />,
  close: (p: IconProps) => <Icon {...p} d={["M6 6l12 12", "M18 6L6 18"]} />,
  check: (p: IconProps) => <Icon {...p} d="M5 12.5l4.5 4.5L19 7.5" />,
  phone: (p: IconProps) => <Icon {...p} d="M5 4h4l1.5 5-2.5 1.5a11 11 0 0 0 5.5 5.5L15 13.5l5 1.5v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  mail: (p: IconProps) => <Icon {...p} d={["M3 6h18v12H3z", "M3 7l9 6 9-6"]} />,
  cake: (p: IconProps) => <Icon {...p} d={["M4 12h16v8H4z", "M4 15.5c2 1.3 4 1.3 6 0s4-1.3 6 0 3 1 4 .5", "M12 12V8", "M12 5.5c.8-.9.8-1.8 0-2.5-.8.7-.8 1.6 0 2.5z"]} />,
  users: (p: IconProps) => <Icon {...p} d={["M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5", "M16 4.5a3.2 3.2 0 0 1 0 6.2", "M18 14.8c1.8.7 3 2.4 3.5 5.2"]} />,
  sync: (p: IconProps) => <Icon {...p} d={["M20 11a8 8 0 0 0-14.3-4.9L4 8", "M4 4v4h4", "M4 13a8 8 0 0 0 14.3 4.9L20 16", "M20 20v-4h-4"]} />,
  offline: (p: IconProps) => <Icon {...p} d={["M3 3l18 18", "M8.5 16.5a5 5 0 0 1 7 0", "M5 12.9a10 10 0 0 1 4.3-2.6", "M12.5 10a10 10 0 0 1 6.5 2.9", "M12 20h.01"]} />,
  bell: (p: IconProps) => <Icon {...p} d={["M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z", "M10 20.5a2.2 2.2 0 0 0 4 0"]} />,
  copy: (p: IconProps) => <Icon {...p} d={["M9 9h11v11H9z", "M5 15H4V4h11v1"]} />,
  share: (p: IconProps) => <Icon {...p} d={["M12 15V3", "M8 7l4-4 4 4", "M5 12v8h14v-8"]} />,
  sparkle: (p: IconProps) => <Icon {...p} d={["M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z", "M19 16l.5 2 2 .5-2 .5-.5 2-.5-2-2-.5 2-.5z"]} />,
  history: (p: IconProps) => <Icon {...p} d={["M4 12a8 8 0 1 0 2.3-5.7L4 8.5", "M4 4v4.5h4.5", "M12 8v4.5l3 1.8"]} />,
  send: (p: IconProps) => <Icon {...p} d={["M21 3L10 14", "M21 3l-7 18-4-7-7-4z"]} />,
  clock: (p: IconProps) => <Icon {...p} d={["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3.5 2"]} />,
  image: (p: IconProps) => <Icon {...p} d={["M4 5h16v14H4z", "M4 16l5-5 4 4 2.5-2.5L20 17", "M15.5 9.5h.01"]} />,
  undo: (p: IconProps) => <Icon {...p} d={["M9 14L4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"]} />,
  redo: (p: IconProps) => <Icon {...p} d={["M15 14l5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"]} />,
  layers: (p: IconProps) => <Icon {...p} d={["M12 3l9 5-9 5-9-5z", "M3 13l9 5 9-5"]} />,
  text: (p: IconProps) => <Icon {...p} d={["M5 6V4h14v2", "M12 4v16", "M9 20h6"]} />,
  shape: (p: IconProps) => <Icon {...p} d={["M4 4h8v8H4z", "M17 20a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"]} />,
  heart: (p: IconProps) => <Icon {...p} d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />,
  chat: (p: IconProps) => <Icon {...p} d={["M4 5h16v11H9l-5 4z"]} />,
  external: (p: IconProps) => <Icon {...p} d={["M14 4h6v6", "M20 4l-9 9", "M18 14v6H4V6h6"]} />,
  pause: (p: IconProps) => <Icon {...p} d={["M8 5v14", "M16 5v14"]} />,
};

export type IconName = keyof typeof Icons;
