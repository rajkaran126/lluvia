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
};

export type IconName = keyof typeof Icons;
