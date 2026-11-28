import {
  ArrowRightIcon,
  CalendarCheckIcon,
  ChevronDownIcon,
  ClipboardListIcon,
  HeadsetIcon,
  RocketIcon,
  ShieldCheckIcon,
  UserCheckIcon,
  UsersIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LinkButton } from "@/components/general/link-button";
import { RelatedContentSection } from "@/components/general/related-content";
import {
  CardHeading,
  CheckItem,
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
import { getT } from "@/features/core/i18n/server";
import { resolveRelatedCaseStudies } from "@/features/public-catalog/lib/related-content";
import { getPublicChatSettings } from "@/features/system/settings/server/public-settings";
import { api } from "@/integrations/trpc/server";
import { breadcrumbJsonLd, canonicalUrl, serializeJsonLd } from "@/lib/json-ld";
import {
  AR_CUSTOM_SYSTEMS_PATH,
  EN_CUSTOM_SYSTEMS_PATH,
} from "@/lib/locale-twins";
import { BUSINESS_WHATSAPP_NUMBER, generateWhatsAppUrl } from "@/lib/phone";
import { buildMetadata, customSystemsLanguages, ORG_REF } from "@/lib/seo";
import { WhatsAppCta } from "./_components/whatsapp-cta";

const ATELIER_SLUG = "atelier-alaa-el-kasry";
const PROOF_CASE_STUDIES = [ATELIER_SLUG, "megz-courses", "arabian-foods"];
const CONTACT_HREF = "/contact?source=ar-custom-systems";
const FAQ_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/**
 * SEO Phase 5H: the one indexable Arabic page. Unlike the rest of the app's
 * Arabic, this URL is self-canonical, carries an hreflang pair with
 * `/services/custom-software-development`, and renders Arabic regardless of the
 * visitor's locale cookie (`src/proxy.ts` pins it).
 */
export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  const base = buildMetadata({
    title: t("publicPages.customSystems.metaTitle"),
    description: t("publicPages.customSystems.metaDescription"),
    path: AR_CUSTOM_SYSTEMS_PATH,
  });
  return {
    ...base,
    alternates: {
      ...base.alternates,
      languages: customSystemsLanguages(),
    },
    openGraph: { ...base.openGraph, locale: "ar_EG" },
  };
}

