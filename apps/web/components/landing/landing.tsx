"use client";

import { ArrowDown, Download, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { GetAppButton, useGetApp } from "@/components/get-app";
import { Logo, Wordmark } from "@/components/logo";
import { useBelongs } from "@/lib/belongs";
import { useI18n } from "@/lib/i18n";
import { copy } from "./copy";
import { Day } from "./day";
import { Khata } from "./khata";
import { Market } from "./market";
import { Prices, useOffers } from "./prices";
import "./landing.css";

/** The public front page. Its colours do not follow dark mode: the page itself goes from morning to night. */
export function Landing() {
  const { language, setLanguage, money } = useI18n();
  const c = copy[language];
  const phone = useOffers().data?.support_phone;
  const member = useBelongs();
  const app = useGetApp();
  const href = member ? "/" : "/signup";
  const start = member ? c.nav.open : c.nav.start;
  // The bar is dark while it stands over the evening picture.
  const front = useRef<HTMLDivElement>(null);
  const [night, setNight] = useState(true);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => setNight(entry.isIntersecting), { rootMargin: "-40px 0px -100% 0px" });
    if (front.current) watch.observe(front.current);
    return () => watch.disconnect();
  }, []);
  const sections = [["#shops", c.nav.shops], ["#day", c.nav.day], ["#price", c.nav.price], ["#questions", c.nav.questions]];
  const cta = "inline-flex min-h-13 items-center justify-center rounded-md bg-brand px-7 text-lg font-semibold text-on-brand hover:bg-brand-hover";

  return (
    <div className="landing bg-page text-ink">
      <header data-night={night || undefined} className="wrap sticky top-2 z-20 lg:top-3">
        <div className="glass -mx-2 flex h-15 items-center gap-1 rounded-lg pr-2 pl-4 sm:gap-4 lg:mx-0">
          {/* The narrowest phones keep the mark and leave out the name. */}
          <a href="#top" aria-label="Khatapati" className="mr-auto max-[359px]:[&_svg+svg]:hidden"><span className="sm:hidden"><Wordmark size={26} /></span><span className="max-sm:hidden"><Wordmark /></span></a>
          <nav aria-label={c.nav.menu} className="mr-4 hidden gap-1 whitespace-nowrap xl:flex">{sections.map(([to, label]) => <a key={to} href={to} className="flex min-h-11 items-center px-3 text-ink-2 hover:text-ink">{label}</a>)}</nav>
          <button type="button" lang={language === "bn" ? "en" : "bn"} className="min-h-11 px-2 text-ink-2 hover:text-ink" onClick={() => setLanguage(language === "bn" ? "en" : "bn")} aria-label={c.other}><span className="sm:hidden">{c.otherShort}</span><span className="max-sm:hidden">{c.other}</span></button>
          {!member && <Link href="/login" className="flex min-h-11 items-center px-2 font-medium">{c.nav.login}</Link>}
          {app.offered && <GetAppButton link={app.link} className="min-h-11" />}
          <Link href={href} className="hidden min-h-11 items-center rounded-md bg-brand px-4 font-semibold text-on-brand hover:bg-brand-hover sm:flex">{start}</Link>
        </div>
      </header>

      <main id="top">
        <section>
          <div ref={front} className="front">
            <picture>
              <source media="(min-width: 75rem)" srcSet="/app/landing/shop-wide.webp 1700w, /app/landing/shop-wide-2x.webp 2720w" sizes="max(100vw, 1960px)" />
              <img src="/app/landing/shop-phone.webp" srcSet="/app/landing/shop-phone.webp 650w, /app/landing/shop-phone-2x.webp 1300w" sizes="100vw" width={650} height={650} fetchPriority="high" alt={c.hero.photo} className="front-photo" />
            </picture>
            <div className="front-words">
              <h1 className="headline">{c.hero.lines.map(([first, rest], index) => <span key={index} className="block">{index === 1 ? <><span className="front-baki">{first}</span>{rest}</> : first}</span>)}</h1>
              <p className="front-lead">{c.hero.lead}</p>
              <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3">
                <Link href={href} className={`${cta} max-sm:w-full`}>{start}</Link>
                <a href="#khata" className="inline-flex min-h-11 items-center gap-2 text-lg font-medium underline decoration-white/35 underline-offset-8 hover:decoration-white max-sm:mx-auto">{c.hero.try} <ArrowDown size={18} aria-hidden /></a>
              </div>
            </div>
            {/* The same figures as on the laptop in the picture. */}
            <dl className="front-figures" aria-label={c.till.sample}>
              {c.hero.figures.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="num">{money(value)}</dd></div>)}
            </dl>
          </div>
        </section>

        <Market c={c.shops} />

        <section>
          <div className="wrap pb-6">
            <Khata c={c.till} />
          </div>
        </section>

        <Day c={c.day} />

        <section className="night bg-page pt-10 pb-24 text-ink lg:pt-16 lg:pb-36">
          <div className="wrap">
            <div className="grid gap-4 border-t border-line-strong pt-12 lg:grid-cols-2 lg:gap-16 lg:pt-20"><h2 className="title">{c.real.title}</h2><div className="lg:self-end">
              <p className="lead">{c.real.body}</p>
              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2"><a {...app.link} className="inline-flex min-h-13 items-center gap-2 rounded-md bg-brand px-6 text-lg font-semibold text-on-brand hover:bg-brand-hover"><Download size={20} aria-hidden /> {c.real.app}</a><p className="max-w-72 text-ink-2">{c.real.appNote}</p></div>
            </div></div>
            <figure className="mt-12">
              <div className="screens">
                {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server, and both files are already small */}
                <img src="/app/landing/today-dark.webp" width={1440} height={900} loading="lazy" decoding="async" alt={c.real.desktop} className="screen-computer" />
                {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
                <img src="/app/landing/till-phone.webp" width={780} height={1560} loading="lazy" decoding="async" alt={c.real.phone} className="screen-phone" />
              </div>
              <figcaption className="mt-6 text-ink-2">{c.real.caption}</figcaption>
            </figure>
          </div>
        </section>

        <section className="py-18 lg:py-36">
          <div className="wrap lg:grid lg:grid-cols-[1fr_3fr] lg:gap-12">
            <div className="mb-10"><h2 className="title">{c.index.title}</h2><p className="mt-3 text-lg text-ink-2">{c.index.lead}</p></div>
            <div className="grid gap-x-10 gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
              {c.index.groups.map(([name, items]) => <div key={name}><h3 className="border-b-2 border-ink pb-2 text-xl font-bold">{name}</h3><ul>{items.map((item) => <li key={item} className="border-b border-line py-2.5">{item}</li>)}</ul></div>)}
            </div>
          </div>
        </section>

        <section className="cloth py-18 lg:py-36">
          <div className="wrap">
            <h2 className="title mb-12">{c.promise.title}</h2>
            <ul className="grid gap-x-16 lg:grid-cols-2">{c.promise.rows.map(([title, body]) => <li key={title} className="border-t border-on-brand/30 py-7"><h3 className="text-2xl leading-snug font-bold">{title}</h3><p className="mt-2 max-w-prose text-lg text-on-brand">{body}</p></li>)}</ul>
          </div>
        </section>

        <section id="price" className="scroll-mt-16 bg-sheet py-18 lg:py-36"><div className="wrap"><h2 className="title mb-4">{c.price.title}</h2><Prices c={c.price} start={start} href={href} /></div></section>

        <section id="questions" className="scroll-mt-16 py-18 lg:py-36">
          <div className="wrap lg:grid lg:grid-cols-[1fr_2fr] lg:gap-12">
            <h2 className="title mb-10">{c.faq.title}</h2>
            <div className="border-t-2 border-ink">
              {c.faq.items.map(([question, answer]) => (
                <details key={question} className="group border-b border-line-strong">
                  <summary className="flex min-h-16 list-none items-center justify-between gap-4 py-4 text-xl font-semibold [&::-webkit-details-marker]:hidden">{question}<Plus size={22} aria-hidden className="shrink-0 transition-transform group-open:rotate-45" /></summary>
                  <p className="max-w-prose pb-6 text-lg leading-relaxed text-ink-2">{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="front py-14 pb-20 lg:py-28 lg:pb-40">
          <div className="wrap"><div className="glass board -mx-2 lg:mx-0"><h2 className="headline max-w-5xl">{c.end.title}</h2><p className="mt-6 text-xl">{c.end.body}</p><Link href={href} className="mt-8 inline-flex min-h-14 items-center rounded-md bg-on-brand px-8 text-xl font-bold text-white hover:bg-ink-2">{start}</Link></div></div>
        </section>
      </main>

      <footer>
        <div className="wrap flex flex-wrap items-center gap-x-8 gap-y-4 py-8 text-ink-2">
          <span className="flex items-center gap-2"><Logo size={22} /> {c.end.made}</span>
          <nav aria-label={c.nav.menu} className="flex flex-wrap gap-x-5 lg:ml-auto">{sections.map(([to, label]) => <a key={to} href={to} className="flex min-h-11 items-center hover:text-ink">{label}</a>)}<a {...app.link} className="flex min-h-11 items-center hover:text-ink">{c.real.app}</a><Link href="/privacy" className="flex min-h-11 items-center hover:text-ink">{c.end.privacy}</Link></nav>
          {phone && <a href={`tel:${phone}`} className="num flex min-h-11 items-center font-medium text-ink">{c.end.phone}: {phone}</a>}
        </div>
      </footer>
      {app.sheet}
    </div>
  );
}
