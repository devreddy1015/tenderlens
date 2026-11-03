"""Competitors: who has built public works, from the award rows of public datasets.

`rebuild()` derives `intel_contractor` (one row per normalised name and state) from
`intel_historical_award`; the API in intel/views.py reads that table for search and facets,
and the award rows themselves for a profile's history.

Which rows count: Indian (`country = 'IN'`), with a winner name and a state, and public
(`organization_id IS NULL`): a workspace's own recorded outcomes never leave it.

What a value means depends on the source, and the pages say which:
  * award       the contract or award value the source published
  * sanctioned  PMGSY's sanctioned cost of the work (the estimate, not the contract price)
  * estimate    any other source's estimate, when it gave no award value
  * mixed       a total over rows of different kinds
Amounts are nominal rupees as published, not adjusted for inflation.
"""

import re
from dataclasses import dataclass
from datetime import date

from django.db import connection, transaction

from intel.models import Contractor

# "M/s Amar Builders" and "Amar Builders" are one firm; winner_key keeps "m s" from "M/s".
NAME_PREFIX_SQL = r"^(m s|ms|messrs|mess)\s+"

VALUE_KINDS = ("award", "sanctioned", "estimate", "mixed")

_ROWS_SQL = rf"""
    SELECT a.id, a.source, a.state, a.district, a.sector, a.title, a.winner, a.winner_key,
           btrim(regexp_replace(a.winner_key, '{NAME_PREFIX_SQL}', '')) AS name_key,
           COALESCE(a.award_value, a.estimated_value) AS value,
           CASE WHEN a.award_value IS NOT NULL THEN 'award'
                WHEN a.estimated_value IS NOT NULL AND a.source = 'pmgsy' THEN 'sanctioned'
                WHEN a.estimated_value IS NOT NULL THEN 'estimate' END AS value_kind,
           COALESCE(a.award_date, a.tender_date) AS day
    FROM intel_historical_award a
    WHERE a.country = 'IN' AND a.winner_key <> '' AND a.state <> ''
      AND a.organization_id IS NULL
"""

# Public award rows of one contractor: its spellings (winner_keys) in its state.
_CONTRACTOR_ROWS = """
    country = 'IN' AND organization_id IS NULL AND state = %(state)s
    AND winner_key = ANY(%(keys)s)
"""


