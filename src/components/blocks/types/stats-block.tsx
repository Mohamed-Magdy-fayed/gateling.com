"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BlockDataByType } from "@/features/system/shared/content-blocks";
import { useScrollAnimation } from "@/hooks/use-animation";
import type { BlockRendererItemProps } from "../block-renderer";

type Props = BlockRendererItemProps<BlockDataByType["stats"]>;

function splitValue(value: string): {
  prefix: string;
  numeric: number | null;
  suffix: string;
  decimals: number;
  grouped: boolean;
} {
  // Thousands separators and decimals are part of the number: "1,600" must
  // count up to 1,600 (not 1 + ",600") and "1.5M" must end on 1.5, not round to 2.
  const match = value.match(/^([^\d-]*)(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)(.*)$/);
  if (!match) {
    return { prefix: "", numeric: null, suffix: value, decimals: 0, grouped: false };
  }
  const [, prefix = "", numericStr = "", suffix = ""] = match;
  const grouped = numericStr.includes(",");
  const plain = numericStr.replace(/,/g, "");
  const decimals = plain.includes(".") ? (plain.split(".")[1]?.length ?? 0) : 0;
  return { prefix, numeric: Number(plain), suffix, decimals, grouped };
}

function formatNumber(n: number, decimals: number, grouped: boolean): string {
  const fixed = n.toFixed(decimals);
  if (!grouped) return fixed;
  const [int = "", frac] = fixed.split(".");
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac === undefined ? withCommas : `${withCommas}.${frac}`;
}

function CountUpValue({ value }: { value: string }) {
  const { elementRef, isVisible } = useScrollAnimation(0.3);
  const { prefix, numeric, suffix, decimals, grouped } = splitValue(value);
  // Start at the real number, not 0. The server-rendered HTML is what crawlers
  // and no-JS visitors read, and a case study whose metrics render as "0%" is
  // worse than one with no animation at all. The count-up is re-armed below,
  // in a layout effect, so the browser never paints this initial value.
  const [display, setDisplay] = useState(numeric === null ? value : numeric);
  const hasAnimated = useRef(false);

  // Layout effect, not passive: it runs before the first paint, so resetting
  // to 0 is invisible to the user. A passive effect here would flash the real
  // number for a frame before the count-up started.
  useLayoutEffect(() => {
    if (numeric === null || hasAnimated.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setDisplay(0);
  }, [numeric]);

  useEffect(() => {
    if (!isVisible || numeric === null || hasAnimated.current) return;
    hasAnimated.current = true;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(numeric);
      return;
    }
    const duration = 900;
    const start = performance.now();

    const target = numeric;
    function tick(now: number) {
      const progress = Math.min(1, (now - start) / duration);
      const factor = 10 ** decimals;
      setDisplay(Math.round(target * progress * factor) / factor);
      if (progress < 1) requestAnimationFrame(tick);
    }
    const raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isVisible, numeric, decimals]);

  return (
    <p
      ref={elementRef}
      className="text-3xl font-bold tracking-tight text-primary"
    >
      {numeric === null || typeof display === "string"
        ? value
        : `${prefix}${formatNumber(display, decimals, grouped)}${suffix}`}
    </p>
  );
}

export function StatsBlock({ data, locale }: Props) {
  if (!data.items || data.items.length === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
      {data.items.map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static content list, no stable ID
        <div key={index} className="text-center">
          <CountUpValue value={item.value} />
          <p className="mt-1 text-sm text-muted-foreground">
            {locale === "ar" ? (item.labelAr ?? item.labelEn) : item.labelEn}
          </p>
        </div>
      ))}
    </div>
  );
}
