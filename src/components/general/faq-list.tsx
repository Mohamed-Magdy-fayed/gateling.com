import { ChevronDownIcon } from "lucide-react";

import { ProseText } from "@/components/ui/containers";

export type FaqItem = { question: string; answer: string };

/**
 * Native `<details>` FAQ: every answer is in the server-rendered HTML (what
 * crawlers and `FAQPage` JSON-LD need), keyboard and screen-reader accessible
 * with no client JS, and RTL-safe (logical props only).
 */
export function FaqList({ items }: { items: FaqItem[] }) {
  return (
    <div className="space-y-3">
      {items.map((faq) => (
        <details
          key={faq.question}
          className="group bg-background rounded-xl border shadow-sm"
        >
          <summary className="focus-visible:ring-ring flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-5 text-start font-semibold outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
            <h3 className="text-base font-semibold">{faq.question}</h3>
            <ChevronDownIcon
              aria-hidden
              className="text-muted-foreground size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <ProseText size="base" className="px-5 pb-5">
            {faq.answer}
          </ProseText>
        </details>
      ))}
    </div>
  );
}

/** schema.org `FAQPage` node for a list of items. */
export function faqPageJsonLd(items: FaqItem[], inLanguage?: string) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    ...(inLanguage ? { inLanguage } : {}),
    mainEntity: items.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: { "@type": "Answer", text: faq.answer },
    })),
  };
}
