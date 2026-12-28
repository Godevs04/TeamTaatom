import { createMetadata } from "@/lib/seo";

export const metadata = createMetadata({
  title: "Contact Taatom Support",
  description: "Contact Taatom for help with your account, partnerships, privacy requests, or safety reports. Send our support team a message and expect a reply in 1–3 days.",
  path: "/contact",
});

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
