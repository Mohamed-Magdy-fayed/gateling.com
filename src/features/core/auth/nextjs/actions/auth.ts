"use server";

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { db } from "@/drizzle";
import {
  type OAuthProvider,
  type User,
  UserCredentialsTable,
  UsersTable,
} from "@/drizzle/schema";
import { getOAuthClient } from "@/features/core/auth/core";
import { authError, normalizeEmail } from "@/features/core/auth/core/helpers";
import {
  comparePasswords,
  generateSalt,
  hashPassword,
  needsRehash,
  verifyDummyPassword,
} from "@/features/core/auth/core/passwordHasher";
import {
  createUserSession,
  removeUserFromSession,
} from "@/features/core/auth/core/session";
import { validateInput } from "@/features/core/auth/nextjs/actions/helpers";
import { getCurrentUser } from "@/features/core/auth/nextjs/currentUser";
import {
  getPostAuthRedirect,
  isSafeReturnTo,
} from "@/features/core/auth/nextjs/lib/post-auth-redirect";
import { signInSchema, signUpSchema } from "@/features/core/auth/schemas";
import type {
  AuthState,
  PartialUser,
  TypedResponse,
} from "@/features/core/auth/types";
import { botGuardFieldsSchema } from "@/features/core/bot-guard/lib/rules";
import {
  BOT_GUARD_MESSAGE_KEYS,
  checkHumanSubmission,
} from "@/features/core/bot-guard/server/guard";
import { getT } from "@/features/core/i18n/server";

export async function signInAction(
  rawInput: unknown,
  returnTo?: string,
): Promise<TypedResponse<{ user: PartialUser }>> {
  const { t } = await getT();
  const { password, email } = await validateInput(signInSchema, rawInput);

  const normalizedEmail = normalizeEmail(email);
  let signedInUser: PartialUser | null = null;

  try {
    const user = await db.query.UsersTable.findFirst({
      columns: {
        id: true,
        role: true,
        email: true,
        name: true,
        emailVerifiedAt: true,
      },
      where: eq(UsersTable.email, normalizedEmail),
      with: {
        credentials: { columns: { passwordHash: true, passwordSalt: true } },
      },
    });

    if (
      !user ||
      !user.credentials?.passwordHash ||
      !user.credentials?.passwordSalt
    ) {
      // Same hashing cost as a wrong password, so timing does not reveal
      // whether the email has an account.
      await verifyDummyPassword(password);
      return {
        isError: true,
        message: t("authTranslations.error.credentials"),
      };
    }

    const isValid = await comparePasswords({
      password,
      hashedPassword: user.credentials.passwordHash,
      salt: user.credentials.passwordSalt,
    });

    if (!isValid) {
      return {
        isError: true,
        message: t("authTranslations.error.credentials"),
      };
    }

    if (needsRehash(user.credentials.passwordHash)) {
      await upgradePasswordHash(user.id, password);
    }

    await createUserSession({ user, hasPassword: true }, await cookies());
    signedInUser = user;
  } catch (error) {
    return authError(error);
  }

  if (!signedInUser) {
    return {
      isError: true,
      message: t("authTranslations.error.credentials"),
    };
  }

  redirect(getPostAuthRedirect(signedInUser, returnTo));
}

export async function signUpAction(
  rawData: unknown,
  returnTo?: string,
): Promise<TypedResponse<{ user: Pick<User, "id" | "name" | "role"> }>> {
  const { t } = await getT();
  const { email, name, password, phone } = await validateInput(
    signUpSchema,
    rawData,
  );

  // Every self-signup before this check was a bot or a test run; see
  // `features/core/bot-guard`.
  const guard = botGuardFieldsSchema.safeParse(rawData);
  const human = await checkHumanSubmission(
    "signup",
    guard.success ? guard.data : {},
  );
  if (!human.ok) {
    // Returned, not thrown: Next.js replaces thrown server-action messages
    // with a generic error in production builds.
    return { isError: true, message: t(BOT_GUARD_MESSAGE_KEYS[human.reason]) };
  }

  const normalizedEmail = normalizeEmail(email);

  const result: TypedResponse<{ user: Pick<User, "id" | "name" | "role"> }> =
    await db.transaction(async (trx) => {
      const existing = await trx.query.UsersTable.findFirst({
        columns: { id: true },
        where: eq(UsersTable.email, normalizedEmail),
      });

      if (existing) {
        throw new Error(t("authTranslations.signUp.error.duplicate"));
      }

      const salt = generateSalt();
      const passwordHash = await hashPassword(password);

      const [user] = await trx
        .insert(UsersTable)
        .values({
          name,
          email: normalizedEmail,
          phone,
          role: "customer",
          createdBy: "self-signup",
        })
        .returning({
          id: UsersTable.id,
          name: UsersTable.name,
          role: UsersTable.role,
          email: UsersTable.email,
          emailVerifiedAt: UsersTable.emailVerifiedAt,
        });

      if (!user) {
        throw new Error(t("authTranslations.signUp.error.generic"));
      }

      await trx.insert(UserCredentialsTable).values({
        userId: user.id,
        passwordHash,
        passwordSalt: salt,
      });

      return { isError: false, user };
    });

  await createUserSession(result.user, await cookies());
  redirect(getPostAuthRedirect(result.user, returnTo));
}

const OAUTH_RETURN_TO_COOKIE = "oAuthReturnTo";

export async function oAuthSignIn(provider: OAuthProvider, returnTo?: string) {
  const cookieStore = await cookies();

  if (isSafeReturnTo(returnTo)) {
    cookieStore.set(OAUTH_RETURN_TO_COOKIE, returnTo, {
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 10,
      path: "/",
    });
  }

  const oAuthClient = getOAuthClient(provider);
  redirect(oAuthClient.createAuthUrl(cookieStore));
}

export async function signOutAction(): Promise<TypedResponse<void>> {
  const cookieStore = await cookies();
  await removeUserFromSession(cookieStore);
  redirect("/sign-in");
}

export async function getAuth(): Promise<AuthState> {
  const user = await getCurrentUser({ withFullUser: true });
  if (!user) return { isAuthenticated: false, session: null };

  const userCredentials = await db.query.UserCredentialsTable.findFirst({
    where: eq(UserCredentialsTable.userId, user.id),
    columns: { expiresAt: true },
  });

  return {
    isAuthenticated: true,
    session: {
      user,
      hasPassword: !!(
        userCredentials &&
        (!userCredentials.expiresAt || userCredentials.expiresAt > new Date())
      ),
    },
  };
}

/**
 * Re-hashes a legacy scrypt password with argon2id after a successful
 * sign-in. A failure here must not block the sign-in; the next one retries.
 */
async function upgradePasswordHash(userId: string, password: string) {
  try {
    await db
      .update(UserCredentialsTable)
      .set({
        passwordHash: await hashPassword(password),
        passwordSalt: generateSalt(),
      })
      .where(eq(UserCredentialsTable.userId, userId));
  } catch (error) {
    console.error("Failed to upgrade password hash", error);
  }
}
