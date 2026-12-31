"use client";

import { useRef, useState } from "react";
import type { Copy } from "./copy";

/** One picture for each row of `shops.rows`, in the same order. */
const pictures = ["grocery", "pharmacy", "clothing", "cosmetics", "mobile", "wholesale"];

/**
 * A row of shops in a market. On a computer the chosen shop stands wide open and its neighbours show only their fronts;
 * on a phone one walks past them with a finger.
 */
export function Market({ c }: { c: Copy["shops"] }) {
  const [open, setOpen] = useState(1);
  const row = useRef<HTMLUListElement>(null);
  const visit = (index: number) => {
    setOpen(index);
    const shop = row.current?.children[index] as HTMLElement | undefined;
    // Only the phone's row scrolls sideways.
    if (row.current && shop && row.current.scrollWidth > row.current.clientWidth) row.current.scrollTo({ left: shop.offsetLeft - row.current.offsetLeft - 20, behavior: "smooth" });
  };

  return (
    <section id="shops" className="scroll-mt-16 pt-16 pb-14 lg:scroll-mt-8 lg:pt-20 lg:pb-20">
      <div className="wrap xl:flex xl:items-end xl:justify-between xl:gap-12">
        <h2 className="title">{c.title}</h2>
        <p className="lead mt-4 xl:mb-2 xl:max-w-md">{c.lead}</p>
      </div>
      <ul ref={row} aria-label={c.pick} className="market mt-8 lg:mt-10">
        {c.rows.map(([name, ...facts], index) => (
          <li key={name} data-open={index === open || undefined} className="shop">
            {/* eslint-disable-next-line @next/next/no-img-element -- a static export has no image server */}
            <img src={`/app/landing/${pictures[index]}.webp`} width={1280} height={720} loading="lazy" decoding="async" alt="" />
            <button type="button" aria-expanded={index === open} onClick={() => visit(index)} className="shop-front"><span>{name}</span></button>
            <div className="shop-facts glass">
              <h3 className="text-2xl leading-tight font-bold lg:text-3xl">{name}</h3>
              <ul className="mt-3">{facts.map((fact) => <li key={fact} className="border-t border-line-strong/60 py-2.5 text-lg leading-snug">{fact}</li>)}</ul>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
