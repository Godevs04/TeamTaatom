import { AuthExperience } from "@/components/auth/experience/auth-experience";

export default function RegisterPage({
  searchParams,
}: {
  searchParams?: { next?: string };
}) {
  return <AuthExperience initialMode="signup" nextUrl={searchParams?.next} />;
}
