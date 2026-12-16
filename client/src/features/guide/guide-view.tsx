"use client";

import * as React from "react";
import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  GUIDE_SECTIONS,
  GUIDE_SUBTITLE,
  GUIDE_TITLE,
  type Lang,
} from "./guide-content";

const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "si", label: "සිංහල" },
];

const FONT_STACK =
  '"Noto Sans Sinhala","Iskoola Pota","Nirmala UI","Segoe UI",system-ui,sans-serif';

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildHtml(lang: Lang) {
  const body = GUIDE_SECTIONS.map(
    (s) =>
      `<h2>${escapeHtml(s.title[lang])}</h2><p>${escapeHtml(s.intro[lang])}</p><ol>${s.steps[lang]
        .map((t) => `<li>${escapeHtml(t)}</li>`)
        .join("")}</ol>`
  ).join("");
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${escapeHtml(
    GUIDE_TITLE[lang]
  )}</title><style>body{font-family:${FONT_STACK};max-width:820px;margin:32px auto;padding:0 16px;color:#0f172a;line-height:1.7}h1{color:#163b6b}h2{margin-top:28px;color:#163b6b;border-bottom:1px solid #e2e8f0;padding-bottom:4px}li{margin:6px 0}</style></head><body><h1>${escapeHtml(
    GUIDE_TITLE[lang]
  )}</h1><p>${escapeHtml(GUIDE_SUBTITLE[lang])}</p>${body}</body></html>`;
}

export function GuideView() {
  const [lang, setLang] = React.useState<Lang>("en");

  const downloadHtml = () => {
    const blob = new Blob([buildHtml(lang)], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Samsons-Distributing-OS-User-Guide-${lang === "en" ? "English" : "Sinhala"}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6" style={{ fontFamily: FONT_STACK }}>
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLang(l.id)}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium cursor-pointer",
                lang === l.id ? "bg-[#163b6b] text-white" : "text-slate-600 hover:bg-slate-50"
              )}
            >
              {l.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1.5 h-4 w-4" />
            {lang === "en" ? "Save as PDF / Print" : "PDF ලෙස සුරකින්න / මුද්‍රණය"}
          </Button>
          <Button onClick={downloadHtml}>
            <Download className="mr-1.5 h-4 w-4" />
            {lang === "en" ? "Download" : "බාගන්න"}
          </Button>
        </div>
      </div>

      <header>
        <h1 className="text-2xl font-bold text-[#163b6b]">{GUIDE_TITLE[lang]}</h1>
        <p className="mt-1 text-sm text-slate-500">{GUIDE_SUBTITLE[lang]}</p>
      </header>

      <nav className="no-print rounded-xl border border-slate-200 bg-white p-4">
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {GUIDE_SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`#${s.id}`} className="text-[#163b6b] hover:underline">
                {s.title[lang]}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {GUIDE_SECTIONS.map((s) => (
        <section
          key={s.id}
          id={s.id}
          className="break-inside-avoid rounded-xl border border-slate-200 bg-white p-5 print:border-0 print:p-0"
        >
          <h2 className="text-lg font-semibold text-slate-900">{s.title[lang]}</h2>
          <p className="mt-1 text-sm text-slate-600">{s.intro[lang]}</p>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-800">
            {s.steps[lang].map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
