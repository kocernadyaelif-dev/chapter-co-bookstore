# Phase 3: cart keyboard focus

## Starting point and reproduced defect

The Phase 3 branch starts from `b6dcb9f`, the approved Phase 2 version. On
8 December 2026, the user reported that changing a cart quantity and pressing Tab
made later keyboard navigation return to the beginning of the page.

The first scenario in `tests/keyboard_flow.mjs` reproduced this on the unchanged
application. After updating The Quiet Atlas to quantity 2, the assertion expecting
focus on the cart's Keep exploring link failed. This regression was committed
before changing the application (`494d5db`).

`changeCart()` disabled the active control, then `render(false)` replaced the main
content. Disabling a focused control can drop focus, and replacing the DOM removes
the focused element. The old code did not restore its position.

## Implementation milestone

Commit `118dd7c` changes the cart refresh to capture the currently focused control
immediately before replacing its HTML. Stable control IDs let the new DOM restore
focus to the same control. If a removed product no longer has that control, focus
moves to the nearest remaining control, including the empty-cart action.

Cart controls stay focusable while requests are pending. Remove buttons use
`aria-disabled` and a click guard to prevent duplicate removals, while quantity
writes retain the existing request queue. The refresh respects the latest focus:
it does not pull focus back from the header. Existing route-version checks stop a
completed cart write from replacing a newly opened checkout form.

This milestone changes keyboard interaction only. The guest session, server-side
prices, stock transaction and excluded accounts/payments remain as in Phase 2.

## Recorded verification

The fixed source passed the following checks on 8 December 2026:

| Check | Result | Evidence |
| --- | --- | --- |
| API/database integration suite | 24 passed | `python3 -m unittest discover -s tests -v` |
| Existing guest-flow/browser suite | 9 passed | `guest-flow-results.json`, `guest-flow-output.txt` |
| New keyboard suite | 8 passed | `keyboard-results.json` |

Browser checks used headless Chromium `158.0.8127.0` on Linux. The keyboard
viewport was 1280 by 900 pixels. The existing guest-flow checks also exercised the
390 by 844 mobile layout. All suites used disposable databases. The guest-flow
suite ran in a temporary source copy so the recorded Phase 2 screenshots and
results were preserved.

The keyboard cases cover forward Tab, reverse Shift+Tab, arrow-key quantity
changes, rejected quantities, removal of a product, removal of the final product,
focus moved to the header during a delayed update, and navigation to checkout
while a write is pending. No browser page errors were recorded.

## Reproduce locally

After installing the optional browser-test tools as described in the main README:

```sh
python -m unittest discover -s tests -v
npm run test:keyboard
```

For a manual check, start `python app.py`, add The Quiet Atlas to the bag and open
the cart. Reach Quantity using Tab, select the value with Ctrl+A, type 2, then
press Tab. At the seeded price, the total becomes EUR 37.80. Focus stays on Keep
exploring; the next Tab reaches Continue to checkout. Also try Shift+Tab, changing
quantity with an arrow key, and removing the final product using Space.

Subsequent user-reported Windows keyboard and Narrator checks are recorded in
[manual-review.md](manual-review.md). These targeted regressions and limited manual
checks do not establish full WCAG compliance. Contrast and wider accessibility
review remain separate next steps.

A clean source archive was also started using `python app.py`, with no package
installation or database setup command. It created the default database, served
the seeded catalogue, completed a guest order and preserved the order/stock after
restart. See [setup-results.json](setup-results.json) for the tested source revision,
platform and individual checks.
