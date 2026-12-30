"""Where the photos and the results are. Nothing of it goes in the repository."""

import os
import sys

if "VERSO_STUDY" not in os.environ:
    sys.exit("Set VERSO_STUDY to the folder of the photos and of the results.")
WORK = os.path.join(os.path.abspath(os.environ["VERSO_STUDY"]), "")
