import { Search } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Bucket } from "../lib/api";
import { formatCount } from "../lib/format";
import { cx, inputBase } from "./ui";

export const smallInput = `h-8 w-full ${inputBase}`;

/** A facet group: one-tap filter values with their counts, the first seven shown, and a
 *  search box once there are many. Used by the tender and competitor filter panels. */
export function FacetList({
  title,
  buckets,
  active,
  onPick,
  render,
  searchable,
}: {
  title: string;
  buckets: Bucket[] | undefined;
  active: string;
  onPick: (k: string) => void;
  render?: (key: string) => ReactNode;
  searchable?: boolean;
}) {
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState("");
  const list = (buckets ?? []).filter((b) => !filter || b.key.toLowerCase().includes(filter.toLowerCase()));
  const shown = all || filter ? list : list.slice(0, 7);
  return (
    <section className="py-5 first:pt-0">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="label">{title}</h3>
        {active && (
          <button onClick={() => onPick("")} className="text-xs text-ink-3 hover:text-ink">
            Reset
          </button>
        )}
      </div>
      {searchable && (buckets?.length ?? 0) > 8 && (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden="true" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={`Filter ${title.toLowerCase()}`}
            className={cx(smallInput, "pl-8 text-[13px]")}
            aria-label={`Filter ${title}`}
          />
        </div>
      )}
      <ul className="-mx-2 space-y-px">
        {shown.map((b) => {
          const on = b.key === active;
          return (
            <li key={b.key}>
              <button
                onClick={() => onPick(on ? "" : b.key)}
                aria-pressed={on}
                className={cx(
                  "relative flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors",
                  on
                    ? "bg-surface-2 font-medium text-ink before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-signal"
                    : "text-ink-2 hover:bg-surface-2/60 hover:text-ink",
                )}
              >
                <span className="flex min-w-0 items-center gap-2 truncate">{render ? render(b.key) : b.key}</span>
                <span className={cx("num shrink-0 text-xs", on ? "text-ink-2" : "text-ink-3")}>{formatCount(b.count)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!filter && list.length > 7 && (
        <button onClick={() => setAll((a) => !a)} className="mt-1.5 text-xs font-medium text-ink-3 hover:text-ink">
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}
