import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CompetitorPage as Page, ContractorCard, ContractorProfile } from "../lib/api";
import { competitorFiltersFromParams, competitorFiltersToParams } from "../lib/api";
import { mockFetch, renderPage, reply, SIGNED_OUT } from "../test/render";
import CompetitorPage, { fillYears } from "./CompetitorPage";
import Competitors from "./Competitors";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PMGSY = {
  key: "pmgsy",
  name: "PMGSY rural roads (India Data Portal, OMMAS)",
  url: "https://example.org/pmgsy",
  license: "ODC-BY 1.0 (Open Data Commons Attribution).",
};

function card(over: Partial<ContractorCard> = {}): ContractorCard {
  return {
    slug: "amar-builders-madhya-pradesh-1a2b3c",
    name: "M/s Amar Builders",
    state: "Madhya Pradesh",
    district: "Ujjain",
    works: 3,
    value_inr: "30000000.00",
    value_kind: "sanctioned",
    first_year: 2008,
    last_year: 2012,
    latest: { title: "Dewas link road", district: "Dewas", sector: "roads", value_inr: "10000000.00", value_kind: "sanctioned", date: "2012-03-05" },
    ...over,
  };
}

function page(over: Partial<Page> = {}): Page {
  return {
    count: 2,
    next: null,
    previous: null,
    fuzzy: false,
    results: [card(), card({ slug: "kalal-mp-9f9f9f", name: "Kalal Constructions", works: 2, first_year: 2018, last_year: 2019 })],
    facets: { state: [{ key: "Madhya Pradesh", count: 2 }, { key: "Rajasthan", count: 1 }], district: [], sector: [{ key: "roads", count: 2 }] },
    coverage: { contractors: 22023, works: 171583, first_year: 2000, last_year: 2021, sources: [PMGSY] },
    ...over,
  };
}

const BASE = { "GET /api/auth/me": SIGNED_OUT, "GET /api/config": {} };

describe("filters in the URL", () => {
  it("round-trips the set filters only, and drops values it does not understand", () => {
    const f = competitorFiltersFromParams(new URLSearchParams("q=amar&state=Rajasthan&min_works=x&active_since=2018&sort=bogus&page=3"));
    expect(f).toMatchObject({ q: "amar", state: "Rajasthan", min_works: "", active_since: "2018", sort: "", page: 3 });
    expect(competitorFiltersToParams(f).toString()).toBe("q=amar&state=Rajasthan&active_since=2018&page=3");
  });
});

describe("Competitors directory", () => {
  it("lists contractors with what their amounts mean and where the data comes from", async () => {
    mockFetch({ ...BASE, "GET /api/competitors": page() });
    renderPage(<Competitors />, "/competitors");

    const amar = await screen.findByRole("link", { name: "M/s Amar Builders" });
    expect(amar.getAttribute("href")).toBe("/competitors/amar-builders-madhya-pradesh-1a2b3c");
    const row = amar.closest("article")!;
    expect(within(row).getByText("Ujjain, Madhya Pradesh")).toBeTruthy();
    expect(within(row).getByText(/Dewas link road/)).toBeTruthy();
    expect(within(row).getByText("₹3 Cr")).toBeTruthy();
    // A PMGSY amount is a sanctioned cost, never presented as a contract value.
    expect(within(row).getByText(/Sanctioned cost/)).toBeTruthy();
    expect(screen.queryByText(/Contract value/)).toBeNull();

    const note = screen.getByRole("complementary", { name: "About this data" });
    expect(within(note).getByText(/22,023 contractors/)).toBeTruthy();
    expect(within(note).getByText(/not the price the contractor bid/)).toBeTruthy();
    expect(within(note).getByRole("link", { name: PMGSY.name }).getAttribute("href")).toBe(PMGSY.url);
    expect(within(note).getByText(/ODC-BY 1.0/)).toBeTruthy();
  });

  it("filters by state through the URL and asks the API with it", async () => {
    const calls = mockFetch({ ...BASE, "GET /api/competitors": page() });
    renderPage(<Competitors />, "/competitors");
    const facet = await screen.findAllByRole("button", { name: /Rajasthan/ });
    fireEvent.click(facet[0]);
    await waitFor(() => expect(calls.some((c) => c.url.includes("/api/competitors?state=Rajasthan"))).toBe(true));
    expect(calls.every((c) => !c.url.includes("/api/competitors?") || c.url.includes("page_size=20"))).toBe(true);
  });

  it("says when it shows the closest names instead of exact matches", async () => {
    mockFetch({ ...BASE, "GET /api/competitors": page({ fuzzy: true }) });
    renderPage(<Competitors />, "/competitors?q=amar%20bulders");
    expect(await screen.findByText(/closest spellings/)).toBeTruthy();
  });

  it("shows an error instead of an empty list when the API fails", async () => {
    mockFetch({ ...BASE, "GET /api/competitors": reply(500, { detail: "boom" }) });
    renderPage(<Competitors />, "/competitors");
    expect(await screen.findByText("Couldn't load contractors")).toBeTruthy();
  });
});