def rebuild() -> dict:
    """Recompute every contractor from the award rows. Idempotent; ids and slugs of
    contractors that still exist are kept, ones without rows any more are deleted."""
    with transaction.atomic(), connection.cursor() as cur:
        # Dropped by hand too: inside a caller's transaction ON COMMIT comes too late.
        cur.execute("DROP TABLE IF EXISTS tmp_contractor")
        cur.execute(
            f"""
            CREATE TEMP TABLE tmp_contractor ON COMMIT DROP AS
            WITH r AS ({_ROWS_SQL}),
            r2 AS (SELECT * FROM r WHERE name_key <> ''),
            spell AS (
                SELECT name_key, state, winner, count(*) AS n
                FROM r2 GROUP BY name_key, state, winner
            ),
            spellings AS (
                SELECT name_key, state,
                       array_agg(winner ORDER BY n DESC, winner) AS spellings
                FROM spell GROUP BY name_key, state
            ),
            agg AS (
                SELECT name_key, state,
                       count(*) AS works,
                       sum(value) AS value_inr,
                       CASE WHEN count(DISTINCT value_kind) = 1 THEN min(value_kind)
                            WHEN count(DISTINCT value_kind) > 1 THEN 'mixed'
                            ELSE '' END AS value_kind,
                       min(day) AS first_award,
                       max(day) AS last_award,
                       array_agg(DISTINCT winner_key) AS winner_keys,
                       COALESCE(array_agg(DISTINCT district) FILTER (WHERE district <> ''),
                                '{{}}') AS districts,
                       COALESCE(mode() WITHIN GROUP (ORDER BY district)
                                FILTER (WHERE district <> ''), '') AS district,
                       COALESCE(array_agg(DISTINCT sector) FILTER (WHERE sector <> ''),
                                '{{}}') AS sectors,
                       array_agg(DISTINCT source) AS sources,
                       (array_agg(title ORDER BY day DESC NULLS LAST, id DESC))[1]
                           AS latest_title,
                       (array_agg(district ORDER BY day DESC NULLS LAST, id DESC))[1]
                           AS latest_district,
                       (array_agg(sector ORDER BY day DESC NULLS LAST, id DESC))[1]
                           AS latest_sector,
                       (array_agg(value ORDER BY day DESC NULLS LAST, id DESC))[1]
                           AS latest_value_inr,
                       (array_agg(value_kind ORDER BY day DESC NULLS LAST, id DESC))[1]
                           AS latest_value_kind,
                       (array_agg(day ORDER BY day DESC NULLS LAST, id DESC))[1]
                           AS latest_date
                FROM r2 GROUP BY name_key, state
            )
            SELECT agg.*, s.spellings[1] AS name, s.spellings,
                   -- readable and stable across rebuilds; the hash keeps it unique when two
                   -- names differ only in characters a slug drops
                   left(btrim(regexp_replace(lower(agg.name_key || ' ' || agg.state),
                                             '[^a-z0-9]+', '-', 'g'), '-'), 150)
                       || '-' || left(md5(agg.name_key || '|' || agg.state), 6) AS slug
            FROM agg JOIN spellings s USING (name_key, state)
            """
        )
        cur.execute(
            """
            INSERT INTO intel_contractor (
                name_key, state, slug, name, spellings, winner_keys, district, districts,
                sectors, sources, works, value_inr, value_kind, first_award, last_award,
                latest_title, latest_district, latest_sector, latest_value_inr,
                latest_value_kind, latest_date, updated_at)
            SELECT name_key, state, slug, name, spellings[1:20], winner_keys, district,
                   districts, sectors, sources, works, value_inr, value_kind, first_award,
                   last_award, COALESCE(latest_title, ''), COALESCE(latest_district, ''),
                   COALESCE(latest_sector, ''), latest_value_inr,
                   COALESCE(latest_value_kind, ''), latest_date, now()
            FROM tmp_contractor
            ON CONFLICT (name_key, state) DO UPDATE SET
                slug = EXCLUDED.slug, name = EXCLUDED.name, spellings = EXCLUDED.spellings,
                winner_keys = EXCLUDED.winner_keys, district = EXCLUDED.district,
                districts = EXCLUDED.districts, sectors = EXCLUDED.sectors,
                sources = EXCLUDED.sources, works = EXCLUDED.works,
                value_inr = EXCLUDED.value_inr, value_kind = EXCLUDED.value_kind,
                first_award = EXCLUDED.first_award, last_award = EXCLUDED.last_award,
                latest_title = EXCLUDED.latest_title,
                latest_district = EXCLUDED.latest_district,
                latest_sector = EXCLUDED.latest_sector,
                latest_value_inr = EXCLUDED.latest_value_inr,
                latest_value_kind = EXCLUDED.latest_value_kind,
                latest_date = EXCLUDED.latest_date, updated_at = now()
            """
        )
        upserted = cur.rowcount
        cur.execute(
            """
            DELETE FROM intel_contractor c
            WHERE NOT EXISTS (SELECT 1 FROM tmp_contractor t
                              WHERE t.name_key = c.name_key AND t.state = c.state)
            """
        )
        deleted = cur.rowcount
        cur.execute("DROP TABLE tmp_contractor")
    return {"contractors": upserted, "deleted": deleted}


# --- search --------------------------------------------------------------------------------

SORTS = {
    "latest": "last_award DESC NULLS LAST, works DESC, id",
    "works": "works DESC, last_award DESC NULLS LAST, id",
    "value": "value_inr DESC NULLS LAST, works DESC, id",
    "name": "name_key, state, id",
}
_TOKEN = re.compile(r"[a-z0-9]+")


def query_tokens(q: str) -> list[str]:
    """The search words, normalised like the names are (lowercase letters and digits);
    a leading "M/s" is dropped because the names have it dropped too."""
    tokens = _TOKEN.findall(q.lower())
    if tokens[:2] == ["m", "s"]:
        tokens = tokens[2:]
    elif tokens[:1] in (["ms"], ["messrs"]):
        tokens = tokens[1:]
    return tokens


@dataclass
class Search:
    rows: list[Contractor]
    total: int
    fuzzy: bool
    facets: dict


def _where(p: dict, *, skip: str = "", fuzzy: bool = False) -> tuple[list[str], list]:
    """WHERE clauses and params for the filters in p, without the `skip` group (for
    disjunctive facets: a group's counts ignore that group's own filter)."""
    sql, args = [], []
    tokens = query_tokens(p.get("q") or "")
    if tokens:
        if fuzzy:
            sql.append("name_key %% %s")
            args.append(" ".join(tokens))
        else:
            for t in tokens:  # every word, each one a prefix of a word in the name
                sql.append("name_key ~ %s")
                args.append(r"\m" + re.escape(t))
    if p.get("state") and skip != "state":
        sql.append("state = %s")
        args.append(p["state"])
    if p.get("district") and skip != "district":
        sql.append("districts @> ARRAY[%s]::varchar[]")
        args.append(p["district"])
    if p.get("sector") and skip != "sector":
        sql.append("sectors @> ARRAY[%s]::varchar[]")
        args.append(p["sector"])
    if p.get("active_since"):
        sql.append("last_award >= %s")
        args.append(date(p["active_since"], 1, 1))
    if p.get("min_works"):
        sql.append("works >= %s")
        args.append(p["min_works"])
    return sql, args


