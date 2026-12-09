import { SignInForm } from "./SignInForm";

export const dynamic = "force-dynamic";

export default function SignInPage() {
  const demoPassword = process.env.DEMO_USER_PASSWORD ?? "";
  return <SignInForm demoPassword={demoPassword} />;
}
