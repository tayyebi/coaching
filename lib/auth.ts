import NextAuth, { type DefaultSession } from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import Nodemailer from "next-auth/providers/nodemailer";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/password";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
      /** Set when the user is a coach; the id of their CoachProfile. */
      coachProfileId: string | null;
      /** Set when the user is a client; the id of their ClientProfile. */
      clientProfileId: string | null;
    } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    role: Role;
    coachProfileId: string | null;
    clientProfileId: string | null;
  }
}

const isDev = process.env.NODE_ENV !== "production";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  // JWT rather than database sessions, because the credentials provider only ever issues a
  // JWT cookie — under `strategy: "database"` it sets a cookie that `auth()` then fails to
  // resolve, and sign-in silently does nothing.
  //
  // The property database sessions bought us — a role change or a disabled account taking
  // effect at once — is preserved by the `jwt` callback below, which re-reads the user on
  // every request instead of trusting what was baked into the token at sign-in.
  session: { strategy: "jwt" },
  pages: { signIn: "/signin", error: "/signin", verifyRequest: "/signin/check-email" },
  trustHost: true,

  providers: [
    Nodemailer({
      // The provider refuses to construct without a `server`, even though the custom
      // `sendVerificationRequest` below never reads it when EMAIL_SERVER is unset — it
      // short-circuits to the console first. Hence the unreachable placeholder.
      server: process.env.EMAIL_SERVER || "smtp://localhost:25",
      from: process.env.EMAIL_FROM ?? "no-reply@localhost",
      // With no SMTP server configured the link goes to the server console, so magic-link
      // sign-in is usable in development without standing up a mail service.
      async sendVerificationRequest({ identifier, url, provider }) {
        if (!process.env.EMAIL_SERVER) {
          console.log(`\n  لینک ورود برای ${identifier}:\n  ${url}\n`);
          return;
        }

        const { createTransport } = await import("nodemailer");
        const transport = createTransport(provider.server);
        await transport.sendMail({
          to: identifier,
          from: provider.from,
          subject: "لینک ورود به مرکز کوچینگ",
          text: `برای ورود روی این نشانی بروید:\n${url}\n`,
          html: `<div dir="rtl" style="font-family:Tahoma,sans-serif;line-height:2">
            <p>برای ورود به مرکز کوچینگ روی دکمه زیر بزنید:</p>
            <p><a href="${url}" style="background:#0f766e;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none">ورود</a></p>
            <p style="color:#666;font-size:13px">اگر این درخواست از سوی شما نبوده، این ایمیل را نادیده بگیرید.</p>
          </div>`,
        });
      },
    }),

    /**
     * Password sign-in, for accounts that have one. Most users never will: `passwordHash`
     * is null unless it was set deliberately, and a null hash falls through to `null` here
     * rather than to a comparison that could succeed.
     */
    Credentials({
      credentials: {
        email: { label: "ایمیل", type: "email" },
        password: { label: "گذرواژه", type: "password" },
      },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "")
          .trim()
          .toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        const user = await prisma.user.findUnique({
          where: { email },
          select: { id: true, email: true, name: true, image: true, passwordHash: true, status: true },
        });
        // Every failure returns the same null, so the response cannot be used to tell an
        // unknown email from a known one with the wrong password.
        if (!user?.passwordHash || user.status === "DISABLED") return null;
        if (!(await verifyPassword(password, user.passwordHash))) return null;

        return { id: user.id, email: user.email, name: user.name, image: user.image };
      },
    }),

    ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
      ? [
          Google({
            clientId: process.env.AUTH_GOOGLE_ID,
            clientSecret: process.env.AUTH_GOOGLE_SECRET,
            // Safe here *because* sign-in is invite-only and the invite is keyed by email:
            // a Google login only ever attaches to an account the practice already created.
            allowDangerousEmailAccountLinking: true,
          }),
        ]
      : []),
  ],

  callbacks: {
    /**
     * The gate. This is a coach-and-client portal, not a public product — an email with no
     * existing account and no live invite gets nothing, including no magic-link email.
     */
    async signIn({ user }) {
      const email = user.email?.toLowerCase();
      if (!email) return false;

      const existing = await prisma.user.findUnique({
        where: { email },
        select: { status: true },
      });
      if (existing) return existing.status !== "DISABLED";

      const invite = await prisma.invite.findFirst({
        where: { email, acceptedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
      });

      return invite ? true : "/signin?error=not-invited";
    },

    /**
     * The freshness guarantee. Runs on every request that reads the session, so a role
     * change, a new profile or a DISABLED status takes effect on the next page load rather
     * than whenever the token happens to be reissued.
     *
     * Returning null clears the session cookie — that is how a disabled account is put out.
     */
    async jwt({ token }) {
      if (!token.sub) return token;

      const record = await prisma.user.findUnique({
        where: { id: token.sub },
        select: {
          role: true,
          status: true,
          coachProfile: { select: { id: true } },
          clientProfile: { select: { id: true } },
        },
      });

      // Deleted or disabled between requests: drop the session rather than carry it.
      if (!record || record.status === "DISABLED") return null;

      token.role = record.role;
      token.coachProfileId = record.coachProfile?.id ?? null;
      token.clientProfileId = record.clientProfile?.id ?? null;
      return token;
    },

    /**
     * Copies the token fields onto the session so page-level guards never have to re-query,
     * and `lib/authz` has everything it needs from one argument.
     */
    async session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      session.user.role = token.role ?? "CLIENT";
      session.user.coachProfileId = token.coachProfileId ?? null;
      session.user.clientProfileId = token.clientProfileId ?? null;
      return session;
    },
  },

  events: {
    /**
     * A first sign-in redeems the invite: it decides the role and creates the matching
     * profile row. Without this a newly created user would land with the schema's default
     * CLIENT role and no profile, and nothing in the app would work for them.
     */
    async createUser({ user }) {
      const email = user.email?.toLowerCase();
      if (!email || !user.id) return;

      const invite = await prisma.invite.findFirst({
        where: { email, acceptedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
      });

      const role: Role = invite?.role ?? "CLIENT";

      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id! },
          data: { role, status: "ACTIVE" },
        });

        if (role === "COACH" || role === "OWNER") {
          await tx.coachProfile.create({ data: { userId: user.id! } });
        } else {
          await tx.clientProfile.create({ data: { userId: user.id! } });
        }

        if (invite) {
          await tx.invite.update({
            where: { id: invite.id },
            data: { acceptedAt: new Date() },
          });
        }
      });
    },
  },

  debug: isDev && process.env.AUTH_DEBUG === "true",
});
