import { useId, type ReactNode } from "react";
import { TOPIC_COVER, type TopicKey } from "@/lib/kb/topic";
import { cn } from "@/lib/utils";

const SHIELD = "M0-150 130-100V20C130 100 60 150 0 180-60 150-130 100-130 20V-100z";

/** Decorative topic illustration. Fills its box, cropping like a cover image. */
export function TopicArt({ topic, className }: { topic: TopicKey; className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg
      viewBox="0 0 400 240"
      preserveAspectRatio="xMidYMid slice"
      className={cn("block h-full w-full", className)}
      aria-hidden
    >
      <path fill={TOPIC_COVER[topic].bg} d="M0 0h400v240H0z" />
      {topic === "windows" ? <Bloom uid={uid} /> : ART[topic]}
    </svg>
  );
}

function Bloom({ uid }: { uid: string }) {
  const light = `url(#art-light-${uid})`;
  const deep = `url(#art-deep-${uid})`;
  return (
    <>
      <defs>
        <linearGradient id={`art-light-${uid}`} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#0A3BB8" />
          <stop offset=".55" stopColor="#2F7BFF" />
          <stop offset="1" stopColor="#A9DDFF" />
        </linearGradient>
        <linearGradient id={`art-deep-${uid}`} x1="1" y1="1" x2="0" y2="0">
          <stop stopColor="#062A8C" />
          <stop offset="1" stopColor="#3FA0FF" />
        </linearGradient>
      </defs>
      <g transform="translate(270 160)">
        <path fill={deep} d="M0 0C-70-30-90-110-30-150 20-110 40-50 0 0" />
        <path fill={deep} d="M0 0C-70-30-90-110-30-150 20-110 40-50 0 0" transform="rotate(58)" />
        <path fill={light} d="M0 8C-60-10-120-70-84-122-24-112 18-60 0 8" />
        <path fill={light} d="M0 8C70-10 126-64 96-120 30-112-14-60 0 8" />
        <path fill={light} d="M0 14C-30-34-34-96 4-128 40-92 36-32 0 14" />
        <path fill={deep} d="M0 10C-50 30-120 20-136-30-84-58-26-40 0 10" />
        <path fill={deep} d="M0 10C50 34 120 24 138-26 86-54 28-38 0 10" />
        <path fill={light} d="M0 6C-34 50-90 80-130 60-116 14-60-10 0 6" />
        <path fill={light} d="M0 6C34 50 90 80 130 62 118 16 60-8 0 6" />
      </g>
    </>
  );
}

const ART: Record<Exclude<TopicKey, "windows">, ReactNode> = {
  mail: (
    <g transform="rotate(-12 200 120)">
      <rect x="150" y="10" width="230" height="150" rx="14" fill="#EA6A2A" />
      <rect x="110" y="50" width="230" height="150" rx="14" fill="#FB9A5B" />
      <rect x="70" y="90" width="230" height="150" rx="14" fill="#FFE3CC" />
      <path d="m76 98 109 78L294 98" fill="none" stroke="#B63A0B" strokeWidth="7" />
    </g>
  ),
  network: (
    <>
      <path
        fill="none"
        stroke="#2FA79B"
        strokeWidth="5"
        d="M200 120 70 50M200 120 330 40M200 120l150 80M200 120 90 200M200 120V-10M70 50-20 110M330 40l90 50M90 200v60"
      />
      <g fill="#8FE3D6">
        <circle cx="70" cy="50" r="17" />
        <circle cx="330" cy="40" r="22" />
        <circle cx="350" cy="200" r="16" />
        <circle cx="90" cy="200" r="24" />
      </g>
      <circle cx="200" cy="120" r="42" fill="#E3FBF6" />
      <circle cx="200" cy="120" r="20" fill="#0B4F4A" />
    </>
  ),
  security: (
    <g transform="translate(200 116)">
      <path fill="#A62B50" d={SHIELD} />
      <path transform="scale(.72)" fill="#D9557C" d={SHIELD} />
      <path transform="scale(.44)" fill="#FFE0E9" d={SHIELD} />
    </g>
  ),
  identity: (
    <>
      <circle cx="135" cy="120" r="74" fill="#12386B" />
      <circle cx="135" cy="120" r="32" fill="#BFD9F5" />
      <path fill="#12386B" d="M195 100h180v40h-22v36h-34v-36h-26v24h-34v-24h-64z" />
    </>
  ),
  linux: (
    <>
      <rect x="60" y="44" width="380" height="240" rx="16" fill="#1C1917" />
      <g fill="none" strokeWidth="12" strokeLinecap="round">
        <path stroke="#F2B632" d="m96 92 26 22-26 22M146 138h52" />
        <path stroke="#78716C" d="M96 176h150M96 208h90" />
        <path stroke="#D6D3D1" d="M272 176h70" />
      </g>
    </>
  ),
  integration: (
    <>
      <path fill="none" stroke="#A9BF5A" strokeWidth="14" d="M-10 120h110M300 120h110" />
      <rect x="92" y="62" width="96" height="116" rx="20" fill="#DCEBA0" />
      <rect x="226" y="62" width="82" height="116" rx="20" fill="#A9BF5A" />
      <path fill="none" stroke="#DCEBA0" strokeWidth="16" strokeLinecap="round" d="M188 96h24M188 144h24" />
    </>
  ),
  video: (
    <>
      <rect x="70" y="30" width="260" height="180" rx="22" fill="#2F6E9E" />
      <circle cx="200" cy="120" r="54" fill="#D6ECFA" />
      <path fill="#123B5D" d="M184 92v56l46-28z" />
    </>
  ),
  general: (
    <g transform="rotate(8 220 120)">
      <rect x="200" y="20" width="150" height="200" rx="12" fill="#3B4F75" />
      <rect x="150" y="34" width="150" height="200" rx="12" fill="#6F87B3" />
      <rect x="100" y="48" width="150" height="220" rx="12" fill="#E3EAF6" />
      <path
        fill="none"
        stroke="#6F87B3"
        strokeWidth="9"
        strokeLinecap="round"
        d="M124 84h70M124 112h100M124 140h100M124 168h58"
      />
    </g>
  ),
};

/** Topic-colored banner: artwork on the right, text on the solid left side. */
export function TopicCover({
  topic,
  className,
  children,
}: {
  topic: TopicKey;
  className?: string;
  children: ReactNode;
}) {
  const { bg, ink } = TOPIC_COVER[topic];
  return (
    <div
      className={cn("relative isolate overflow-hidden rounded-xl", className)}
      style={{ backgroundColor: bg, color: ink }}
    >
      <div className="absolute inset-y-0 right-0 -z-10 w-[48%] opacity-25 [mask-image:linear-gradient(to_right,transparent,black_20%)] md:opacity-100 print:hidden">
        <TopicArt topic={topic} />
      </div>
      {children}
    </div>
  );
}
