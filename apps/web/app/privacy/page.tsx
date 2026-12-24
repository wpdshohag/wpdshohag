import type { Metadata } from "next";
import { PrivacyContact } from "@/components/privacy-contact";
import { Wordmark } from "@/components/logo";
import { policy } from "./policy";

export const metadata: Metadata = { title: "Khatapati: প্রাইভেসি পলিসি (Privacy policy)", description: "Khatapati কী তথ্য নেয়, কেন নেয়, কোথায় রাখে আর কীভাবে মোছা যায়।", robots: { index: true, follow: true } };

/** Google Play and shopkeepers read this page. Both languages stand in it, so neither needs a button or JavaScript. */
export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 lg:py-16">
      <div className="flex items-center justify-between gap-4"><Wordmark /><a href="#english" lang="en" className="flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4">English</a></div>
      {(["bn", "en"] as const).map((language) => {
        const { title, date, lead, sections } = policy[language];
        return (
          <article key={language} lang={language} id={language === "en" ? "english" : undefined} className={`scroll-mt-6 text-lg leading-relaxed ${language === "en" ? "mt-16 border-t-2 border-ink pt-12" : "mt-12"}`}>
            <h1 className="text-4xl leading-tight font-bold">{title}</h1>
            <p className="mt-2 text-ink-2">{date}</p>
            <p className="mt-6">{lead}</p>
            {sections.map(({ id, title: heading, body, list }) => (
              <section key={id} id={language === "bn" ? id : `${id}-en`} className="mt-10 scroll-mt-6">
                <h2 className="mb-3 text-2xl font-bold">{heading}</h2>
                {body?.map((text) => <p key={text} className="mb-3">{text}</p>)}
                {list && <ul className="list-disc space-y-2 pl-6">{list.map(([name, text]) => <li key={name}><strong className="font-semibold">{name}</strong>: {text}</li>)}</ul>}
                {id === "delete" && <p className="mt-4"><a href="/delete-account" className="inline-flex min-h-12 items-center rounded-md bg-khata px-5 font-semibold text-sheet">{language === "bn" ? "অ্যাকাউন্ট মুছুন" : "Delete account"}</a></p>}
                {id === "contact" && <PrivacyContact language={language} />}
              </section>
            ))}
          </article>
        );
      })}
    </main>
  );
}
