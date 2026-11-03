from django.core.management.base import BaseCommand

from intel.competitors import rebuild


class Command(BaseCommand):
    help = (
        "Rebuild the Competitors directory (intel_contractor) from the award rows. "
        "intel_import runs it after every successful import; run it by hand after editing rows."
    )

    def handle(self, *args, **opts):
        result = rebuild()
        self.stdout.write(
            f"contractors: {result['contractors']} written, {result['deleted']} removed"
        )
