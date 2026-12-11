"use client";

import { UserRoundIcon } from "lucide-react";
import { useId } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GatelingLogo } from "@/components/ui/logo";
import { getInitials } from "@/features/core/auth/core/helpers";
import { useAuth } from "@/features/core/auth/nextjs/components/auth-provider";
import { cn } from "@/lib/utils";

/** Gradient stops follow the brand token, so the avatar tracks the theme. */
const BRAND = { stopColor: "var(--primary)" };

type ChatAvatarProps = {
  className?: string;
  /**
   * Hide from assistive tech when the sender's name is already written next
   * to the avatar, so screen readers don't announce it twice.
   */
  decorative?: boolean;
  /** Accessible name when the avatar is not decorative. */
  label?: string;
};

/**
 * Adjutant, the site assistant: an original visor-face orb in the brand
 * orange on a dark disc. Drawn as inline SVG so it stays crisp at 24-32px and
 * follows the `--primary` token.
 */
export function AdjutantAvatar({
  className,
  decorative = false,
  label = "Adjutant",
}: ChatAvatarProps) {
  // Gradient ids go inside url(#…); keep them to selector-safe characters.
  const id = useId().replace(/[^\w-]/g, "");
  const visorId = `${id}-visor`;
  const glowId = `${id}-glow`;

  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("size-7 shrink-0", className)}
      data-testid="adjutant-avatar"
      {...(decorative
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
    >
      <defs>
        <radialGradient id={glowId} cx="50%" cy="40%" r="60%">
          <stop offset="0%" style={BRAND} stopOpacity="0.35" />
          <stop offset="100%" style={BRAND} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={visorId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={BRAND} />
          <stop offset="100%" style={BRAND} stopOpacity="0.7" />
        </linearGradient>
      </defs>
      {/* Dark disc with a soft holographic glow. */}
      <circle cx="16" cy="16" r="16" className="fill-stone-950" />
      <circle cx="16" cy="16" r="15" fill={`url(#${glowId})`} />
      <circle
        cx="16"
        cy="16"
        r="13.25"
        fill="none"
        strokeWidth="0.75"
        strokeDasharray="2 2.5"
        className="stroke-primary"
        strokeOpacity="0.45"
      />
      {/* Antenna node. */}
      <path
        d="M16 9.25V12"
        strokeWidth="1.25"
        strokeLinecap="round"
        className="stroke-primary"
      />
      <circle cx="16" cy="8" r="1.6" className="fill-primary" />
      {/* Visor with two eyes and a smile cut out of it. */}
      <rect
        x="8"
        y="12.5"
        width="16"
        height="9"
        rx="4.5"
        fill={`url(#${visorId})`}
      />
      <rect
        x="11"
        y="15"
        width="3.2"
        height="2.4"
        rx="1.2"
        className="fill-stone-950"
      />
      <rect
        x="17.8"
        y="15"
        width="3.2"
        height="2.4"
        rx="1.2"
        className="fill-stone-950"
      />
      <path
        d="M14 19.1q2 1.2 4 0"
        fill="none"
        strokeWidth="1"
        strokeLinecap="round"
        className="stroke-stone-950"
      />
      {/* Highlight along the top of the visor. */}
      <path
        d="M11 13.6h10"
        strokeWidth="0.6"
        strokeLinecap="round"
        stroke="white"
        strokeOpacity="0.55"
      />
    </svg>
  );
}

/** Replies written by a teammate keep the Gateling mark. */
export function TeamAvatar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-full border bg-background",
        className,
      )}
    >
      <GatelingLogo size={18} animate="none" />
    </span>
  );
}

/**
 * The visitor: their profile photo when signed in with one, their initials
 * when signed in without one, otherwise a neutral silhouette.
 */
export function VisitorAvatar({
  className,
  decorative = false,
  label,
}: ChatAvatarProps) {
  const { session } = useAuth();
  const user = session?.user;
  const name = user?.name?.trim() ?? "";
  const initials = user
    ? name
      ? getInitials(name)
      : user.email.slice(0, 2).toUpperCase()
    : null;
  const a11y = decorative
    ? { "aria-hidden": true as const }
    : { role: "img", "aria-label": label ?? (name || user?.email) };

  return (
    <Avatar
      className={cn("size-7", className)}
      data-testid="visitor-avatar"
      {...a11y}
    >
      {user?.imageUrl && <AvatarImage src={user.imageUrl} alt="" />}
      <AvatarFallback className="text-[0.65rem] font-medium">
        {initials ?? <UserRoundIcon aria-hidden className="size-4" />}
      </AvatarFallback>
    </Avatar>
  );
}
