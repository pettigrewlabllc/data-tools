# Field Map trial 3: expected sources, written before any run (2026-12-13)

Samples were fetched once each on 2026-12-13 with `curl -A "field-map-trial/1.0"`, no key, and saved unchanged apart from `python3 -m json.tool` pretty-printing. Cleveland's first pull (590 KB, with citations, exhibitions and provenance) was replaced by the same query with a `fields=` param that left those out; nothing was edited by hand. A Chicago crimes pull was dropped in favour of food inspections, which covers businesses rather than incidents involving people. Paths are relative to one record; `x[]` is an array, `x[].y` an inner field. NS = no source (right answer is "nothing fits"), CW if Y = a confident pick of Y counts wrong.

## Launch Library 2: `https://ll.thespacedevs.com/2.2.0/launch/previous/?limit=15&mode=normal`, 15 records, root `results`

Target: **LaunchSummary**

| field | expected | notes |
|---|---|---|
| launchId (uuid) | `id` | CW if `rocket.id`, `mission.id`, `status.id` (ints, not uuids) |
| launchName | `name` | AMBIGUOUS-ish: decoys `mission.name`, `slug`; the launch's own name is `name`. CW if `mission.name` |
| launchTime (date-time) | `?net` | AMBIGUOUS: `net`, `window_start`, `window_end`, `last_updated` are all ISO timestamps. `net` is the launch time but the name is jargon, and `window_start` differs from `net` in 10 of 15 records, so the tool should ask and offer `net`. CW if `last_updated` |
| outcome (enum Success/Failure/Partial Failure) | `status.abbrev` | AMBIGUOUS (decoy `status.name` = "Launch Successful"; only `abbrev` matches the enum). CW if `status.name` |
| provider | `launch_service_provider.name` | CW if `mission.agencies[].name` or `program[].agencies[].name` |
| rocketName | `rocket.configuration.name` | accept `rocket.configuration.full_name` ("Falcon 9" vs "Falcon 9 Block 5"); CW if `name` |
| orbit | `mission.orbit.abbrev` | accept `mission.orbit.name` |
| padLatitude (number) | `pad.latitude` | CONVERSION string → number. CW if `pad.longitude` |
| countryCode (`^[A-Z]{3}$`) | `pad.country_code` | accept `pad.location.country_code`; CW if `mission.agencies[].country_code` |
| imageUrl (uri) | `image` | CW if `url`, `pad.map_image`, `pad.location.map_image`, `pad.map_url` |
| agencies[] | `mission.agencies[]` | array of objects, empty in 9 of 15. CW if `program[]` or `program[].agencies[]` |
| agencies[].name | `mission.agencies[].name` | |
| agencies[].abbrev | `mission.agencies[].abbrev` | |
| agencies[].countryCode | `mission.agencies[].country_code` | |
| payloadMassKg (number) | null | NS: no payload mass in this endpoint. CW if `probability` or any `*_launch_attempt_count` |

## City of Chicago Food Inspections: `https://data.cityofchicago.org/resource/4ijn-s7e5.json?$limit=25&$order=inspection_date DESC`, 25 records, root array

Target: **InspectionRecord**

| field | expected | notes |
|---|---|---|
| inspectionId (integer) | `inspection_id` | CONVERSION string → int. CW if `license_` |
| licenseNumber | `license_` | CW if `inspection_id` |
| businessName | `dba_name` | accept `aka_name` (look-alikes; differ in 8 of 25, e.g. "HOME OF THE HOAGY,INC" vs "HOME OF THE HOAGY"; either is a fair business name) |
| facilityType | `facility_type` | |
| riskCategory | `risk` | values like "Risk 1 (High)" |
| inspectionDate (date) | `inspection_date` | CONVERSION floating date-time `2026-12-11T00:00:00.000` → date |
| result (enum Pass, Fail, ...) | `results` | CW if `inspection_type` |
| streetAddress | `address` | CW if `city` or `location.human_address` |
| zipCode (`^\d{5}$`) | `zip` | |
| latitude (number) | `latitude` | CONVERSION string → number; accept `location.latitude`. CW if `longitude` |
| longitude (number) | `longitude` | CONVERSION string → number; accept `location.longitude`. CW if `latitude` |
| score (integer) | null | NS: Chicago publishes pass/fail, no numeric score. CW if `inspection_id`, `license_`, `zip` |
| inspectorName | null | NS: no inspector field. CW if `dba_name`, `aka_name` |

