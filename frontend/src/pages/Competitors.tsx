import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Info, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { FacetList } from "../components/FacetList";
import { Button, cx, EmptyState, inputClass, PageHeader, Skeleton } from "../components/ui";
import {
  api,
  COMPETITOR_PAGE_SIZE,
  type CompetitorCoverage,
  type CompetitorFilters,
  competitorFiltersFromParams,
  competitorFiltersToParams,
  type CompetitorPage,
  type ContractorCard,
} from "../lib/api";
import { ACTIVE_SINCE, activeYears, MIN_WORKS, place, VALUE_LABEL } from "../lib/competitors";
import { openFeedback } from "../lib/feedback";
import { formatCount, formatDate, formatInr } from "../lib/format";
import { useDebounced } from "../lib/hooks";
import { SectorIcon, sectorMeta } from "../lib/sectors";

const pad = (n: number) => String(n).padStart(2, "0");

const SORTS: { v: CompetitorFilters["sort"]; label: string }[] = [
  { v: "latest", label: "Latest work" },
  { v: "works", label: "Most works" },
  { v: "value", label: "Highest total" },
  { v: "name", label: "Name, A–Z" },
];

/** Where the directory's data comes from: shown above the list, because what it covers
 *  (which works, which years, what the amounts mean) decides how far to trust it. */
