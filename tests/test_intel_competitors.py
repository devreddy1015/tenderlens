"""The Competitors directory (intel/competitors.py, /api/competitors): contractors built from
public award rows, one per name and state, never from a workspace's private outcomes."""

from datetime import date
from decimal import Decimal

import pytest
from django.core.management import call_command
from rest_framework.test import APIClient

from intel import competitors
from intel.models import Contractor, HistoricalAward
from tenders.resolution import normalise

pytestmark = pytest.mark.django_db
_n = iter(range(1, 10_000))


def award(winner, state="Madhya Pradesh", district="Ujjain", day=date(2010, 5, 1), **kw):
    data = dict(
        source="pmgsy",
        source_id=f"T{next(_n)}",
        country="IN",
        state=state,
        district=district,
        sector="roads",
        category="works",
        title=f"Road in {district}",
        estimated_value=Decimal("1000000"),
        winner=winner,
        winner_key=normalise(winner) if winner else "",
        award_date=day,
        year=day.year if day else None,
    )
    data.update(kw)
    return HistoricalAward.objects.create(**data)


@pytest.fixture
def rows():
    award("M/s Amar Builders", district="Ujjain", day=date(2008, 1, 10))
    award("M/s Amar Builders", district="Dewas", day=date(2012, 3, 5), title="Dewas link road")
    award("Amar Builders", district="Ujjain", day=date(2009, 7, 1))
    award("AMAR BUILDERS", state="Rajasthan", district="Udaipur", day=date(2015, 1, 1))
    award("Kalal Constructions", district="Ujjain", day=date(2019, 2, 2))
    award("Kalal Constructions", district="Dewas", day=date(2018, 2, 2))
    award("Patel Roads", state="Rajasthan", district="Udaipur", day=date(2005, 1, 1))
    # Never counted: another country, no winner, no state.
    award("Amar Builders", country="PL", source="ted")
    award("")
    award("Ghost Builders", state="")
    competitors.rebuild()


def amar_mp():
    return Contractor.objects.get(name_key="amar builders", state="Madhya Pradesh")


def test_rebuild_merges_spellings_within_a_state_only(rows):
    c = amar_mp()
    assert c.works == 3  # "M/s Amar Builders" and "Amar Builders" are one firm
    assert c.name == "M/s Amar Builders"  # the most common spelling
    assert c.spellings == ["M/s Amar Builders", "Amar Builders"]
    assert sorted(c.districts) == ["Dewas", "Ujjain"]
    assert c.district == "Ujjain"
    assert (c.first_award, c.last_award) == (date(2008, 1, 10), date(2012, 3, 5))
    assert c.latest_title == "Dewas link road" and c.latest_district == "Dewas"
    assert c.value_inr == Decimal("3000000") and c.value_kind == "sanctioned"
    # The same name in Rajasthan stays a separate contractor; nothing foreign or nameless.
    assert Contractor.objects.filter(name_key="amar builders").count() == 2
    assert Contractor.objects.count() == 4
    assert not Contractor.objects.filter(name_key="ghost builders").exists()


def test_rebuild_is_idempotent_and_drops_contractors_without_rows(rows):
    before = amar_mp()
    assert competitors.rebuild() == {"contractors": 4, "deleted": 0}
    after = amar_mp()
    assert (after.pk, after.slug) == (before.pk, before.slug)
    HistoricalAward.objects.filter(winner="Patel Roads").delete()
    assert competitors.rebuild()["deleted"] == 1
    assert not Contractor.objects.filter(name_key="patel roads").exists()


def test_private_outcomes_never_reach_the_directory(rows):
    from tests.test_workspaces import make_org, make_user

    org = make_org(make_user("owner@example.com"))
    award("Secret Rival Infra", source="tenderlens", organization=org, shared=False)
    award("M/s Amar Builders", source="tenderlens", organization=org, district="Indore")
    competitors.rebuild()
    assert not Contractor.objects.filter(name_key="secret rival infra").exists()
    assert amar_mp().works == 3 and "Indore" not in amar_mp().districts
    profile = APIClient().get(f"/api/competitors/{amar_mp().slug}").json()
    assert [d["district"] for d in profile["districts"]] == ["Ujjain", "Dewas"]


def test_list_search_filters_and_facets(rows):
    c = APIClient()
    r = c.get("/api/competitors?q=m/s amar")
    assert r.status_code == 200
    body = r.json()
    assert body["count"] == 2 and not body["fuzzy"]  # "M/s" is ignored, both states match
    assert {x["state"] for x in body["results"]} == {"Madhya Pradesh", "Rajasthan"}
    assert c.get("/api/competitors?q=ama").json()["count"] == 2  # a prefix is enough
    typo = c.get("/api/competitors?q=amar bulders").json()
    assert typo["fuzzy"] and typo["results"][0]["name"].lower().endswith("amar builders")

    mp = c.get("/api/competitors?state=Madhya Pradesh&district=Dewas").json()
    assert {x["name"] for x in mp["results"]} == {"M/s Amar Builders", "Kalal Constructions"}
    # Disjunctive: each facet ignores its own filter. Dewas is only in Madhya Pradesh, so
    # the state facet (state filter off, district filter on) has one bucket; the district
    # facet (district filter off) lists every district of the chosen state.
    assert mp["facets"]["state"] == [{"key": "Madhya Pradesh", "count": 2}]
    assert {b["key"] for b in mp["facets"]["district"]} == {"Dewas", "Ujjain"}
    assert c.get("/api/competitors").json()["facets"]["district"] == []

    recent = c.get("/api/competitors?active_since=2018").json()
    assert {x["name"] for x in recent["results"]} == {"Kalal Constructions"}
    assert c.get("/api/competitors?min_works=3").json()["count"] == 1
    by_works = c.get("/api/competitors?sort=works").json()["results"]
    assert by_works[0]["name"] == "M/s Amar Builders" and by_works[0]["works"] == 3

    card = by_works[0]
    assert card["value_inr"] == "3000000.00" and card["value_kind"] == "sanctioned"
    assert (card["first_year"], card["last_year"]) == (2008, 2012)
    assert card["latest"]["title"] == "Dewas link road"
    assert card["latest"]["date"] == "2012-03-05"

    cov = body["coverage"]
    assert (cov["contractors"], cov["works"]) == (4, 7)
    assert (cov["first_year"], cov["last_year"]) == (2005, 2019)
    assert [s["key"] for s in cov["sources"]] == ["pmgsy"]
    assert "ODC-BY" in cov["sources"][0]["license"]


