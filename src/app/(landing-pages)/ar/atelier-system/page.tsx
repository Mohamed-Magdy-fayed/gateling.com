import {
  ArrowRightIcon,
  BuildingIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  ClipboardListIcon,
  HeadsetIcon,
  Layers3Icon,
  MessageCircleIcon,
  TagIcon,
  UploadIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { FaqList, faqPageJsonLd } from "@/components/general/faq-list";
import { LinkButton } from "@/components/general/link-button";
import {
  CardHeading,
  Container,
  ContentCard,
  Grid,
  HeroContainer,
  IconBox,
  PageHeading,
  ProseText,
  Section,
  SectionHeader,
} from "@/components/ui/containers";
import { getPublicChatSettings } from "@/features/system/settings/server/public-settings";
import { breadcrumbJsonLd, canonicalUrl, serializeJsonLd } from "@/lib/json-ld";
import {
  AR_ATELIER_SYSTEM_PATH,
  AR_CUSTOM_SYSTEMS_PATH,
  AR_READY_OR_CUSTOM_PATH,
} from "@/lib/locale-twins";
import { BUSINESS_WHATSAPP_NUMBER, generateWhatsAppUrl } from "@/lib/phone";
import { buildMetadata, ORG_REF } from "@/lib/seo";
import { WhatsAppCta } from "../custom-systems/_components/whatsapp-cta";
import { atelierCopy as c } from "./_copy";

const ATELIER_CASE_STUDY_HREF = "/work/atelier-alaa-el-kasry";
const CONTACT_HREF = "/contact?source=ar-atelier-system";
const FEATURE_ICONS = [
  CalendarCheckIcon,
  TagIcon,
  ClipboardListIcon,
  CalendarClockIcon,
  BuildingIcon,
  MessageCircleIcon,
] as const;
const WHY_ICONS = [Layers3Icon, UploadIcon, HeadsetIcon] as const;

/**
 * Arabic-only page for `برنامج اتيليه` searches. Self-canonical, no hreflang
 * twin, and always Arabic (`src/proxy.ts` pins it).
 */
export function generateMetadata(): Metadata {
  const base = buildMetadata({
    title: c.metaTitle,
    description: c.metaDescription,
    path: AR_ATELIER_SYSTEM_PATH,
  });
  return { ...base, openGraph: { ...base.openGraph, locale: "ar_EG" } };
}

export default async function AtelierSystemPage() {
  const { whatsappNumber } = await getPublicChatSettings();
  const whatsappHref = generateWhatsAppUrl(
    whatsappNumber ?? BUSINESS_WHATSAPP_NUMBER,
    c.whatsappMessage,
  );
  const faqs = c.faqs.map((f) => ({ question: f.question, answer: f.answer }));

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: c.breadcrumbName,
      description: c.metaDescription,
      serviceType: c.serviceType,
      url: canonicalUrl(AR_ATELIER_SYSTEM_PATH),
      inLanguage: "ar",
      provider: ORG_REF,
      areaServed: "EG",
    },
    faqPageJsonLd(faqs, "ar"),
    breadcrumbJsonLd([
      { name: c.breadcrumbHome, path: "/" },
      { name: c.breadcrumbName, path: AR_ATELIER_SYSTEM_PATH },
    ]),
  ];

  return (
    <main>
      {jsonLd.map((block) => (
        <script
          key={String(block["@type"])}
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: structured data
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(block) }}
        />
      ))}

      <HeroContainer>
        <Container size="narrow">
          <p className="text-primary mb-3 text-sm font-semibold">
            {c.heroEyebrow}
          </p>
          <PageHeading className="text-balance leading-tight">
            {c.heroHeading}
          </PageHeading>
          <ProseText size="lg" className="mt-4 max-w-2xl text-pretty">
            {c.heroLead}
          </ProseText>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <LinkButton
              href={CONTACT_HREF}
              size="lg"
              className="h-12 w-full px-8 text-base sm:w-auto"
            >
              {c.ctaCall}
              <ArrowRightIcon
                aria-hidden
                className="ms-2 size-4 rtl:-scale-x-100"
              />
            </LinkButton>
            <WhatsAppCta
              href={whatsappHref}
              label={c.ctaWhatsApp}
              source="ar-atelier-system"
            />
          </div>
          <ProseText size="sm" className="mt-3">
            {c.heroNote}
          </ProseText>
        </Container>
      </HeroContainer>

      <Section variant="feature" aria-labelledby="cycle-heading">
        <Container>
          <SectionHeader
            heading={<span id="cycle-heading">{c.cycleHeading}</span>}
            subheading={c.cycleLead}
          />
          <ol className="flex flex-wrap justify-center gap-2">
            {c.cycleSteps.map((step, i) => (
              <li
                key={step}
                className="bg-background text-foreground rounded-full border px-4 py-2 text-sm"
              >
                <span className="text-primary me-2 font-semibold">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </Container>
      </Section>

      <Section variant="alternate" aria-labelledby="features-heading">
        <Container>
          <SectionHeader
            heading={<span id="features-heading">{c.featuresHeading}</span>}
            subheading={c.featuresSubheading}
          />
          <Grid cols={3}>
            {c.features.map((feature, i) => (
              <ContentCard key={feature.title} className="group">
                <IconBox icon={FEATURE_ICONS[i]} size="sm" className="mb-4" />
                <CardHeading className="mb-2">{feature.title}</CardHeading>
                <ProseText size="sm">{feature.description}</ProseText>
              </ContentCard>
            ))}
          </Grid>
        </Container>
      </Section>

      <Section variant="feature" aria-labelledby="proof-heading">
        <Container>
          <SectionHeader
            heading={<span id="proof-heading">{c.proofHeading}</span>}
            subheading={c.proofDescription}
          />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
            {c.proofStats.map((stat) => (
              <ContentCard key={stat.label} className="p-5">
                <p className="text-primary text-3xl font-bold">
                  <bdi dir="ltr">{stat.value}</bdi>
                </p>
                <p className="text-muted-foreground mt-2 text-sm text-pretty">
                  {stat.label}
                </p>
              </ContentCard>
            ))}
          </div>
          <ProseText className="mx-auto mt-6 max-w-2xl text-center">
            {c.proofSeason}
          </ProseText>
          <ProseText size="sm" className="mt-4 text-center">
            {c.proofFootnote}
          </ProseText>
          <div className="mt-8 text-center">
            <LinkButton href={ATELIER_CASE_STUDY_HREF} variant="outline" size="lg">
              {c.proofCta}
              <ArrowRightIcon
                aria-hidden
                className="ms-2 size-4 rtl:-scale-x-100"
              />
            </LinkButton>
          </div>
        </Container>
      </Section>

      <Section variant="alternate" aria-labelledby="why-heading">
        <Container>
          <SectionHeader
            heading={<span id="why-heading">{c.whyHeading}</span>}
            subheading={c.whySubheading}
          />
          <Grid cols={3}>
            {c.why.map((item, i) => (
              <ContentCard key={item.title} className="group">
                <IconBox icon={WHY_ICONS[i]} size="sm" className="mb-4" />
                <CardHeading className="mb-2">{item.title}</CardHeading>
                <ProseText size="sm">{item.description}</ProseText>
              </ContentCard>
            ))}
          </Grid>
        </Container>
      </Section>

      <Section variant="feature" aria-labelledby="cost-heading">
        <Container size="narrow">
          <SectionHeader
            heading={<span id="cost-heading">{c.costHeading}</span>}
            subheading={c.costLead}
          />
          <div className="text-center">
            <LinkButton href={CONTACT_HREF} size="lg" className="w-full sm:w-auto">
              {c.ctaCall}
            </LinkButton>
          </div>
        </Container>
      </Section>

      <Section variant="alternate" aria-labelledby="faq-heading">
        <Container size="narrow">
          <SectionHeader
            heading={<span id="faq-heading">{c.faqHeading}</span>}
          />
          <FaqList items={faqs} />
        </Container>
      </Section>

      <Section variant="cta">
        <Container size="narrow" className="text-center">
          <SectionHeader
            heading={c.finalHeading}
            subheading={c.finalSubheading}
          />
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <LinkButton
              href={CONTACT_HREF}
              size="lg"
              className="h-12 w-full px-8 text-base sm:w-auto"
            >
              {c.ctaCall}
            </LinkButton>
            <WhatsAppCta
              href={whatsappHref}
              label={c.ctaWhatsApp}
              source="ar-atelier-system"
            />
          </div>
          <p className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
            <Link
              href={AR_READY_OR_CUSTOM_PATH}
              className="text-primary underline underline-offset-4"
            >
              {c.relatedGuide}
            </Link>
            <Link
              href={AR_CUSTOM_SYSTEMS_PATH}
              className="text-primary underline underline-offset-4"
            >
              {c.relatedCustom}
            </Link>
          </p>
        </Container>
      </Section>
    </main>
  );
}