export default async function CustomSystemsPage() {
  const { t } = await getT();
  const caller = await api();
  const { whatsappNumber } = await getPublicChatSettings();
  // Keys are built from numbered templates, so look them up untyped.
  const s = t as unknown as (key: string) => string;
  const k = (key: string) => s(`publicPages.customSystems.${key}`);

  const caseStudies = await resolveRelatedCaseStudies(
    caller,
    PROOF_CASE_STUDIES,
    "ar/custom-systems",
  );
  const atelier = caseStudies.find((c) => c.href === `/work/${ATELIER_SLUG}`);
  const otherCaseStudies = caseStudies.filter((c) => c !== atelier);

  const whatsappHref = generateWhatsAppUrl(
    whatsappNumber ?? BUSINESS_WHATSAPP_NUMBER,
    k("whatsappMessage"),
  );

  const faqs = FAQ_NUMBERS.map((n) => ({
    question: k(`faq${n}Q`),
    answer: k(`faq${n}A`),
  }));

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: k("breadcrumbName"),
      description: k("metaDescription"),
      serviceType: k("serviceType"),
      url: canonicalUrl(AR_CUSTOM_SYSTEMS_PATH),
      inLanguage: "ar",
      provider: ORG_REF,
      areaServed: "EG",
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      inLanguage: "ar",
      mainEntity: faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
    breadcrumbJsonLd([
      { name: k("breadcrumbHome"), path: "/" },
      { name: k("breadcrumbName"), path: AR_CUSTOM_SYSTEMS_PATH },
    ]),
  ];

  const whatItems = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => k(`what${n}`));
  const howSteps = [
    { Icon: CalendarCheckIcon, n: 1 },
    { Icon: ClipboardListIcon, n: 2 },
    { Icon: RocketIcon, n: 3 },
    { Icon: HeadsetIcon, n: 4 },
  ];
  const proofStats = [1, 2, 3, 4, 5].map((n) => ({
    value: k(`proofStat${n}Value`),
    label: k(`proofStat${n}Label`),
  }));
  const partnerPoints = [
    { Icon: UserCheckIcon, n: 1 },
    { Icon: ShieldCheckIcon, n: 2 },
    { Icon: UsersIcon, n: 3 },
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
            {k("heroEyebrow")}
          </p>
          <PageHeading className="text-balance leading-tight">
            {k("heroHeading")}
          </PageHeading>
          <ProseText size="lg" className="mt-4 max-w-2xl text-pretty">
            {k("heroLead")}
          </ProseText>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <LinkButton
              href={CONTACT_HREF}
              size="lg"
              className="h-12 w-full px-8 text-base sm:w-auto"
            >
              {k("ctaCall")}
              <ArrowRightIcon
                aria-hidden
                className="ms-2 size-4 rtl:-scale-x-100"
              />
            </LinkButton>
            <WhatsAppCta href={whatsappHref} label={k("ctaWhatsApp")} />
          </div>
          <ProseText size="sm" className="mt-3">
            {k("heroNote")}
          </ProseText>
        </Container>
      </HeroContainer>

      <Section variant="feature" aria-labelledby="what-heading">
        <Container>
          <SectionHeader
            heading={<span id="what-heading">{k("whatHeading")}</span>}
            subheading={k("whatSubheading")}
          />
          <Grid cols={2} gap="compact">
            {whatItems.map((item) => (
              <ContentCard key={item}>
                <CheckItem>{item}</CheckItem>
              </ContentCard>
            ))}
          </Grid>
        </Container>
      </Section>

      <Section variant="alternate" aria-labelledby="how-heading">
        <Container>
          <SectionHeader
            heading={<span id="how-heading">{k("howHeading")}</span>}
            subheading={k("howSubheading")}
          />
          <Grid cols={2}>
            {howSteps.map(({ Icon, n }) => (
              <ContentCard key={n} className="group">
                <IconBox icon={Icon} size="sm" className="mb-4" />
                <CardHeading className="mb-2">{k(`how${n}Title`)}</CardHeading>
                <ProseText size="sm">{k(`how${n}Description`)}</ProseText>
              </ContentCard>
            ))}
          </Grid>
        </Container>
      </Section>

      <Section variant="feature" aria-labelledby="proof-heading">
        <Container>
          <SectionHeader
            heading={<span id="proof-heading">{k("proofHeading")}</span>}
            subheading={k("proofDescription")}
          />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
            {proofStats.map((stat) => (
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
          <ProseText size="sm" className="mt-4 text-center">
            {k("proofFootnote")}
          </ProseText>
          {atelier && (
            <div className="mt-8 text-center">
              <LinkButton href={atelier.href} variant="outline" size="lg">
                {k("proofCta")}
                <ArrowRightIcon
                  aria-hidden
                  className="ms-2 size-4 rtl:-scale-x-100"
                />
              </LinkButton>
            </div>
          )}
        </Container>
      </Section>

      <RelatedContentSection
        variant="alternate"
        heading={k("proofMoreHeading")}
        subheading={k("proofMoreSubheading")}
        items={otherCaseStudies}
        linkLabel={k("proofCta")}
      />

      <Section variant="feature" aria-labelledby="cost-heading">
        <Container size="narrow">
          <SectionHeader
            heading={<span id="cost-heading">{k("costHeading")}</span>}
            subheading={k("costLead")}
          />
          <ContentCard>
            <CardHeading className="mb-4">{k("costDependsHeading")}</CardHeading>
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((n) => (
                <CheckItem key={n}>{k(`costDepends${n}`)}</CheckItem>
              ))}
            </div>
            <ProseText size="sm" className="mt-6">
              {k("costClosing")}
            </ProseText>
            <div className="mt-5">
              <LinkButton
                href={CONTACT_HREF}
                size="lg"
                className="w-full sm:w-auto"
              >
                {k("ctaCall")}
              </LinkButton>
            </div>
          </ContentCard>
        </Container>
      </Section>

      <Section variant="alternate" aria-labelledby="partner-heading">
        <Container>
          <SectionHeader
            heading={<span id="partner-heading">{k("partnerHeading")}</span>}
            subheading={k("partnerSubheading")}
          />
          <Grid cols={3}>
            {partnerPoints.map(({ Icon, n }) => (
              <ContentCard key={n} className="group">
                <IconBox icon={Icon} size="sm" className="mb-4" />
                <CardHeading className="mb-2">
                  {k(`partner${n}Title`)}
                </CardHeading>
                <ProseText size="sm">{k(`partner${n}Description`)}</ProseText>
              </ContentCard>
            ))}
          </Grid>
        </Container>
      </Section>

      <Section variant="feature" aria-labelledby="faq-heading">
        <Container size="narrow">
          <SectionHeader
            heading={<span id="faq-heading">{k("faqHeading")}</span>}
          />
          <div className="space-y-3">
            {faqs.map((faq) => (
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
        </Container>
      </Section>

      <Section variant="cta">
        <Container size="narrow" className="text-center">
          <SectionHeader
            heading={k("finalHeading")}
            subheading={k("finalSubheading")}
          />
          <div className="flex flex-col justify-center gap-3 sm:flex-row">
            <LinkButton
              href={CONTACT_HREF}
              size="lg"
              className="h-12 w-full px-8 text-base sm:w-auto"
            >
              {k("ctaCall")}
            </LinkButton>
            <WhatsAppCta href={whatsappHref} label={k("ctaWhatsApp")} />
          </div>
          <p className="mt-8 text-sm">
            <Link
              href={EN_CUSTOM_SYSTEMS_PATH}
              hrefLang="en"
              lang="en"
              dir="ltr"
              className="text-primary underline underline-offset-4"
            >
              {k("englishVersion")}
            </Link>
          </p>
        </Container>
      </Section>
    </main>
  );
}