def _clause(sql: list[str]) -> str:
    return ("WHERE " + " AND ".join(sql)) if sql else ""


def search(p: dict, *, page: int = 1, page_size: int = 20) -> Search:
    """Contractors matching p (q, state, district, sector, active_since, min_works, sort).
    A name search that finds nothing is retried by trigram similarity (`fuzzy`)."""
    fuzzy = False
    sql, args = _where(p)
    total = _count(sql, args)
    if total == 0 and query_tokens(p.get("q") or ""):
        fuzzy = True
        sql, args = _where(p, fuzzy=True)
        total = _count(sql, args)
    tokens = query_tokens(p.get("q") or "")
    order, order_args = SORTS[p.get("sort") or "latest"], []
    if tokens and (fuzzy or not p.get("sort")):  # a name search: closest names first
        order = "similarity(name_key, %s) DESC, " + order
        order_args = [" ".join(tokens)]
    offset = (page - 1) * page_size
    rows = list(
        Contractor.objects.raw(
            f"SELECT * FROM intel_contractor {_clause(sql)} ORDER BY {order} LIMIT %s OFFSET %s",
            [*args, *order_args, page_size, offset],
        )
    )
    return Search(rows=rows, total=total, fuzzy=fuzzy, facets=_facets(p, fuzzy))


def _count(sql: list[str], args: list) -> int:
    with connection.cursor() as cur:
        cur.execute(f"SELECT count(*) FROM intel_contractor {_clause(sql)}", args)
        return cur.fetchone()[0]


def _facets(p: dict, fuzzy: bool) -> dict:
    out = {}
    with connection.cursor() as cur:
        sql, args = _where(p, skip="state", fuzzy=fuzzy)
        cur.execute(
            f"SELECT state, count(*) FROM intel_contractor {_clause(sql)} "
            "GROUP BY state ORDER BY count(*) DESC, state",
            args,
        )
        out["state"] = [{"key": k, "count": n} for k, n in cur.fetchall()]
        sql, args = _where(p, skip="sector", fuzzy=fuzzy)
        cur.execute(
            f"SELECT s, count(*) FROM intel_contractor, unnest(sectors) s {_clause(sql)} "
            "GROUP BY s ORDER BY count(*) DESC, s",
            args,
        )
        out["sector"] = [{"key": k, "count": n} for k, n in cur.fetchall()]
        out["district"] = []
        if p.get("state"):  # districts only make sense inside one state
            sql, args = _where(p, skip="district", fuzzy=fuzzy)
            cur.execute(
                f"SELECT d, count(*) FROM intel_contractor, unnest(districts) d "
                f"{_clause(sql)} GROUP BY d ORDER BY count(*) DESC, d LIMIT 300",
                args,
            )
            out["district"] = [{"key": k, "count": n} for k, n in cur.fetchall()]
    return out


def coverage() -> dict:
    """What the directory is built from, for the page header and the attribution."""
    from intel.sources import REGISTRY

    with connection.cursor() as cur:
        cur.execute(
            "SELECT count(*), COALESCE(sum(works), 0), min(first_award), max(last_award) "
            "FROM intel_contractor"
        )
        contractors, works, first, last = cur.fetchone()
        cur.execute(
            "SELECT s, sum(works) FROM intel_contractor, unnest(sources) s GROUP BY s ORDER BY s"
        )
        by_source = cur.fetchall()
    return {
        "contractors": contractors,
        "works": works,
        "first_year": first.year if first else None,
        "last_year": last.year if last else None,
        "sources": [source_info(key, REGISTRY) for key, _ in by_source],
    }


def source_info(key: str, registry=None) -> dict:
    if registry is None:
        from intel.sources import REGISTRY as registry
    cls = registry.get(key)
    return {
        "key": key,
        "name": getattr(cls, "name", key),
        "url": getattr(cls, "url", ""),
        "license": getattr(cls, "license", ""),
    }


# --- one contractor ------------------------------------------------------------------------


