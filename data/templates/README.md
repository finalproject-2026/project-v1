# Chandrapur workbook tabs

Use the eight CSV headers as named spreadsheet tabs. Export each tab as UTF-8 CSV with the same name. Keep unused tabs as header-only CSVs. IDs are stable lowercase keys joined with hyphens. Reuse an ID when correcting the same record.

## Source and review columns

`source_label`, `verified_at` (YYYY-MM-DD) and `verified_by` are required for populated facts, stories and photos. Fill `source_url` for an online source. An oral report can leave the URL blank and name the speaker's role and the field note in `source_label`. `observed_on` is optional and accepts YYYY-MM-DD or YYYY-MM. Leave unknown fact values blank. Use `action=clear` and a blank value to explicitly withdraw an existing claim. A blank value without that action keeps any stored fact.

## Tab fields

| Tab | Values |
|---|---|
| places | `district_key` is `chandrapur`. `kind` is `spot`, `airport`, `bus_stand` or `railway_station`. |
| place_facts | `place_id` references `places.id`. Use `default` for the name, site coordinates and entrance coordinates. Use a stable `scope` for repeatable claims such as fees by visitor class. Use the keys below. |
| story_blocks | One sourced text block per row. Sequence `position` from 1 and set `locale` to `en`. |
| travel_legs | The endpoints are place IDs. Use `car` or `walk`. Record each usable direction on its own row. |
| leg_facts | `leg_id` references `travel_legs.id`. Record `road_minutes`, `distance_metres` or `transport_fee`. Integer minutes must be positive. Distance can be zero if verified. |
| photos | Use a project path under `/photos/`, record the creator, reuse permission or license reference, credit and caption. |
| trails | Use `en` and start the edition at 1. |
| trail_stops | Sequence `position` from 1. List one or more story-block IDs separated by spaces. |

## Place fact values

Enter `name`, `category`, `best_season`, `nearest_airport`, `nearest_bus_stand`, `nearest_railway_station` and `last_entry` as plain text. Hub values are place IDs. Last entry uses local 24-hour HH:MM. Paste the structured values below as JSON into a single value cell. These are format examples only.

| Fact key | Value format |
|---|---|
| entrance_coordinates | `{"longitude":79,"latitude":19}`. Use the surveyed public entrance. |
| site_coordinates | `{"longitude":79,"latitude":19}`. Use a sourced site point for the map when the public entrance is unknown. |
| fee, transport_fee | `{"amount_paise":0,"visitor_class":"adult","per":"person"}`. `per` can also be `group` or `vehicle`. ₹1 is 100 paise. |
| opening_hours | `[{"weekday":"sat","opens":"09:00","closes":"17:00"}]`. Use day keys `mon` through `sun` and one object per interval. |
| weekly_closed_days | `["mon"]`. Use `[]` only when an absence of weekly closing days is verified. |
| closed_dates | `{"from":"2027-01-01","to":"2027-01-01"}`. |
| preferred_visit_window | `{"dates":{"from":"2027-01-01","to":"2027-01-31"},"starts":"09:00","ends":"11:00"}`. |
| visit_duration_minutes | `{"min":30,"max":60}`. |

## Nearby stations

Create each transport hub in `places` and give it a sourced `name` fact. On the attraction, add a sourced `nearest_airport`, `nearest_railway_station` or `nearest_bus_stand` fact pointing to that hub. To show the road distance, add a `car` leg from the attraction to the hub and record `distance_metres` with scope `default` in `leg_facts`. Leave the value empty until verified.

## Planning a car trip

Use a sourced name and `entrance_coordinates` in the default scope for each starting point. A published spot can also serve as the starting point. Supply opening hours and one visit duration range for each stop. Enter one verified `road_minutes` fact for every car leg, including each return direction offered. A site pin alone supports browsing.

Use `visitor_class` of `all` when a verified charge applies to everyone. The planner uses the class-specific price first for per-person fees. It counts a group fee once and a vehicle fee once per car. Enter distinct billing units as separate facts. Missing rates leave the estimate incomplete. Enter zero only for a verified free charge.
