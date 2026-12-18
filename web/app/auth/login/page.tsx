import { AuthExperience } from "@/components/auth/experience/auth-experience";

export default function LoginPage({
  searchParams,
}: {
  searchParams?: { next?: string; email?: string };
}) {
  return <AuthExperience initialMode="login" nextUrl={searchParams?.next} initialEmail={searchParams?.email} />;
}
