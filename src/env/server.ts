import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

export const env = createEnv({
  server: {
    DATABASE_URL: z.string().min(1).optional(),
    DB_PASSWORD: z.string().min(1).optional(),
    DB_USER: z.string().min(1).optional(),
    DB_NAME: z.string().min(1).optional(),
    DB_HOST: z.string().min(1).optional(),
    DB_PORT: z.string().min(1).optional(),

    BASE_URL: z.url(),
    REDIS_URL: z.string().min(1),
    REDIS_TOKEN: z.string().min(1),

    OAUTH_REDIRECT_URL_BASE: z.url(),
    JWT_SECRET_KEY: z.string().min(32),
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),

    INNGEST_SIGNING_KEY: z.string().min(1).optional(),
    INNGEST_EVENT_KEY: z.string().min(1).optional(),

    FIREBASE_PROJECT_ID: z.string().min(1),
    FIREBASE_CLIENT_EMAIL: z.string().min(1),
    FIREBASE_PRIVATE_KEY: z.string().min(1),
    FIREBASE_STORAGE_BUCKET: z.string().min(1),

    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: z.coerce.number().int().positive().optional(),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASSWORD: z.string().min(1).optional(),
    SMTP_SECURE: z.enum(["true", "false"]).optional(),
    SMTP_FROM_EMAIL: z.email().optional(),
    SMTP_FROM_NAME: z.string().min(1).optional(),

    // Cloudflare Turnstile secret. Optional locally (the bot guard skips the
    // token check without it); required on the production deployment below.
    TURNSTILE_SECRET_KEY: z.string().min(1).optional(),

    // Meta (WhatsApp / Messenger / Instagram) webhooks. Unset, the endpoint
    // answers 503 and Meta keeps retrying. APP_SECRET is the Meta app's
    // secret (App settings → Basic); VERIFY_TOKEN is any string you choose
    // and paste into the webhook form.
    META_APP_SECRET: z.string().min(1).optional(),
    META_WEBHOOK_VERIFY_TOKEN: z.string().min(16).optional(),

    // WhatsApp Cloud API sending (admin inbox replies). The token is a
    // system-user token with whatsapp_business_messaging; the phone number id
    // is the Cloud API id of the Gateling number, not the number itself.
    WHATSAPP_ACCESS_TOKEN: z.string().min(1).optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().min(1).optional(),

    // Hermes (the owner's personal agent). WhatsApp messages from the owner's
    // own number (OWNER_WHATSAPP_NUMBER) are forwarded here, re-signed, and
    // never reach the customer agent (ADR-0013); with the agent switched off
    // for WhatsApp (setting 00026), every AI-owned delivery is forwarded as
    // before. The token guards `/api/inbox/ai-outbound`, where Hermes reports
    // its WhatsApp replies; the site chat no longer calls Hermes.
    HERMES_WEBHOOK_URL: z.url().optional(),
    HERMES_WEB_CHAT_TOKEN: z.string().min(1).optional(),
    // The owner's own WhatsApp number (international, e.g. 201xxxxxxxxx).
    // Routes their messages to Hermes and receives booking alerts. Unset, no
    // sender is treated as the owner, no WhatsApp alert is sent, and the
    // customer agent stays off on WhatsApp (everything goes to Hermes).
    // A local number ("01xxxxxxxxx") is refused: it never matches a wa_id.
    OWNER_WHATSAPP_NUMBER: z
      .string()
      .regex(
        /^(\+|00)?[1-9][\d\s-]{9,19}$/,
        "International format, e.g. 201xxxxxxxxx or +20 1xx xxx xxxx.",
      )
      .optional(),

    // The in-app customer agent (features/system/agent, ADR-0013). Unset, it
    // answers with its fixed fallback reply. The model defaults to
    // the free nvidia/nemotron-3-ultra-550b-a55b:free (fallback: nemotron-3.5-super-vl:free); non-free ids are refused.
    OPENROUTER_API_KEY: z.string().min(1).optional(),
    OPENROUTER_MODEL: z.string().min(1).optional(),
    // Optional paid last step (ADR-0013 addendum 2026-12-15), tried once only
    // when every free model failed, e.g. at the free daily cap. Unset = free
    // only. Spends OpenRouter credit, so set it only with the owner's yes.
    OPENROUTER_PAID_FALLBACK_MODEL: z.string().min(1).optional(),
    // Optional agent tower (tools/agent-tower): an OpenAI-compatible API on the
    // owner's PC that adds access, filtering, PII masking, cache, routing, RAG,
    // tools, traces and evals in front of the same free models. Unset = off.
    // When it fails or is unreachable, the agent falls back to OpenRouter.
    AGENT_TOWER_URL: z.url().optional(),
    AGENT_TOWER_KEY: z.string().min(1).optional(),
    // Admin key of the same tower, used only by the AI monitor page (/ai-monitor)
    // to read the tower's /monitor/api. Unset = the page says it is not set up.
    AGENT_TOWER_ADMIN_KEY: z.string().min(1).optional(),

    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
  },
  createFinalSchema: (env) => {
    return z
      .object(env)
      .superRefine((val, ctx) => {
        const hasDatabaseUrl = Boolean(val.DATABASE_URL);
        const hasSplitDatabaseConfig = Boolean(
          val.DB_HOST &&
            val.DB_NAME &&
            val.DB_PASSWORD &&
            val.DB_PORT &&
            val.DB_USER,
        );

        // The Inngest serve endpoint accepts unsigned invocations without a
        // signing key — on the production deployment that would let anyone
        // run any job (including the Meetings webhook handler) with an
        // arbitrary payload. Keyed on VERCEL_ENV, not NODE_ENV: a local
        // `next build` is production mode without production secrets.
        if (
          process.env.VERCEL_ENV === "production" &&
          !(val.INNGEST_SIGNING_KEY && val.INNGEST_EVENT_KEY)
        ) {
          ctx.addIssue({
            code: "custom",
            message:
              "INNGEST_SIGNING_KEY and INNGEST_EVENT_KEY are required in production.",
            path: ["INNGEST_SIGNING_KEY"],
          });
        }

        // Without both keys the sign-up, contact and newsletter forms fall
        // back to honeypot + rate limit only — the state that let ~75 bot
        // accounts through. Required on every Vercel deployment, previews
        // included: a public preview URL is a sign-up form too, and it may
        // share the production database.
        const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
        if (
          process.env.VERCEL_ENV &&
          !(val.TURNSTILE_SECRET_KEY && turnstileSiteKey)
        ) {
          ctx.addIssue({
            code: "custom",
            message:
              "TURNSTILE_SECRET_KEY and NEXT_PUBLIC_TURNSTILE_SITE_KEY are required on Vercel deployments.",
            path: ["TURNSTILE_SECRET_KEY"],
          });
        }
        // Cloudflare's published test keys pass every request.
        if (
          process.env.VERCEL_ENV === "production" &&
          [val.TURNSTILE_SECRET_KEY, turnstileSiteKey].some(
            (key) => key && /^[123]x0{10,}/.test(key),
          )
        ) {
          ctx.addIssue({
            code: "custom",
            message:
              "Cloudflare Turnstile test keys must not be used in production.",
            path: ["TURNSTILE_SECRET_KEY"],
          });
        }

        if (!hasDatabaseUrl && !hasSplitDatabaseConfig) {
          console.log(hasDatabaseUrl, hasSplitDatabaseConfig);
          ctx.addIssue({
            code: "custom",
            message:
              "Provide either DATABASE_URL or the full DB_HOST/DB_NAME/DB_PASSWORD/DB_PORT/DB_USER configuration.",
            path: ["DATABASE_URL"],
          });
        }
      })
      .transform((val) => {
        const {
          DATABASE_URL,
          DB_HOST,
          DB_NAME,
          DB_PASSWORD,
          DB_PORT,
          DB_USER,
          ...rest
        } = val;

        return {
          ...rest,
          DATABASE_URL:
            DATABASE_URL ??
            `postgres://${DB_USER}:${DB_PASSWORD}@${DB_HOST}${DB_PORT}/${DB_NAME}`,
        };
      });
  },
  experimental__runtimeEnv: process.env,
  emptyStringAsUndefined: true,
});
