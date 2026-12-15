import { ArrowRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { FaqList, faqPageJsonLd } from "@/components/general/faq-list";
import { LinkButton } from "@/components/general/link-button";
import {
  CardHeading,
  CheckItem,
  Container,
  ContentCard,
  Grid,
  HeroContainer,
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
import { readyOrCustomCopy as c } from "./_copy";

const CONTACT_HREF = "/contact?source=ar-ready-or-custom";
const GA_SOURCE = "ar-ready-or-custom";

/**
 * Arabic-only guide for `سيستم جاهز ولا مخصص`. Answer first, then the
 * comparison, then proof. Self-canonical, always Arabic (`src/proxy.ts`).
 */
export function generateMetadata(): Metadata {
  const base = buildMetadata({
    title: c.metaTitle,
    description: c.metaDescription,
    path: AR_READY_OR_CUSTOM_PATH,
    type: "article",
  });
  return { ...base, openGraph: { ...base.openGraph, locale: "ar_EG" } };
}

export default async function ReadyOrCustomSystemPage() {
  const { whatsappNumber } = await getPublicChatSettings();
  const whatsappHref = generateWhatsAppUrl(
    whatsappNumber ?? BUSINESS_WHATSAPP_NUMBER,
    c.whatsappMessage,
  );
  const faqs = c.faqs.map((f) => ({ question: f.question, answer: f.answer }));
  const [corner, readyHeader, customHeader] = c.tableHeaders;

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: c.headline,
      description: c.metaDescription,
      inLanguage: "ar",
      url: canonicalUrl(AR_READY_OR_CUSTOM_PATH),
      mainEntityOfPage: canonicalUrl(AR_READY_OR_CUSTOM_PATH),
      author: ORG_REF,
      publisher: ORG_REF,
    },
    faqPageJsonLd(faqs, "ar"),
    breadcrumbJsonLd([
      { name: c.breadcrumbHome, path: "/" },
      { name: c.breadcrumbName, path: AR_READY_OR_CUSTOM_PATH },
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
          <ContentCard className="mt-6">
            <CardHeading className="mb-2">{c.answerLabel}</CardHeading>
            <ProseText className="text-pretty">{c.answer}</ProseText>
          </ContentCard>
        </Container>
      </HeroContainer>

      <Section variant="feature" aria-labelledby="table-heading">
        <Container>
          <SectionHeader
            heading={<span id="table-heading">{c.tableHeading}</span>}
          />
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[36rem] text-start text-sm">
              <caption className="sr-only">{c.tableCaption}</caption>
              <thead className="bg-muted/50">
                <tr>
                  <th scope="col" className="p-3 text-start">
                    {corner}
                  </th>
                  <th scope="col" className="p-3 text-start font-semibold">
                    {readyHeader}
                  </th>
                  <th scope="col" className="p-3 text-start font-semibold">
                    {customHeader}
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.tableRows.map(([label, ready, custom]) => (
                  <tr key={label} className="border-t">
                    <th scope="row" className="p-3 text-start font-semibold">
                      {label}
                    </th>
                    <td className="text-muted-foreground p-3">{ready}</td>
                    <td className="text-muted-foreground p-3">{custom}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Container>
      </Section>

      <Section variant="alternate" aria-label={c.readyHeading}>
        <Container>
          <Grid cols={2}>
            <ContentCard>
              <CardHeading className="mb-4">{c.readyHeading}</CardHeading>
              <div className="space-y-3">
                {c.readyPoints.map((point) => (
                  <CheckItem key={point}>{point}</CheckItem>
                ))}
              </div>
            </ContentCard>
            <ContentCard>
              <CardHeading className="mb-4">{c.customHeading}</CardHeading>
              <div className="space-y-3">
                {c.customPoints.map((point) => (
                  <CheckItem key={point}>{point}</CheckItem>
                ))}
              </div>
            </ContentCard>
          </Grid>
        </Container>
      </Section>

      <Section variant="feature" aria-labelledby="odoo-heading">
        <Container size="narrow">
          <SectionHeader
            heading={<span id="odoo-heading">{c.odooHeading}</span>}
          />
          <ProseText className="text-pretty">{c.odooBody}</ProseText>
        </Container>
      </Section>

      <Section variant="alternate" aria-labelledby="example-heading">
        <Container size="narrow">
          <SectionHeader
            heading={<span id="example-heading">{c.exampleHeading}</span>}
            subheading={c.exampleBody}
          />
          <div className="grid grid-cols-3 gap-4">
            {c.exampleStats.map((stat) => (
              <ContentCard key={stat.label} className="p-5 text-center">
                <p className="text-primary text-3xl font-bold">
                  <bdi dir="ltr">{stat.value}</bdi>
                </p>
                <p className="text-muted-foreground mt-2 text-sm text-pretty">
                  {stat.label}
                </p>
              </ContentCard>
            ))}
          </div>
          <div className="mt-8 text-center">
            <LinkButton href={AR_ATELIER_SYSTEM_PATH} variant="outline" size="lg">
              {c.exampleCta}
              <ArrowRightIcon
                aria-hidden
                className="ms-2 size-4 rtl:-scale-x-100"
              />
            </LinkButton>
          </div>
        </Container>
      </Section>

      <Section variant="feature" aria-labelledby="ask-heading">
        <Container size="narrow">
          <SectionHeader heading={<span id="ask-heading">{c.askHeading}</span>} />
          <ContentCard>
            <div className="space-y-3">
              {c.askPoints.map((point) => (
                <CheckItem key={point}>{point}</CheckItem>
              ))}
            </div>
          </ContentCard>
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
              source={GA_SOURCE}
            />
          </div>
          <p className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
            <Link
              href={AR_CUSTOM_SYSTEMS_PATH}
              className="text-primary underline underline-offset-4"
            >
              {c.relatedCustom}
            </Link>
            <Link
              href={AR_ATELIER_SYSTEM_PATH}
              className="text-primary underline underline-offset-4"
            >
              {c.relatedAtelier}
            </Link>
          </p>
        </Container>
      </Section>
    </main>
  );
}
