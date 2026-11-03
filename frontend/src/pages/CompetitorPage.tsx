import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, UserX } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Button, Card, cx, EmptyState, PageHeader, Segmented, Skeleton, Stat } from "../components/ui";
import { api, ApiError, type ContractorProfile } from "../lib/api";
import { activeYears, place, VALUE_LABEL } from "../lib/competitors";
import { openFeedback } from "../lib/feedback";
import { formatCount, formatDate, formatInr } from "../lib/format";
import { sectorMeta } from "../lib/sectors";

type Year = ContractorProfile["by_year"][number];

/** Every year from the first to the last, with empty years as zero, so gaps in a firm's
 *  record show as gaps instead of being squeezed out of the axis. */
export function fillYears(rows: Year[]): Year[] {
  if (!rows.length) return [];
  const by = new Map(rows.map((r) => [r.year, r]));
  const out: Year[] = [];
  for (let y = rows[0].year; y <= rows[rows.length - 1].year; y++) out.push(by.get(y) ?? { year: y, works: 0, value_inr: null });
  return out;
}

/** Works per year: one series, so no legend (the heading names it); a tooltip on every
 *  bar, the busiest year labelled, and a table view (the bar colour is below 3:1 on the
 *  light surface, so the numbers must be readable without it). */
function YearChart({ rows, valueLabel }: { rows: Year[]; valueLabel: string }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const [hover, setHover] = useState<number | null>(null);
  const years = fillYears(rows);
  const max = Math.max(1, ...years.map((y) => y.works));
  const peak = years.findIndex((y) => y.works === max);
  const step = years.length > 12 ? Math.ceil(years.length / 8) : 1;
  const shown = hover !== null ? years[hover] : null;
  return (
    <section aria-labelledby="by-year">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="by-year" className="text-lg font-semibold text-ink">
          Works by year
        </h2>
        <Segmented
          label="Show works by year as"
          value={view}
          onChange={setView}
          options={[
            { value: "chart", label: "Chart" },
            { value: "table", label: "Table" },
          ]}
        />
      </div>
      {view === "chart" ? (
        <div className="relative">
          <p className="num mb-2 h-5 text-sm text-ink-2" aria-live="polite">
            {shown ? (
              <>
                <span className="font-medium text-ink">{shown.year}</span> · {formatCount(shown.works)} {shown.works === 1 ? "work" : "works"}
                {shown.value_inr ? ` · ${formatInr(shown.value_inr, { short: true })}` : ""}
              </>
            ) : (
              <span className="text-ink-3">Point at a bar for its year</span>
            )}
          </p>
          <div className="flex h-48 items-end gap-[2px] border-b border-line pt-5" role="img" aria-label={`Works per year, ${years[0]?.year} to ${years[years.length - 1]?.year}; most in ${years[peak]?.year} (${max})`}>
            {years.map((y, i) => (
              <div
                key={y.year}
                className="group relative flex h-full flex-1 items-end"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                aria-label={`${y.year}: ${y.works} works`}
              >
                {i === peak && (
                  <span className="num absolute left-1/2 -translate-x-1/2 text-xs text-ink-2" style={{ bottom: `calc(${(y.works / max) * 100}% + 4px)` }}>
                    {formatCount(y.works)}
                  </span>
                )}
                <div
                  className={cx("w-full rounded-t-[4px] bg-chart-bar transition-opacity", hover !== null && hover !== i && "opacity-50")}
                  style={{ height: y.works ? `max(2px, ${(y.works / max) * 100}%)` : 0 }}
                />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-[2px]" aria-hidden="true">
            {years.map((y, i) => (
              <span key={y.year} className="num flex-1 text-center text-[11px] text-ink-3">
                {i % step === 0 ? `’${String(y.year).slice(2)}` : ""}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="panel max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead className="label sticky top-0 bg-surface">
              <tr>
                <th className="px-4 py-2 text-left font-normal">Year</th>
                <th className="px-4 py-2 text-right font-normal">Works</th>
                <th className="px-4 py-2 text-right font-normal">{valueLabel}</th>
              </tr>
            </thead>
            <tbody className="num">
              {years.map((y) => (
                <tr key={y.year} className="border-t border-line">
                  <td className="px-4 py-1.5 text-ink">{y.year}</td>
                  <td className="px-4 py-1.5 text-right text-ink">{formatCount(y.works)}</td>
                  <td className="px-4 py-1.5 text-right text-ink-2">{y.works ? formatInr(y.value_inr, { short: true }) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function WorksTable({ slug, valueLabel }: { slug: string; valueLabel: string }) {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["competitor-works", slug, page], queryFn: () => api.competitorWorks(slug, page), placeholderData: keepPreviousData });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.count / 20)) : 1;
  return (
    <section aria-labelledby="works">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id="works" className="text-lg font-semibold text-ink">
          Works on record
        </h2>
        {q.data && <p className="num text-sm text-ink-3">{formatCount(q.data.count)}</p>}
      </div>
      {q.isError ? (
        <p className="text-sm text-ink-3">Couldn't load the works. Try again in a minute.</p>
      ) : (
        <div className={cx("panel overflow-hidden transition-opacity", q.isPlaceholderData && "opacity-60")}>
          <table className="w-full text-sm">
            <thead className="label">
              <tr className="border-b border-line">
                <th className="px-4 py-2.5 text-left font-normal">Work</th>
                <th className="hidden px-4 py-2.5 text-left font-normal sm:table-cell">District</th>
                <th className="px-4 py-2.5 text-right font-normal">{valueLabel}</th>
                <th className="hidden px-4 py-2.5 text-right font-normal sm:table-cell">Awarded</th>
              </tr>
            </thead>
            <tbody>
              {q.isLoading
                ? Array.from({ length: 5 }, (_, i) => (
                    <tr key={i} className="border-b border-line last:border-0">
                      <td className="px-4 py-3" colSpan={4}>
                        <Skeleton className="h-4 w-full" />
                      </td>
                    </tr>
                  ))
                : q.data?.results.map((w, i) => (
                    <tr key={`${page}-${i}`} className="border-b border-line align-top last:border-0">
                      <td className="px-4 py-3 text-ink">
                        {w.title || "Untitled work"}
                        <p className="mt-0.5 text-xs text-ink-3 sm:hidden">
                          {[w.district, formatDate(w.date, false)].filter(Boolean).join(" · ")}
                        </p>
                        {w.name_as_published && <p className="mt-0.5 text-xs text-ink-3">As published: {w.name_as_published}</p>}
                      </td>
                      <td className="hidden px-4 py-3 text-ink-2 sm:table-cell">{w.district || "—"}</td>
                      <td className="num px-4 py-3 text-right whitespace-nowrap text-ink">{formatInr(w.value_inr, { short: true })}</td>
                      <td className="num hidden px-4 py-3 text-right whitespace-nowrap text-ink-2 sm:table-cell">{formatDate(w.date, false)}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="mt-4 flex items-center justify-between gap-3" aria-label="Pages of works">
          <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            <ChevronLeft className="size-4" aria-hidden="true" /> Newer
          </Button>
          <p className="num text-sm text-ink-3">
            {page} / {pages}
          </p>
          <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Older <ChevronRight className="size-4" aria-hidden="true" />
          </Button>
        </nav>
      )}
    </section>
  );
}

/** /competitors/:slug: one contractor's record. */
export default function CompetitorPage() {
  const { slug = "" } = useParams();
  const q = useQuery({ queryKey: ["competitor", slug], queryFn: () => api.competitor(slug) });
  const back = (
    <Link to="/competitors" className="mb-6 inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden="true" /> Competitors
    </Link>
  );

  if (q.isError) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="mx-auto max-w-2xl px-4 py-16">
        {back}
        <EmptyState icon={<UserX className="size-5" />} title={missing ? "No contractor at this address" : "Couldn't load this contractor"}>
          {missing ? "The record may have been merged or removed. Search the directory instead." : "The server didn't answer. Try again in a minute."}
        </EmptyState>
      </div>
    );
  }
  const c = q.data;
  if (!c) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        {back}
        <Skeleton className="mb-3 h-3 w-28" />
        <Skeleton className="mb-8 h-9 w-80" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    );
  }
  const valueLabel = VALUE_LABEL[c.value_kind];
  const others = c.spellings.filter((s) => s !== c.name);
  const onlyPmgsy = c.sources.length > 0 && c.sources.every((s) => s.key === "pmgsy");

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      {back}
      <PageHeader kicker={c.state} title={c.name}>
        <p>{place(c.district, c.state)}</p>
        {others.length > 0 && <p className="mt-1 text-sm text-ink-3">Also published as {others.slice(0, 4).join(" · ")}</p>}
      </PageHeader>

      <dl className="mt-8 grid grid-cols-2 gap-6 sm:grid-cols-4">
        <Stat label="Works" value={formatCount(c.works)} />
        <Stat label={valueLabel} value={formatInr(c.value_inr, { short: true })} hint={onlyPmgsy ? "As sanctioned, not the bid price" : "As published"} />
        <Stat label="Active" value={activeYears(c)} />
        <Stat label="Last work" value={formatDate(c.last_award, false)} />
      </dl>

      <div className="mt-12 grid gap-12 lg:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-12">
          <YearChart rows={c.by_year} valueLabel={valueLabel} />
          <WorksTable slug={c.slug} valueLabel={valueLabel} />
        </div>

        <aside className="space-y-8">
          <Card className="p-5">
            <h2 className="label mb-3">Where it works</h2>
            <ul className="space-y-2">
              {c.districts.map((d) => (
                <li key={d.district} className="flex items-baseline justify-between gap-3 text-sm">
                  <Link to={`/competitors?state=${encodeURIComponent(c.state)}&district=${encodeURIComponent(d.district)}`} className="truncate text-ink-2 hover:text-ink hover:underline">
                    {d.district}
                  </Link>
                  <span className="num shrink-0 text-ink-3">{formatCount(d.works)}</span>
                </li>
              ))}
            </ul>
            {c.sectors.length > 0 && (
              <p className="mt-4 border-t border-line pt-3 text-xs text-ink-3">{c.sectors.map((s) => `${sectorMeta(s.sector).label} (${formatCount(s.works)})`).join(" · ")}</p>
            )}
          </Card>

          {c.neighbours.length > 0 && (
            <Card className="p-5">
              <h2 className="label mb-1">Others in the same districts</h2>
              <p className="mb-3 text-xs text-ink-3">Contractors with works in the most of this firm's districts.</p>
              <ul className="divide-y divide-line">
                {c.neighbours.map((n) => (
                  <li key={n.slug} className="py-2.5">
                    <Link to={`/competitors/${n.slug}`} className="text-sm font-medium text-ink hover:underline">
                      {n.name}
                    </Link>
                    <p className="num text-xs text-ink-3">
                      {formatCount(n.works)} works · {n.shared_districts} shared {n.shared_districts === 1 ? "district" : "districts"} · {activeYears(n)}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {c.same_name_elsewhere.length > 0 && (
            <Card className="p-5">
              <h2 className="label mb-1">Same name in other states</h2>
              <p className="mb-3 text-xs text-ink-3">Kept apart, because a common name is often a different firm.</p>
              <ul className="space-y-1.5">
                {c.same_name_elsewhere.map((o) => (
                  <li key={o.slug} className="flex items-baseline justify-between gap-3 text-sm">
                    <Link to={`/competitors/${o.slug}`} className="truncate text-ink-2 hover:text-ink hover:underline">
                      {o.state}
                    </Link>
                    <span className="num shrink-0 text-ink-3">{formatCount(o.works)} works</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>

      <footer className="mt-12 border-t border-line pt-5 text-xs text-ink-3">
        {c.sources.map((s) => (
          <p key={s.key}>
            Data:{" "}
            <a href={s.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
              {s.name}
            </a>
            . {s.license}
          </p>
        ))}
        <p className="mt-1">
          Built from public records; amounts are as published and not adjusted for inflation. Something wrong?{" "}
          <button onClick={openFeedback} className="font-medium text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
            Report it
          </button>
          .
        </p>
      </footer>
    </div>
  );
}
