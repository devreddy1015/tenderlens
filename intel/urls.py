# Mounted at /api/ (api/urls.py): the Competitors directory (intel/views.py).
from django.urls import path

from intel import views

urlpatterns = [
    path("competitors", views.CompetitorList.as_view(), name="competitor-list"),
    path("competitors/<slug:slug>", views.CompetitorDetail.as_view(), name="competitor-detail"),
    path("competitors/<slug:slug>/works", views.CompetitorWorks.as_view(), name="competitor-works"),
]
