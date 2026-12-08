# Phase 3 manual review and clean setup

## User-reported Windows checks, 8 December 2026

The user retested the application after updating the `phase3-accessibility` branch
and restarting `python app.py`. The following results were reported during the
guided review:

| Interaction | Reported result |
| --- | --- |
| Tab navigation after a quantity update | The reported return-to-start problem was resolved after pulling the keyboard fix. |
| Submit an empty checkout | Submission was blocked and focus moved to Full name. |
| Invalid email and missing simulation consent | The form showed the expected validation response. |
| Checkout input with surrounding whitespace | The reported invalid-value problem was resolved after pulling the validation fix and restarting the server. |
| Windows Narrator on product details | The quantity field and Add to bag button were read. |
| Add-to-bag feedback with Narrator | The user reported that the notification was read. |

These are user-reported manual checks, separate from the automated Chromium
results. The Narrator check covers the selected controls and notification only;
it is not a full screen-reader or accessibility audit.

## Clean source startup

The source at `82e21ae` was exported from Git into a temporary directory. The
archive included the Python application, README, SQL initialization scripts and
static assets, with no local database or Node dependencies.

On Linux with Python 3.12.16, `python app.py` started at the default address
`http://127.0.0.1:8000` and created `data/shop.sqlite3` without any package-install
or manual database-setup command. The check retrieved twelve seeded products,
added two copies of The Quiet Atlas and placed a simulated EUR 37.80 order. After
stopping and restarting the server, the same guest cookie retrieved the order
and the product stock remained reduced to 22.

The temporary test directory and demo database were removed after the check.
[setup-results.json](setup-results.json) records the source commit/tree, timestamp,
platform, startup command and checked behavior. This verifies local setup and
persistence; it does not test public deployment or production operation.