def profile(c: Contractor) -> dict:
    """The profile page: activity by year, where, what, and who else works there."""
    params = {"state": c.state, "keys": list(c.winner_keys)}
    with connection.cursor() as cur:
        cur.execute(
            f"""
            SELECT EXTRACT(YEAR FROM COALESCE(award_date, tender_date))::int AS y, count(*),
                   sum(COALESCE(award_value, estimated_value))
            FROM intel_historical_award WHERE {_CONTRACTOR_ROWS}
              AND COALESCE(award_date, tender_date) IS NOT NULL
            GROUP BY y ORDER BY y
            """,
            params,
        )
        by_year = [{"year": y, "works": n, "value_inr": v} for y, n, v in cur.fetchall()]
        cur.execute(
            f"""
            SELECT district, count(*), sum(COALESCE(award_value, estimated_value))
            FROM intel_historical_award WHERE {_CONTRACTOR_ROWS} AND district <> ''
            GROUP BY district ORDER BY count(*) DESC, district LIMIT 15
            """,
            params,
        )
        districts = [{"district": d, "works": n, "value_inr": v} for d, n, v in cur.fetchall()]
        cur.execute(
            f"""
            SELECT sector, count(*) FROM intel_historical_award
            WHERE {_CONTRACTOR_ROWS} AND sector <> ''
            GROUP BY sector ORDER BY count(*) DESC, sector
            """,
            params,
        )
        sectors = [{"sector": s, "works": n} for s, n in cur.fetchall()]
    neighbours = Contractor.objects.raw(
        """
        SELECT c.*, (SELECT count(*) FROM unnest(c.districts) d
                     WHERE d = ANY(%(districts)s)) AS shared_districts
        FROM intel_contractor c
        WHERE c.state = %(state)s AND c.id <> %(id)s AND c.districts && %(districts)s::varchar[]
        ORDER BY shared_districts DESC, c.works DESC, c.id
        LIMIT 8
        """,
        {"state": c.state, "id": c.pk, "districts": list(c.districts)},
    )
    elsewhere = (
        Contractor.objects.filter(name_key=c.name_key).exclude(pk=c.pk).order_by("-works", "state")
    )
    return {
        "by_year": by_year,
        "districts": districts,
        "sectors": sectors,
        "neighbours": [{**card(n), "shared_districts": n.shared_districts} for n in neighbours],
        "same_name_elsewhere": [
            {"slug": o.slug, "name": o.name, "state": o.state, "works": o.works}
            for o in elsewhere[:10]
        ],
        "sources": [source_info(s) for s in c.sources],
    }


def card(c: Contractor) -> dict:
    """A contractor in a list."""
    return {
        "slug": c.slug,
        "name": c.name,
        "state": c.state,
        "district": c.district,
        "works": c.works,
        "value_inr": c.value_inr,
        "value_kind": c.value_kind,
        "first_year": c.first_award.year if c.first_award else None,
        "last_year": c.last_award.year if c.last_award else None,
        "latest": {
            "title": c.latest_title,
            "district": c.latest_district,
            "sector": c.latest_sector,
            "value_inr": c.latest_value_inr,
            "value_kind": c.latest_value_kind,
            "date": c.latest_date,
        },
    }


def works(
    c: Contractor,
    *,
    year: int | None = None,
    district: str = "",
    page: int = 1,
    page_size: int = 20,
) -> tuple[int, list[dict]]:
    """A contractor's award rows, newest first."""
    where = _CONTRACTOR_ROWS
    params: dict = {"state": c.state, "keys": list(c.winner_keys)}
    if year:
        where += " AND EXTRACT(YEAR FROM COALESCE(award_date, tender_date)) = %(year)s"
        params["year"] = year
    if district:
        where += " AND district = %(district)s"
        params["district"] = district
    with connection.cursor() as cur:
        cur.execute(f"SELECT count(*) FROM intel_historical_award WHERE {where}", params)
        total = cur.fetchone()[0]
        cur.execute(
            f"""
            SELECT title, district, sector, COALESCE(award_value, estimated_value),
                   CASE WHEN award_value IS NOT NULL THEN 'award'
                        WHEN estimated_value IS NOT NULL AND source = 'pmgsy' THEN 'sanctioned'
                        WHEN estimated_value IS NOT NULL THEN 'estimate' ELSE '' END,
                   COALESCE(award_date, tender_date), source, url, winner
            FROM intel_historical_award WHERE {where}
            ORDER BY COALESCE(award_date, tender_date) DESC NULLS LAST, id DESC
            LIMIT %(limit)s OFFSET %(offset)s
            """,
            {**params, "limit": page_size, "offset": (page - 1) * page_size},
        )
        rows = [
            {
                "title": t,
                "district": d,
                "sector": s,
                "value_inr": v,
                "value_kind": k,
                "date": day,
                "source": src,
                "url": url,
                "name_as_published": w,
            }
            for t, d, s, v, k, day, src, url, w in cur.fetchall()
        ]
    return total, rows
