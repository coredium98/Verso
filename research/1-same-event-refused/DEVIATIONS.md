# What did not go as written

- 2026-12-29, while the test photos were still being downloaded and before any was analyzed: some
  reduced images could not be made by the server (error 503). They are tried three times, then
  counted as missing. The originals are refused (429), so they are not used. The missing photos do
  not depend on what the model finds, but wide landscapes are probably more often missing.