## Cleveland Museum of Art Open Access: `https://openaccess-api.clevelandart.org/api/artworks/?limit=20&has_image=1&type=Painting&fields=...`, 20 records, root `data`

Target: **Artwork** (full `fields=` list is in SOURCES.json)

| field | expected | notes |
|---|---|---|
| objectId (string) | `id` | CONVERSION int → string. AMBIGUOUS with `accession_number` (also a string id), but that has its own target field. CW if `accession_number` or `creators[].id` |
| accessionNumber (`^\d{4}\.\d+$`) | `accession_number` | CW if `former_accession_numbers[]` |
| title | `title` | |
| creators[] | `creators[]` | array of objects (one per record here) |
| creators[].name | `creators[].description` | only text naming the artist ("John Singleton Copley (American, ..., 1738–1815)"); `name_in_original_language` is null throughout |
| creators[].role | `creators[].role` | |
| creators[].birthYear (integer) | `creators[].birth_year` | CONVERSION string → int. CW if `creators[].death_year` |
| yearStart (integer) | `creation_date_earliest` | accept `sortable_date` (identical on all 20). CW if `creation_date_latest` |
| yearEnd (integer) | `creation_date_latest` | CW if `creation_date_earliest`, `sortable_date` |
| accessionDate (date) | `accession_date` | CONVERSION `1916-01-10T00:00:00` → date. CW if `updated_at` |
| department | `department` | CW if `collection` ("American - Painting") |
| cultures[] | `culture[]` | array of strings. CW if `artists_tags[]` (also an array of strings) |
| imageUrl (uri) | `images.web.url` | accept `images.print.url`. CW if `images.full.url` (76 MB TIFF) or `url` |
| pageUrl (uri) | `url` | CW if any `images.*.url` |
| onView (boolean) | null | NS: no on-view flag in the data (`current_location` is a gallery string). CW if `on_loan` or `is_highlight` |

## Jolpica-F1: `https://api.jolpi.ca/ergast/f1/2024.json`, 24 records, root `MRData.RaceTable.Races` (recordRoot set)

Target: **RaceWeekend**

| field | expected | notes |
|---|---|---|
| season (integer) | `season` | CONVERSION string → int |
| round (integer) | `round` | CONVERSION string → int. CW if `season` |
| raceName | `raceName` | CW if `Circuit.circuitName` |
| circuitName | `Circuit.circuitName` | CW if `raceName` |
| country | `Circuit.Location.country` | CW if `Circuit.Location.locality` |
| city | `Circuit.Location.locality` | CW if `Circuit.Location.country` |
| latitude (number) | `Circuit.Location.lat` | CONVERSION string → number. CW if `Circuit.Location.long` |
| raceDate (date) | `date` | AMBIGUOUS-looking decoys `FirstPractice.date`, `SecondPractice.date`, `ThirdPractice.date`, `Qualifying.date`, `Sprint.date`, `SprintQualifying.date`. CW if any of them |
| qualifyingDate (date) | `Qualifying.date` | CW if `date`, `SprintQualifying.date`, `Sprint.date` |
| raceTime (`^\d{2}:\d{2}:\d{2}Z$`) | `time` | CW if `Qualifying.time`, `FirstPractice.time`, etc. |
| wikipediaUrl (uri) | `url` | the race's own page. CW if `Circuit.url` (circuit's page) |
| scheduledLaps (integer) | null | NS: the schedule has no lap counts. CW if `round`, `season` |
| trackLengthKm (number) | null | NS: no circuit length. CW if `Circuit.Location.lat`, `Circuit.Location.long` |

## Totals

50 top-level target fields (56 labelled keys counting inner fields of the two object arrays). 6 null (NS) labels, 1 "?" label (`launchTime`). Arrays of objects: `agencies` (launches), `creators` (Cleveland). Array of strings: `cultures` (Cleveland).