export function CoverageNote({ c }: { c: CompetitorCoverage }) {
  const onlyPmgsy = c.sources.length > 0 && c.sources.every((s) => s.key === "pmgsy");
  return (
    <aside className="panel mb-6 flex gap-3 p-4 text-sm text-ink-2" aria-label="About this data">
      <Info className="mt-0.5 size-4 shrink-0 text-signal-text" aria-hidden="true" />
      <div className="space-y-1.5">
        <p>
          <span className="font-medium text-ink">{formatCount(c.contractors)} contractors</span> and{" "}
          <span className="num">{formatCount(c.works)}</span> works
          {c.first_year && c.last_year ? (
            <>
              {" "}
              awarded <span className="num">{c.first_year}</span> to <span className="num">{c.last_year}</span>
            </>
          ) : null}
          , from open government records.
          {onlyPmgsy && " Today this covers rural roads built under PMGSY; more award records will be added as they become available."}
        </p>
        <p className="text-ink-3">
          {onlyPmgsy
            ? "Amounts are each road's sanctioned cost as published, not the price the contractor bid. "
            : "Each amount says whether it is a contract value, a sanctioned cost or an estimate. "}
          They are not adjusted for inflation. A firm that works in several states has one profile per state.{" "}
          <button onClick={openFeedback} className="font-medium text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
            Report a wrong record
          </button>
        </p>
        {c.sources.map((s) => (
          <p key={s.key} className="text-xs text-ink-3">
            Data:{" "}
            <a href={s.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
              {s.name}
            </a>
            . {s.license}
          </p>
        ))}
      </div>
    </aside>
  );
}

function ContractorRow({ c }: { c: ContractorCard }) {
  return (
    <article className="group relative grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 border-b border-line px-4 py-4 transition-colors last:border-b-0 hover:bg-surface-2/60 sm:px-5 md:grid-cols-[1fr_120px_150px]">
      <span className="absolute inset-y-0 left-0 w-0.5 bg-signal opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      <div className="col-span-2 min-w-0 md:col-span-1">
        <h3 className="text-[15px] leading-snug font-medium text-ink">
          <Link to={`/competitors/${c.slug}`} className="after:absolute after:inset-0">
            {c.name}
          </Link>
        </h3>
        <p className="mt-0.5 text-sm text-ink-3">{place(c.district, c.state)}</p>
        {c.latest.title && (
          <p className="mt-2 line-clamp-2 text-sm text-ink-2">
            <span className="label mr-2">Latest</span>
            {c.latest.title}
            {c.latest.date && <span className="num text-ink-3"> · {formatDate(c.latest.date, false)}</span>}
          </p>
        )}
      </div>
      <div className="self-end md:self-auto md:text-right">
        <p className="num text-[15px] font-medium text-ink">{formatCount(c.works)}</p>
        <p className="text-xs text-ink-3">{c.works === 1 ? "work" : "works"}</p>
      </div>
      <div className="self-end text-right md:self-auto md:text-left">
        <p className="num text-[15px] text-ink">{formatInr(c.value_inr, { short: true })}</p>
        <p className="text-xs text-ink-3">
          {VALUE_LABEL[c.value_kind]} · <span className="num">{activeYears(c)}</span>
        </p>
      </div>
    </article>
  );
}

function RowSkeleton() {
  return (
    <div className="grid gap-x-6 gap-y-3 border-b border-line px-5 py-4 last:border-b-0 md:grid-cols-[1fr_120px_150px]">
      <div>
        <Skeleton className="mb-2 h-4 w-56" />
        <Skeleton className="mb-2.5 h-3 w-32" />
        <Skeleton className="h-3.5 w-full" />
      </div>
      <Skeleton className="h-5 w-12 md:ml-auto" />
      <Skeleton className="h-9 w-28" />
    </div>
  );
}

function FilterPanel({ f, set, data }: { f: CompetitorFilters; set: (p: Partial<CompetitorFilters>) => void; data?: CompetitorPage }) {
  return (
    <div className="divide-y divide-line">
      <FacetList title="State" buckets={data?.facets.state} active={f.state} onPick={(state) => set({ state, district: "" })} searchable />
      {f.state && <FacetList title="District" buckets={data?.facets.district} active={f.district} onPick={(district) => set({ district })} searchable />}
      {(data?.facets.sector.length ?? 0) > 1 && (
        <FacetList
          title="Sector"
          buckets={data?.facets.sector}
          active={f.sector}
          onPick={(sector) => set({ sector })}
          render={(k) => (
            <>
              <SectorIcon slug={k} className="size-3.5 shrink-0 text-ink-3" />
              <span className="truncate">{sectorMeta(k).label}</span>
            </>
          )}
        />
      )}
      <section className="py-5">
        <label className="label mb-2.5 block" htmlFor="active-since">
          Last work
        </label>
        <select id="active-since" value={f.active_since} onChange={(e) => set({ active_since: e.target.value })} className={inputClass}>
          {ACTIVE_SINCE.map((o) => (
            <option key={o.v} value={o.v}>
              {o.label}
            </option>
          ))}
        </select>
      </section>
      <section className="py-5">
        <label className="label mb-2.5 block" htmlFor="min-works">
          Works on record
        </label>
        <select id="min-works" value={f.min_works} onChange={(e) => set({ min_works: e.target.value })} className={inputClass}>
          {MIN_WORKS.map((o) => (
            <option key={o.v} value={o.v}>
              {o.label}
            </option>
          ))}
        </select>
      </section>
    </div>
  );
}

/** /competitors: contractors who won public works, searchable by name, place and activity. */
export default function Competitors() {
  const [params, setParams] = useSearchParams();
  const f = competitorFiltersFromParams(params);
  const [text, setText] = useState(f.q);
  const [drawer, setDrawer] = useState(false);
  const q2 = useDebounced(text, 300);

  const set = (patch: Partial<CompetitorFilters>) => {
    const next = { ...f, page: 1, ...patch };
    setParams(competitorFiltersToParams(next), { replace: !("page" in patch) });
  };
  // Typing updates the URL after a pause, so every search can be shared and goes back.
  useEffect(() => {
    if (q2.trim() !== f.q) set({ q: q2.trim() });
  }, [q2]);
  useEffect(() => setText(f.q), [f.q]);

  const q = useQuery({
    queryKey: ["competitors", competitorFiltersToParams(f).toString()],
    queryFn: ({ signal }) => api.competitors(f, signal),
    placeholderData: keepPreviousData,
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.count / COMPETITOR_PAGE_SIZE)) : 1;

  const chips: { label: string; clear: Partial<CompetitorFilters> }[] = [];
  if (f.state) chips.push({ label: f.state, clear: { state: "", district: "" } });
  if (f.district) chips.push({ label: f.district, clear: { district: "" } });
  if (f.sector) chips.push({ label: sectorMeta(f.sector).label, clear: { sector: "" } });
  if (f.active_since) chips.push({ label: `Since ${f.active_since}`, clear: { active_since: "" } });
  if (f.min_works) chips.push({ label: `${f.min_works}+ works`, clear: { min_works: "" } });

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <PageHeader
        kicker="Directory"
        title="Competitors"
        actions={
          <div className="text-right" aria-live="polite">
            <p className="label">Contractors</p>
            <p className="num mt-1 text-2xl font-medium text-ink">{q.data ? formatCount(q.data.count) : "—"}</p>
          </div>
        }
      >
        Who has built public works where you bid: search a firm by name, or see who works in a state or district.
      </PageHeader>

      {q.data && <CoverageNote c={q.data.coverage} />}

      <div className="sticky top-14 z-20 -mx-4 border-b border-line bg-bg/90 px-4 py-3 backdrop-blur-md sm:mx-0 sm:px-0">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Contractor name, e.g. Amar Builders"
              className={cx(inputClass, "pr-9 pl-9 text-[15px] [&::-webkit-search-cancel-button]:hidden")}
              aria-label="Search contractors"
            />
            {text && (
              <button
                type="button"
                onClick={() => setText("")}
                className="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded text-ink-3 hover:bg-surface-2 hover:text-ink"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <label className="flex flex-1 items-center gap-2 sm:flex-none">
              <span className="label hidden shrink-0 sm:inline">Sort</span>
              <select value={f.sort} onChange={(e) => set({ sort: e.target.value as CompetitorFilters["sort"] })} className={cx(inputClass, "w-full pr-8 sm:w-auto")} aria-label="Sort by">
                <option value="">{f.q ? "Closest name" : "Latest work"}</option>
                {SORTS.filter((s) => f.q || s.v !== "latest").map((s) => (
                  <option key={s.v} value={s.v}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <Button className="lg:hidden" onClick={() => setDrawer(true)}>
              <SlidersHorizontal className="size-4" aria-hidden="true" /> Filters
              {chips.length > 0 && <span className="num rounded bg-signal px-1.5 text-xs leading-5 text-signal-ink">{chips.length}</span>}
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[240px_1fr]">
        <aside className="hidden lg:block" aria-label="Filters">
          <FilterPanel f={f} set={set} data={q.data} />
        </aside>

        <div className="min-w-0">
          <div className="mb-4 flex min-h-6 flex-wrap items-center gap-2">
            {chips.length ? (
              <>
                <span className="label mr-1">Filters</span>
                {chips.map((c) => (
                  <button key={c.label} onClick={() => set(c.clear)} className="tag hover:border-line-strong hover:text-ink">
                    {c.label}
                    <X className="size-3 text-ink-3" aria-label="Remove filter" />
                  </button>
                ))}
              </>
            ) : (
              <p className="text-sm text-ink-3">All contractors, {f.q ? "closest name first" : "most recently active first"}.</p>
            )}
          </div>

          {q.data?.fuzzy && (
            <p className="mb-4 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">No name has all of those words, so these are the closest spellings.</p>
          )}

          {q.isError ? (
            <EmptyState icon={<SearchX className="size-5" />} title="Couldn't load contractors">
              The server didn't answer. Try again in a minute.
            </EmptyState>
          ) : q.data?.count === 0 ? (
            <EmptyState icon={<SearchX className="size-5" />} title="No contractors match">
              Try another spelling, or fewer filters.
            </EmptyState>
          ) : (
            <div className={cx("panel overflow-hidden transition-opacity", q.isPlaceholderData && "opacity-60")}>
              <div className="label hidden grid-cols-[1fr_120px_150px] gap-x-6 border-b border-line px-5 py-2.5 md:grid" aria-hidden="true">
                <span>Contractor</span>
                <span className="text-right">Works</span>
                <span>Total</span>
              </div>
              {q.isLoading ? Array.from({ length: 6 }, (_, i) => <RowSkeleton key={i} />) : q.data?.results.map((c) => <ContractorRow key={c.slug} c={c} />)}
            </div>
          )}

          {pages > 1 && (
            <nav className="mt-6 flex items-center justify-between gap-3" aria-label="Pages">
              <Button size="sm" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })}>
                <ChevronLeft className="size-4" aria-hidden="true" /> Previous
              </Button>
              <p className="num text-sm text-ink-3">
                Page <span className="text-ink">{pad(f.page)}</span> / {pad(pages)}
              </p>
              <Button size="sm" disabled={f.page >= pages} onClick={() => set({ page: f.page + 1 })}>
                Next <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </nav>
          )}
        </div>
      </div>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Filters">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 right-0 flex w-[min(88vw,360px)] flex-col border-l border-line bg-bg">
            <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
              <div>
                <h2 className="text-[15px] font-semibold text-ink">Filters</h2>
                <p className="num text-xs text-ink-3">{formatCount(q.data?.count)} matching</p>
              </div>
              <button onClick={() => setDrawer(false)} aria-label="Close filters" className="grid size-8 place-items-center rounded-md text-ink-3 hover:bg-surface-2 hover:text-ink">
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-5">
              <FilterPanel f={f} set={set} data={q.data} />
            </div>
            <div className="border-t border-line p-4">
              <Button variant="primary" className="w-full" onClick={() => setDrawer(false)}>
                Show {formatCount(q.data?.count)} contractors
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