const PROFILE: ContractorProfile = {
  ...card(),
  spellings: ["M/s Amar Builders", "Amar Builders"],
  first_award: "2008-01-10",
  last_award: "2012-03-05",
  by_year: [
    { year: 2008, works: 1, value_inr: "10000000.00" },
    { year: 2010, works: 2, value_inr: "20000000.00" },
  ],
  districts: [
    { district: "Ujjain", works: 2, value_inr: "20000000.00" },
    { district: "Dewas", works: 1, value_inr: "10000000.00" },
  ],
  sectors: [{ sector: "roads", works: 3 }],
  neighbours: [{ ...card({ slug: "kalal-mp-9f9f9f", name: "Kalal Constructions", works: 2 }), shared_districts: 2 }],
  same_name_elsewhere: [{ slug: "amar-builders-rajasthan-4d4d4d", name: "AMAR BUILDERS", state: "Rajasthan", works: 1 }],
  sources: [PMGSY],
};

const WORKS = {
  count: 1,
  next: null,
  previous: null,
  results: [
    { title: "Dewas link road", district: "Dewas", sector: "roads", value_inr: "10000000.00", value_kind: "sanctioned", date: "2012-03-05", source: "pmgsy", url: PMGSY.url, name_as_published: "M/s Amar Builders" },
  ],
};

function renderProfile(path = `/competitors/${PROFILE.slug}`) {
  return renderPage(
    <Routes>
      <Route path="/competitors/:slug" element={<CompetitorPage />} />
    </Routes>,
    path,
  );
}

describe("Competitor profile", () => {
  it("fills the years without works, so gaps stay visible", () => {
    expect(fillYears(PROFILE.by_year).map((y) => [y.year, y.works])).toEqual([
      [2008, 1],
      [2009, 0],
      [2010, 2],
    ]);
    expect(fillYears([])).toEqual([]);
  });

  it("shows the record, who else works there, and the same name kept apart", async () => {
    mockFetch({ ...BASE, [`GET /api/competitors/${PROFILE.slug}`]: PROFILE, [`GET /api/competitors/${PROFILE.slug}/works`]: WORKS });
    renderProfile();

    expect(await screen.findByRole("heading", { level: 1, name: "M/s Amar Builders" })).toBeTruthy();
    expect(screen.getByText(/Also published as Amar Builders/)).toBeTruthy();
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Works", "Sanctioned cost", "Active", "Last work"]);
    expect(screen.getByText("2008–2012")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kalal Constructions" }).getAttribute("href")).toBe("/competitors/kalal-mp-9f9f9f");
    expect(screen.getByText(/2 shared districts/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Rajasthan" }).getAttribute("href")).toBe("/competitors/amar-builders-rajasthan-4d4d4d");
    expect(screen.getByRole("link", { name: "Ujjain" }).getAttribute("href")).toBe("/competitors?state=Madhya%20Pradesh&district=Ujjain");
    expect(await screen.findByText("As published: M/s Amar Builders")).toBeTruthy();
    expect(screen.getByText(/ODC-BY 1.0/)).toBeTruthy();
  });

  it("offers the year chart as a table", async () => {
    mockFetch({ ...BASE, [`GET /api/competitors/${PROFILE.slug}`]: PROFILE, [`GET /api/competitors/${PROFILE.slug}/works`]: WORKS });
    renderProfile();
    expect(await screen.findByRole("img", { name: /Works per year, 2008 to 2010; most in 2010 \(2\)/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Table" }));
    const table = within(screen.getByRole("region", { name: "Works by year" })).getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(["20081₹1 Cr", "20090—", "20102₹2 Cr"]);
  });

  it("says when the contractor does not exist", async () => {
    mockFetch({ ...BASE });
    renderProfile("/competitors/nobody-here");
    expect(await screen.findByText("No contractor at this address")).toBeTruthy();
  });
});