def test_list_rejects_unknown_and_out_of_range_parameters(rows):
    c = APIClient()
    r = c.get("/api/competitors?states=Rajasthan")
    assert r.status_code == 400 and "states" in r.json()["detail"]
    assert c.get("/api/competitors?page_size=101").status_code == 400
    assert c.get("/api/competitors?sort=random").status_code == 400
    assert c.get("/api/competitors?active_since=abc").status_code == 400


def test_list_paginates(rows):
    body = APIClient().get("/api/competitors?page_size=3&sort=name").json()
    assert body["count"] == 4 and len(body["results"]) == 3
    assert body["previous"] is None and "page=2" in body["next"]
    page2 = APIClient().get(body["next"]).json()
    assert len(page2["results"]) == 1 and page2["next"] is None


def test_profile(rows):
    c = amar_mp()
    r = APIClient().get(f"/api/competitors/{c.slug}")
    assert r.status_code == 200
    p = r.json()
    assert p["name"] == "M/s Amar Builders" and p["works"] == 3
    assert p["spellings"] == ["M/s Amar Builders", "Amar Builders"]
    assert (p["first_award"], p["last_award"]) == ("2008-01-10", "2012-03-05")
    assert [(y["year"], y["works"]) for y in p["by_year"]] == [(2008, 1), (2009, 1), (2012, 1)]
    assert [(d["district"], d["works"]) for d in p["districts"]] == [("Ujjain", 2), ("Dewas", 1)]
    assert p["sectors"] == [{"sector": "roads", "works": 3}]
    # Who else works in the same districts: Kalal works in both, so 2 shared districts.
    assert [(n["name"], n["shared_districts"]) for n in p["neighbours"]] == [
        ("Kalal Constructions", 2)
    ]
    assert [(o["name"], o["state"]) for o in p["same_name_elsewhere"]] == [
        ("AMAR BUILDERS", "Rajasthan")
    ]
    assert p["sources"][0]["key"] == "pmgsy"


def test_profile_404_and_no_parameters(rows):
    c = APIClient()
    assert c.get("/api/competitors/no-such-firm").status_code == 404
    assert c.get(f"/api/competitors/{amar_mp().slug}?x=1").status_code == 400


def test_works_newest_first_with_filters(rows):
    slug = amar_mp().slug
    c = APIClient()
    body = c.get(f"/api/competitors/{slug}/works?page_size=2").json()
    assert body["count"] == 3 and "page=2" in body["next"]
    first = body["results"][0]
    assert (first["title"], first["date"], first["value_kind"]) == (
        "Dewas link road",
        "2012-03-05",
        "sanctioned",
    )
    assert first["name_as_published"] == "M/s Amar Builders"
    assert c.get(f"/api/competitors/{slug}/works?year=2009").json()["count"] == 1
    assert c.get(f"/api/competitors/{slug}/works?district=Ujjain").json()["count"] == 2
    assert c.get("/api/competitors/no-such-firm/works").status_code == 404


def test_award_values_are_labelled_by_what_they_are(rows):
    award("Nova Infra", award_value=Decimal("900000"), source="worldbank_in")
    award("Nova Infra", source="worldbank_in", district="Dewas")  # estimate only
    competitors.rebuild()
    nova = Contractor.objects.get(name_key="nova infra")
    assert nova.value_kind == "mixed" and nova.value_inr == Decimal("1900000")
    kinds = {
        w["value_kind"]
        for w in APIClient().get(f"/api/competitors/{nova.slug}/works").json()["results"]
    }
    assert kinds == {"award", "estimate"}


def test_command_and_import_hook(rows, monkeypatch, capsys):
    HistoricalAward.objects.filter(winner="Patel Roads").delete()
    call_command("intel_competitors")
    assert "3 written, 1 removed" in capsys.readouterr().out

    from intel.management.commands import intel_import
    from intel.models import DatasetImport

    def fake_import(source, **kw):
        award("Fresh Contractor")
        return DatasetImport.objects.create(source=source, status="succeeded")

    monkeypatch.setattr(intel_import, "run_import", fake_import)
    call_command("intel_import", "pmgsy")
    assert "competitors rebuilt" in capsys.readouterr().out
    assert Contractor.objects.filter(name_key="fresh contractor").exists()
