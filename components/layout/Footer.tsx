"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import NewsletterForm from "@/components/newsletter/NewsletterForm";
import { cn } from "@/utils/cn";

/* ─── Social icons ──────────────────────────────────── */
/* Only the accounts the club actually runs. The list previously carried
   an X, a LinkedIn and a YouTube entry at invented handles
   (@ekoclubphilly and the like); a social icon that leads to "this
   account doesn't exist" is worse than no icon, so they are gone until
   the club supplies real URLs. The club's YouTube channel does exist but
   no link was provided with it.

   The TikTok URL is the club's own, with the share-sheet tracking
   parameters (?_r=&_t=) stripped: those identify the share, not the
   profile, and expire. */
const SOCIAL_LINKS = [
  {
    label: "Facebook",
    href: "https://www.facebook.com/profile.php?id=100069800251328",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
      </svg>
    ),
  },
  {
    label: "Instagram",
    href: "https://www.instagram.com/ekoclubphiladelphia/",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
        <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z" />
      </svg>
    ),
  },
  {
    label: "TikTok",
    href: "https://www.tiktok.com/@ekoclubofphiladelphia",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
        <path d="M16.6 5.82a4.28 4.28 0 01-1.1-2.82h-3.2v12.1a2.6 2.6 0 11-1.85-2.49V9.3a5.73 5.73 0 00-.75-.05 5.76 5.76 0 105.76 5.76V8.9a7.4 7.4 0 004.34 1.39V7.08a4.3 4.3 0 01-3.2-1.26z" />
      </svg>
    ),
  },
] as const;

/* ─── Footer link groups ────────────────────────────── */
const QUICK_LINKS = [
  { href: "/about", label: "About Us" },
  { href: "/programs", label: "Programs" },
  { href: "/projects", label: "Our Projects" },
  { href: "/events", label: "Events" },
  { href: "/donate", label: "Donate" },
  { href: "/membership/apply", label: "Apply Now" },
];

const COMMUNITY_LINKS = [

  { href: "/news", label: "Blog & News" },
  { href: "/gallery", label: "Gallery" },
];

const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Use" },
  { href: "/cookies", label: "Cookie Policy" },
  { href: "/accessibility", label: "Accessibility" },
];

/* ─── FooterLink ────────────────────────────────────── */
function FooterLink({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  const isActive = href === "/" ? pathname === "/" : pathname === href;
  return (
    <li>
      <Link
        href={href}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "text-sm leading-relaxed transition-colors",
          "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 rounded",
          isActive
            ? "text-(--color-green-400) font-medium"
            : "text-white/50 hover:text-white"
        )}
      >
        {label}
      </Link>
    </li>
  );
}

/* ─── Footer ────────────────────────────────────────── */
export default function Footer() {
  const year = new Date().getFullYear();
  const textRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const ctx = gsap.context(() => {
      gsap.fromTo(textRef.current,
        { opacity: 0, x: -48 },
        { opacity: 1, x: 0, duration: 0.8, ease: "power3.out",
          scrollTrigger: { trigger: textRef.current, start: "top 90%", once: true } });
      gsap.fromTo(formRef.current,
        { opacity: 0, x: 48 },
        { opacity: 1, x: 0, duration: 0.8, ease: "power3.out",
          scrollTrigger: { trigger: formRef.current, start: "top 90%", once: true } });
    });
    return () => ctx.revert();
  }, []);

  return (
    <footer className="bg-[#0a0a0a] text-white">
      <div className="max-w-6xl mx-auto px-6 sm:px-10 lg:px-16">

        {/* ── Newsletter invite ─────────────────────── */}
        <div className="flex flex-col gap-8 border-b border-white/10 py-16 lg:flex-row lg:items-end lg:justify-between">
          <div ref={textRef} className="max-w-lg">
            <p className="mb-4 text-xs font-normal uppercase tracking-[0.2em] text-white/60">Stay connected</p>
            <h2 className="text-3xl font-medium leading-tight tracking-tight sm:text-4xl">
              Event updates and chapter news, straight to your inbox.
            </h2>
          </div>
          <div ref={formRef}>
            <NewsletterForm />
          </div>
        </div>

        {/* ── Brand + link columns ──────────────────── */}
        <div className="grid grid-cols-1 gap-12 py-16 sm:grid-cols-2 lg:grid-cols-4">

          {/* Brand column */}
          <div className="space-y-6">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
              aria-label="Eko Club Philadelphia homepage"
            >
              <Image
                src="/new-logo.png"
                alt="Eko Club Philadelphia"
                width={80}
                height={80}
                className="h-10 w-10 shrink-0"
              />
              <span className="flex flex-col leading-tight">
                <span className="text-base font-normal text-white">Eko Club Philadelphia</span>
                <span className="text-xs text-white/40">Eko Club International</span>
              </span>
            </Link>

            <p className="text-sm text-white/50 leading-relaxed max-w-xs">
              Bringing together Lagosians in the Philadelphia diaspora through
              cultural celebrations, social welfare projects, and community
              activities that keep the Eko spirit alive.
            </p>

            <div className="flex items-center gap-5" role="list" aria-label="Social media links">
              {SOCIAL_LINKS.map(({ label, href, icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="listitem"
                  aria-label={label}
                  className="text-white/40 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded"
                >
                  {icon}
                </a>
              ))}
            </div>
          </div>

          {/* Quick Links */}
          <div>
            <h3 className="mb-4 text-xs font-normal uppercase tracking-[0.15em] text-white/60">
              Quick Links
            </h3>
            <ul className="space-y-3">
              {QUICK_LINKS.map((link) => (
                <FooterLink key={link.href} {...link} />
              ))}
            </ul>
          </div>

          {/* Community */}
          <div>
            <h3 className="mb-4 text-xs font-normal uppercase tracking-[0.15em] text-white/60">
              Community
            </h3>
            <ul className="space-y-3">
              {COMMUNITY_LINKS.map((link) => (
                <FooterLink key={link.href} {...link} />
              ))}
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h3 className="mb-4 text-xs font-normal uppercase tracking-[0.15em] text-white/60">
              Contact
            </h3>
            <address className="not-italic space-y-3 text-sm text-white/50">
              <a
                href="tel:+16096383297"
                className="block hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 rounded"
                aria-label="Call Eko Club Philadelphia at +1 609 638 3297"
              >
                +1 (609) 638 3297
              </a>
              <a
                href="mailto:info@ekoclubphiladelphia.org"
                className="block hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 rounded"
                aria-label="Email us at info@ekoclubphiladelphia.org"
              >
                info@ekoclubphiladelphia.org
              </a>
              {/* The club's official mailing address. */}
              <p>
                8001 Castor Ave, Suite 127<br />
                Philadelphia, PA 19152<br />
                United States
              </p>
            </address>
          </div>
        </div>

        {/* ── Bottom bar ─────────────────────────────── */}
        <div className="flex flex-col items-center justify-between gap-4 border-t border-white/10 py-8 sm:flex-row">
          <p className="text-xs text-white/30 text-center sm:text-left">
            &copy; {year} Eko Club Philadelphia. All rights reserved. A chapter of Eko Club International.
          </p>
          <nav aria-label="Legal links" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
            {/* {LEGAL_LINKS.map(({ href, label }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  "text-xs text-white/40 hover:text-white transition-colors",
                  "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40 rounded"
                )}
              >
                {label}
              </Link>
            ))} */}
            <Link
              href="/donate"
              className="text-xs font-normal text-green-400 hover:underline"
            >
              Donate →
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
