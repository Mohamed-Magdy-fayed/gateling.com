"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
  useTransition,
} from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Swap, SwapOff, SwapOn } from "@/components/ui/swap";
import { mainTranslations } from "@/features/core/i18n/global";
import { setLocaleCookie } from "@/features/core/i18n/server";
import { localeTwinPath } from "@/lib/locale-twins";
import { cn } from "@/lib/utils";
import { createI18n, type LanguageMessages, LOCALE_COOKIE_NAME } from "./lib";

const TranslationContext = createContext({
  locale: "en",
  dir: "ltr" as "rtl" | "ltr",
  setLocale: (_: string) => { },
  fallbackLocale: "en",
});

export function TranslationProvider({
  defaultLocale = navigator.language,
  fallbackLocale = "en",
  children,
}: {
  fallbackLocale?: string;
  defaultLocale?: string;
  children: ReactNode;
}) {
  const [locale, setLocale] = useState(defaultLocale);
  const dir = useMemo(() => (locale === "ar" ? "rtl" : "ltr"), [locale]);

  return (
    <TranslationContext.Provider
      value={{ locale, setLocale, fallbackLocale, dir }}
    >
      {children}
    </TranslationContext.Provider>
  );
}

export function useTranslation<
  const T extends Record<string, LanguageMessages>,
>(translations?: T) {
  const router = useRouter();
  const context = useContext(TranslationContext);
  if (!context) {
    throw new Error("useTranslation must be used within a LocaleProvider");
  }

  const { t } = useMemo(
    () =>
      createI18n(
        translations || mainTranslations,
        context.locale,
        context.fallbackLocale,
      ),
    [translations, context.locale, context.fallbackLocale],
  );

  const [isPending, startTransition] = useTransition();

  const pathname = usePathname();

  const setLocale = (newLocale: string) => {
    // The Arabic/English custom-systems pair are separate URLs: switching
    // language navigates to the twin instead of refreshing in place (the proxy
    // pins the Arabic URL to Arabic, so a refresh there would do nothing).
    const twin =
      newLocale === "ar" || newLocale === "en"
        ? localeTwinPath(pathname, newLocale)
        : null;
    const newDir = newLocale === "ar" ? "rtl" : "ltr";
    document.dir = newDir;
    document.documentElement.setAttribute("dir", newDir);
    context.setLocale(newLocale);
    document.cookie = `${LOCALE_COOKIE_NAME}=${encodeURIComponent(newLocale)}; path=/; samesite=lax`;

    startTransition(() => {
      void setLocaleCookie(newLocale).then(() => {
        if (twin) router.push(twin);
        else router.refresh();
      });
    });
  };

  return {
    isPending,
    locale: context.locale,
    dir: context.dir,
    setLocale,
    t,
  };
}

export function LanguageToggle({
  className,
  ...props
}: ComponentProps<typeof Button>) {
  const { locale, setLocale } = useTranslation();

  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(
        "cursor-pointer hover:bg-accent! hover:text-accent-foreground! transition-all duration-300",
        className,
      )}
      onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
      {...props}
    >
      <Swap mode="rtl" animation="flip">
        <SwapOn>EN</SwapOn>
        <SwapOff>AR</SwapOff>
      </Swap>
    </Button>
  );
}
