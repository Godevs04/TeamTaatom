import GoogleCallbackClient from "./google-callback-client";

export default function GoogleCallbackPage({ searchParams }: { searchParams?: { next?: string } }) {
  return <GoogleCallbackClient nextUrl={searchParams?.next} />;
}
