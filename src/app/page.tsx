import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { SignOutActionButton } from "@/components/SignOutActionButton";
import {
  REFRESH_COOKIE_NAME,
  resolveServerSession,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function RootRedirectPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const refreshToken = cookieStore.get(REFRESH_COOKIE_NAME)?.value;

  const session = await resolveServerSession(accessToken, refreshToken);

  if (session.status === "unauthenticated") {
    redirect("/sign-in");
  }

  if (session.status === "authenticated") {
    redirect(session.profile.role === "manager" ? "/manager" : "/employee");
  }

  if (session.status === "unknown_role") {
    return (
      <>
        <AppHeader />
        <main className="page-shell">
          <section className="panel banner error" role="alert">
            <h1>Account access unavailable</h1>
            <p>
              Your session is active, but this account does not have a recognized
              workspace role.
            </p>
            <div className="actions-row">
              <SignOutActionButton />
            </div>
          </section>
        </main>
      </>
    );
  }

  return (
    <>
      <AppHeader />
      <main className="page-shell">
        <section className="panel banner error" role="alert">
          <h1>Unable to verify session</h1>
          <p>
            The authentication service could not be reached right now. Try again
            or sign in again.
          </p>
          <div className="actions-row">
            <Link href="/sign-in" className="btn btn-secondary">
              Go to sign in
            </Link>
          </div>
        </section>
      </main>
    </>
  );
}
