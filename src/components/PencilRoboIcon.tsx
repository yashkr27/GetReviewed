"use client";

interface PencilRoboIconProps {
  size?: number;
  className?: string;
}

/**
 * Hand-drawn pencil-sketch style robot icon styled in Crystal Group tokens
 * (navy graphite strokes, paper-white fill, yellow antenna spark).
 */
export function PencilRoboIcon({
  size = 34,
  className,
}: PencilRoboIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Antenna stem (slightly organic hand-sketched tilt) */}
      <path
        d="M24.2 13.5 C23.9 10.6, 24.4 8.7, 24 6.6"
        stroke="#0F2854"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Antenna spark bulb in Crystal Yellow with navy pencil outline */}
      <circle
        cx="24"
        cy="5.4"
        r="2.9"
        fill="#FAC212"
        stroke="#0F2854"
        strokeWidth="1.6"
      />
      {/* Tiny hand-drawn pencil rays around antenna */}
      <path
        d="M18.4 4.8 L16.3 3.7 M29.8 4.8 L31.9 3.7"
        stroke="#0F2854"
        strokeWidth="1.2"
        strokeLinecap="round"
        opacity="0.65"
      />

      {/* Side ear bolts */}
      <path
        d="M8.6 22.8 C7.3 22.8, 6.7 23.6, 6.8 25.1 C6.9 26.7, 7.5 27.6, 8.8 27.5"
        stroke="#0F2854"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M39.4 22.8 C40.7 22.8, 41.3 23.6, 41.2 25.1 C41.1 26.7, 40.5 27.6, 39.2 27.5"
        stroke="#0F2854"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Robot head — primary hand-sketched rounded rectangle */}
      <path
        d="M12.2 14.3 C18.5 13.5, 29.8 13.7, 35.9 14.4 C38.5 14.7, 39.4 16.5, 39.3 20.4 C39.2 25.4, 39.3 30.2, 38.7 33.4 C38.2 35.8, 36.4 36.7, 33.2 36.9 C26.6 37.3, 19.6 37.2, 13.8 36.8 C10.8 36.6, 9.3 35.2, 9 32.3 C8.7 28.4, 8.7 22.9, 9.1 18.6 C9.4 15.8, 10.4 14.5, 12.2 14.3 Z"
        fill="#FEFFFE"
        stroke="#0F2854"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Subtle second pencil over-sketch line for graphite feel */}
      <path
        d="M11.6 15.2 C19.1 14.5, 29.5 14.6, 36.4 15.2 M10.6 35.9 C18.4 36.4, 28.9 36.5, 36.9 35.8"
        stroke="#0F2854"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.4"
      />

      {/* Face visor inset with subtle cool shading */}
      <path
        d="M14.3 19.2 C20.4 18.7, 27.8 18.8, 33.6 19.3 C35.1 19.5, 35.5 20.6, 35.4 22.8 C35.3 25.6, 35.1 27.8, 33.9 28.4 C28.1 28.9, 20.2 28.9, 14.2 28.3 C12.9 28.1, 12.6 26.8, 12.7 24.1 C12.8 21.1, 13.1 19.4, 14.3 19.2 Z"
        fill="#F8F9FF"
        stroke="#0F2854"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Expressive sketched eyes */}
      <circle cx="19.1" cy="23.8" r="2.1" fill="#0F2854" />
      <circle cx="19.7" cy="23.1" r="0.65" fill="#FEFFFE" />
      <circle cx="29" cy="23.8" r="2.1" fill="#0F2854" />
      <circle cx="29.6" cy="23.1" r="0.65" fill="#FEFFFE" />

      {/* Friendly hand-drawn smile */}
      <path
        d="M19.6 32.1 C21.8 33.9, 26.2 33.9, 28.6 32"
        stroke="#0F2854"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* Tiny graphite hatching marks on lower cheek */}
      <path
        d="M12.5 31.8 L14.4 33.4 M14.2 31.5 L15.7 32.8"
        stroke="#0F2854"
        strokeWidth="1"
        strokeLinecap="round"
        opacity="0.45"
      />

      {/* Sketched neck & shoulders hint */}
      <path
        d="M20.4 37.2 L20.2 40.4 M27.8 37.2 L28 40.4 M16.4 41.2 C20.8 40.3, 27.3 40.3, 31.8 41.3"
        stroke="#0F2854"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}
