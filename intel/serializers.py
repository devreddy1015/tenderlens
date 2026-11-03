"""Shapes of the Competitors API (intel/views.py). The views build plain dicts in
intel/competitors.py; these serializers render them (decimals as strings, dates as ISO) and
document them in the OpenAPI schema."""

from rest_framework import serializers

from intel.competitors import SORTS, VALUE_KINDS

KIND_CHOICES = [*VALUE_KINDS, ""]


def _money(**kw):
    return serializers.DecimalField(max_digits=22, decimal_places=2, allow_null=True, **kw)


class CompetitorQuerySerializer(serializers.Serializer):
    q = serializers.CharField(required=False, allow_blank=True, max_length=200)
    state = serializers.CharField(required=False, max_length=64)
    district = serializers.CharField(required=False, max_length=128)
    sector = serializers.CharField(required=False, max_length=32)
    active_since = serializers.IntegerField(
        required=False, min_value=1990, max_value=2100, help_text="last work in or after"
    )
    min_works = serializers.IntegerField(required=False, min_value=1, max_value=100_000)
    sort = serializers.ChoiceField(
        choices=list(SORTS),
        required=False,
        help_text="default: closest name first when searching by name, else latest",
    )
    page = serializers.IntegerField(required=False, min_value=1, max_value=10_000, default=1)
    page_size = serializers.IntegerField(required=False, min_value=1, max_value=100, default=20)


class WorksQuerySerializer(serializers.Serializer):
    year = serializers.IntegerField(required=False, min_value=1990, max_value=2100)
    district = serializers.CharField(required=False, max_length=128)
    page = serializers.IntegerField(required=False, min_value=1, max_value=10_000, default=1)
    page_size = serializers.IntegerField(required=False, min_value=1, max_value=100, default=20)


class LatestWorkSerializer(serializers.Serializer):
    title = serializers.CharField()
    district = serializers.CharField()
    sector = serializers.CharField()
    value_inr = _money()
    value_kind = serializers.ChoiceField(choices=KIND_CHOICES)
    date = serializers.DateField(allow_null=True)


class ContractorCardSerializer(serializers.Serializer):
    slug = serializers.CharField()
    name = serializers.CharField()
    state = serializers.CharField()
    district = serializers.CharField()
    works = serializers.IntegerField()
    value_inr = _money()
    value_kind = serializers.ChoiceField(choices=KIND_CHOICES)
    first_year = serializers.IntegerField(allow_null=True)
    last_year = serializers.IntegerField(allow_null=True)
    latest = LatestWorkSerializer()


class BucketSerializer(serializers.Serializer):
    key = serializers.CharField()
    count = serializers.IntegerField()


class CompetitorFacetsSerializer(serializers.Serializer):
    state = BucketSerializer(many=True)
    district = BucketSerializer(many=True, help_text="only when a state is chosen")
    sector = BucketSerializer(many=True)


class DataSourceSerializer(serializers.Serializer):
    key = serializers.CharField()
    name = serializers.CharField()
    url = serializers.CharField()
    license = serializers.CharField()


class CoverageSerializer(serializers.Serializer):
    contractors = serializers.IntegerField()
    works = serializers.IntegerField()
    first_year = serializers.IntegerField(allow_null=True)
    last_year = serializers.IntegerField(allow_null=True)
    sources = DataSourceSerializer(many=True)


class CompetitorPageSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    fuzzy = serializers.BooleanField(help_text="no exact name match; closest names instead")
    results = ContractorCardSerializer(many=True)
    facets = CompetitorFacetsSerializer()
    coverage = CoverageSerializer()


class YearSerializer(serializers.Serializer):
    year = serializers.IntegerField()
    works = serializers.IntegerField()
    value_inr = _money()


class DistrictSerializer(serializers.Serializer):
    district = serializers.CharField()
    works = serializers.IntegerField()
    value_inr = _money()


class SectorCountSerializer(serializers.Serializer):
    sector = serializers.CharField()
    works = serializers.IntegerField()


class NeighbourSerializer(ContractorCardSerializer):
    shared_districts = serializers.IntegerField()


class SameNameSerializer(serializers.Serializer):
    slug = serializers.CharField()
    name = serializers.CharField()
    state = serializers.CharField()
    works = serializers.IntegerField()


class ContractorProfileSerializer(ContractorCardSerializer):
    spellings = serializers.ListField(child=serializers.CharField())
    first_award = serializers.DateField(allow_null=True)
    last_award = serializers.DateField(allow_null=True)
    by_year = YearSerializer(many=True)
    districts = DistrictSerializer(many=True)
    sectors = SectorCountSerializer(many=True)
    neighbours = NeighbourSerializer(many=True)
    same_name_elsewhere = SameNameSerializer(many=True)
    sources = DataSourceSerializer(many=True)


class WorkSerializer(serializers.Serializer):
    title = serializers.CharField()
    district = serializers.CharField()
    sector = serializers.CharField()
    value_inr = _money()
    value_kind = serializers.ChoiceField(choices=KIND_CHOICES)
    date = serializers.DateField(allow_null=True)
    source = serializers.CharField()
    url = serializers.CharField()
    name_as_published = serializers.CharField()


class WorksPageSerializer(serializers.Serializer):
    count = serializers.IntegerField()
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = WorkSerializer(many=True)
