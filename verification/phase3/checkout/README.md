# Phase 3: checkout whitespace validation

## Report and reproduced behavior

On 8 December 2026, the user reported an invalid-value error when entering a full
name or an address with leading whitespace. The starting source was `8f94785`.

The baseline API and browser checks accepted `Demo Reader` and ordinary leading
and trailing spaces. The new API coverage also includes Unicode names and names
containing an apostrophe or hyphen.
The failure was reproduced with leading or trailing Tab characters, which can be
introduced when copying a value. The screenshot's visible padding does not prove
which whitespace character was entered; the reproduced Tab case is the specific
defect addressed here.

Before the fix, the new API regression expected a successful order but received
HTTP 400. The new browser suite passed its ordinary-space case, then failed its
pasted-Tab case with `Customer name is missing or invalid.` Regression coverage
was committed before modifying the validation code.

## Change

`validate_customer()` now checks that a value is a string, trims surrounding
whitespace, then checks the normalized length and remaining control characters.
Previously, it rejected control characters before trimming the value. The new
order accepts harmless clipboard padding without changing internal name/address
spaces. It still rejects whitespace-only values and embedded control characters.

The server stores normalized customer values. The whitespace regression also
retrieves the stored order and repeats checkout with the normalized idempotency
key. Price calculation, stock handling, guest ownership and demo consent are
unchanged. No additional application dependency was introduced.

## Recorded verification

| Suite | Result | Evidence |
| --- | --- | --- |
| API/database | 28 tests passed | `api-test-output.txt` |
| Checkout validation | 4 scenarios passed | `browser-results.json`, `browser-output.txt` |
| Existing guest journey | 9 scenarios passed | `guest-flow-results.json`, `guest-flow-output.txt` |
| Cart keyboard regressions | 8 scenarios passed | `keyboard-results.json`, `keyboard-output.txt` |

The four new API tests cover full names/Unicode, surrounding whitespace and
stored normalized values, whitespace-only fields, and embedded control
characters. The browser cases also verify that invalid email and missing consent
prevent submission, that errors leave the cart/form intact, and that correcting
the form can complete an order.

Browser checks used headless Chromium 158.0.8127.0 on Linux and disposable
databases. The existing suites ran in a temporary source copy, preserving the
earlier Phase 2 and keyboard-milestone records. These checks do not replace a
screen-reader audit. The user subsequently confirmed that the whitespace issue
was resolved after updating and restarting the Windows application; see the
[manual review](../manual-review.md).

## Manual reproduction

Start `python app.py`, add a book and open checkout. Complete the form using the
fictional demo values, including `Demo Reader` and `12 Fiction Lane`. Surrounding
ordinary spaces should be accepted. Leading or trailing tabs pasted into these
fields should also be accepted and removed from the stored order. Spaces between
the words in the full name and address should remain.

An empty or whitespace-only name must still be rejected. Use a valid email and
tick the simulation acknowledgment before expecting checkout to succeed. Restart
the Python server after pulling this change because the backend code changed.
