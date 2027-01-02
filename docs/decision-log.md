# Decision log
| Date | Point | Status |
|---|---|---|
| 26 Dec 2026 | Design approved for first slice only | Client confirmed |
| 26 Dec 2026 | Happy hour price is fixed when the item is added to the tab | Client confirmed |
| 26 Dec 2026 | Where no happy hour price is set: 70% of normal, rounded to Rs 10 | Client confirmed |
| 26 Dec 2026 | Applies to bar items only | Assumption |
| 26 Dec 2026 | Tax: food 5%, bar 18%, beach rentals 18% | Client confirmed |
| 26 Dec 2026 | 18% on all bar items including alcohol; no other rate chosen | Assumption |
| 26 Dec 2026 | Card payment only; part payment leaves the tab open | Client confirmed |
| 1 Jan 2027 | Sunbed QR ordering moves to a later release, after captain ordering and billing are tested | Client decision |
| 1 Jan 2027 | Party entry left out of this release | Client decision |
| 1 Jan 2027 | If party entry is raised again: Rs 500, two drinks, unused drinks expire at checkout, tax 18% | Assumption |
| 1 Jan 2027 | First slice accepted by client on staging (phone test); next step approved: load menu, then orders and tabs | Client confirmed |
| 1 Jan 2027 | Menu import: rows match by item code; repeated codes load once (128 rows, 123 codes, 5 duplicates) | Assumption; client question 32 |
| 1 Jan 2027 | Menu import: ANJUM means Anjuna; item names and station names standardised; "Rs", "/-" and "+tax" removed from prices | Assumption; client question 32 |
| 1 Jan 2027 | Menu import: blank price keeps the item off sale; bar item with "HH" or blank happy-hour price gets 70% of normal, rounded to Rs 10; food and beach have no happy hour | Assumption; design decision 26 Dec |
| 1 Jan 2027 | Menu import: tax set by section (food 5%, bar 18%, beach 18%); the GST column in the file is not used | Client instruction 26 Dec |
| 1 Jan 2027 | Menu import runs as a BullMQ background job inside the API process; POST returns 202 with an import id, and GET shows status and row report; staging needs a Render Key Value Redis and REDIS_URL | Design choice (BRD Annexure A.3) |
| 1 Jan 2027 | Tab view totals use the price and tax saved on each order line; each line shows a happy-hour mark; moving, joining, splitting and payments come later | Design choice |
| 1 Jan 2027 | Each order line keeps the station it was sent to when ordered; later menu changes do not move old tickets | Assumption |
| 1 Jan 2027 | Station staff sign in to their own station only; the server refuses another station | Assumption |
| 1 Jan 2027 | All times shown in the app use Asia/Kolkata (IST), whatever the device time zone | Client instruction |
| 1 Jan 2027 | Test drinks Test Beer and Test Mojito are off sale (hidden from the floor list) | Client instruction |
| 2 Jan 2027 | Moving a tab changes only its place; orders, lines, times, prices and tax stay the same; joining moves the orders to the destination tab and keeps the old tab row with no open place | Design choice |
| 2 Jan 2027 | Move and join run in one database transaction each, stay in the captain's outlet, and log the captain and time; two captains moving to the same place at once: one wins and the other is refused | Design choice |
| 2 Jan 2027 | Joining a tab asks the captain to confirm first | Client instruction |
| 2 Jan 2027 | Outlet menu returns only items on sale at that outlet now, with current price, happy-hour mark and station; another company's outlet returns 404 | Design choice |
| 2 Jan 2027 | Admin menu screen uses a new GET /api/v1/outlets list (signed-in company only) to choose an outlet | Design choice |
| 2 Jan 2027 | The client's file has no time slots, choices or portions other than happy-hour prices | Mentor note; client question |
| 2 Jan 2027 | Every order saves its source: COUNTER, CAPTAIN, TABLE_QR or ORDER_DESK; the server sets it from the role, so captains place CAPTAIN orders and cashiers place COUNTER or ORDER_DESK orders; other roles and sources are refused | Assumption |
| 2 Jan 2027 | Cashiers can enter counter and order desk orders | Assumption |
| 2 Jan 2027 | Orders task lists table QR, but the client deferred guest QR ordering. Plan: support TABLE_QR as an order source in the API and tests only, with no guest screen. Question for mentor: "The orders task lists table QR, but the client deferred guest QR ordering. I plan to support it as an order source in the API and tests only, with no guest screen. Is that acceptable?" | Assumption; waiting for mentor answer |
| 2 Jan 2027 | An order status moves only PLACED → PREPARING → READY → SERVED; any other change is refused and leaves the order unchanged | Client instruction |
| 2 Jan 2027 | A price or total sent by the client is ignored; price and tax come from the menu on the server | Client instruction |
