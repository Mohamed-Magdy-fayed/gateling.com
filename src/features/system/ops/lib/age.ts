/**
 * Splits an age in seconds into the biggest sensible unit for
 * `Intl.RelativeTimeFormat` ("2 minutes ago"). Pure, so it is unit-tested.
 */
export type AgeParts = {
  value: number;
  unit: "second" | "minute" | "hour" | "day";
};

export function ageParts(seconds: number): AgeParts {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return { value: -s, unit: "second" };
  if (s < 3600) return { value: -Math.round(s / 60), unit: "minute" };
  if (s < 86_400) return { value: -Math.round(s / 3600), unit: "hour" };
  return { value: -Math.round(s / 86_400), unit: "day" };
}
