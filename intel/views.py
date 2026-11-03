"""Competitors API: a public directory of contractors who won public works, built from
open award datasets (intel/competitors.py). Unknown query parameters are a 400, so a
misspelt filter can never silently return everything."""

from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from api.views import _page_link
from intel import competitors
from intel.models import Contractor
from intel.serializers import (
    CompetitorPageSerializer,
    CompetitorQuerySerializer,
    ContractorProfileSerializer,
    WorksPageSerializer,
    WorksQuerySerializer,
)


class _NoParams(serializers.Serializer):
    """The profile takes no query parameters."""


def _validated(serializer_class, request) -> dict:
    unknown = sorted(set(request.query_params) - set(serializer_class().fields))
    if unknown:
        raise ValidationError({"detail": f"Unknown parameter(s): {', '.join(unknown)}"})
    ser = serializer_class(data=request.query_params)
    ser.is_valid(raise_exception=True)
    return ser.validated_data


def _links(request, page: int, page_size: int, total: int) -> dict:
    last = max(1, -(-total // page_size))
    return {
        "next": _page_link(request, page + 1 if page < last else None),
        "previous": _page_link(request, page - 1 if page > 1 else None),
    }


class CompetitorList(APIView):
    @extend_schema(
        operation_id="api_competitors_list",
        parameters=[CompetitorQuerySerializer],
        responses=CompetitorPageSerializer,
        description=(
            "Contractors who won public works in India, from open award datasets. Search by "
            "name (every word a prefix; closest names when nothing matches, `fuzzy`), filter "
            "by state, district, sector, last activity and number of works. Facets are "
            "disjunctive. `coverage` says which datasets and years this covers."
        ),
    )
    def get(self, request):
        p = _validated(CompetitorQuerySerializer, request)
        res = competitors.search(p, page=p["page"], page_size=p["page_size"])
        data = {
            "count": res.total,
            **_links(request, p["page"], p["page_size"], res.total),
            "fuzzy": res.fuzzy,
            "results": [competitors.card(c) for c in res.rows],
            "facets": res.facets,
            "coverage": competitors.coverage(),
        }
        return Response(CompetitorPageSerializer(data).data)


class CompetitorDetail(APIView):
    @extend_schema(
        operation_id="api_competitors_retrieve",
        responses={
            200: ContractorProfileSerializer,
            404: OpenApiResponse(description="Not found"),
        },
    )
    def get(self, request, slug: str):
        _validated(_NoParams, request)
        c = get_object_or_404(Contractor, slug=slug)
        data = {
            **competitors.card(c),
            "spellings": c.spellings,
            "first_award": c.first_award,
            "last_award": c.last_award,
            **competitors.profile(c),
        }
        return Response(ContractorProfileSerializer(data).data)


class CompetitorWorks(APIView):
    @extend_schema(
        operation_id="api_competitors_works_list",
        parameters=[WorksQuerySerializer],
        responses={200: WorksPageSerializer, 404: OpenApiResponse(description="Not found")},
    )
    def get(self, request, slug: str):
        p = _validated(WorksQuerySerializer, request)
        c = get_object_or_404(Contractor, slug=slug)
        total, rows = competitors.works(
            c,
            year=p.get("year"),
            district=p.get("district", ""),
            page=p["page"],
            page_size=p["page_size"],
        )
        data = {
            "count": total,
            **_links(request, p["page"], p["page_size"], total),
            "results": rows,
        }
        return Response(WorksPageSerializer(data).data)
