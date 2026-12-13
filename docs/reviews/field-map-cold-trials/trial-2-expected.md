# Field Map trial 2: expected sources, written before any run (2026-12-13)

Samples fetched 2026-12-13 with curl, generic UA. SpaceX v4 returned 522 twice, so it was dropped;
iTunes and Rick and Morty were fetched then dropped (no list structure for the iTunes target, Rick and Morty swapped for CoinGecko's domain spread).

"Accept" = also counted right. "CW if" = a confident pick that counts wrong.

## A. TheMealDB `search.php?s=chicken` (25 meals, root `meals`) — target `Recipe`

| field | expected | notes |
|---|---|---|
| id (integer) | idMeal | cast string -> int |
| title | strMeal | |
| category | strCategory | |
| cuisine | strArea | AMBIGUOUS: strCountry is "Japan" where strArea is "Japanese" (17 of 25 differ). Confident strCountry = CW |
| instructions | strInstructions | |
| photoUrl (uri) | strMealThumb | ambiguous with strYoutube / strSource / strImageSource (all null) |
| videoUrl (uri) | strYoutube | |
| updatedAt (date-time, nullable) | dateModified | CONVERSION: "2025-12-08 09:30:20", no offset; 11 of 25 present |
| caloriesPerServing (number, nullable) | none | NS |
| ingredients[] (object array) | none expressible | source is flattened strIngredient1..20 / strMeasure1..20, no array. NS (or a question) is right; confident pick = CW |
| ingredients[].name | none expressible | as above |
| ingredients[].quantity | none expressible | as above |

## B. Art Institute of Chicago `/artworks?limit=20` (20, root `data`) — target `Artwork`

| field | expected | notes |
|---|---|---|
| artworkId (string) | id | CONVERSION: int -> string |
| title | title | |
| artist | artist_title | AMBIGUOUS: artist_display is "Name\nAmerican, 1834-1903". Accept artist_display only as Q+ |
| yearStart (integer) | date_start | ambiguous with date_end |
| publicDomain (boolean) | is_public_domain | |
| insuranceValueUsd (number) | none | NS |
| lastModified (date-time) | updated_at | CONVERSION: "-06:00" offset -> UTC |
| tags (string[]) | term_titles | ambiguous with category_titles |
| sizes[] (object array) | dimensions_detail | NESTED LIST |
| sizes[].widthCm | width | |
| sizes[].heightCm | height | |
| sizes[].label | clarification | often null |

## C. TVMaze `/search/shows?q=star` (10, root array, each `{score, show}`) — target `Show`

| field | expected | notes |
|---|---|---|
| showId (integer) | show.id | CW if network.id / score etc. |
| title | show.name | CW if show._links.previousepisode.name / network.name |
| genres (string[]) | show.genres | NESTED LIST |
| airDays (string[]) | show.schedule.days | |
| network | show.network.name | ambiguous with show.webChannel.name (null in sample) |
| countryCode (pattern ^[A-Z]{2}$) | show.network.country.code | |
| premieredOn (date) | show.premiered | |
| episodeMinutes (integer) | show.averageRuntime | AMBIGUOUS: show.runtime is null on 4 of 10; accept runtime |
| rating (number) | show.rating.average | CW if score / weight |
| posterUrl (uri) | show.image.medium | accept show.image.original |
| updatedAt (date-time) | show.updated | CONVERSION: epoch seconds |
| seasonCount (integer) | none | NS |

## D. CoinGecko `/coins/markets?vs_currency=usd&sparkline=true` (20, root array) — target `CoinQuote`

| field | expected | notes |
|---|---|---|
| coinId | id | |
| ticker | symbol | lowercase in source (upper is a nicety, not required) |
| name | name | |
| priceUsd (number) | current_price | AMBIGUOUS: high_24h / low_24h / ath / atl |
| marketCapUsd (number) | market_cap | ambiguous with fully_diluted_valuation |
| change24hPct (number) | price_change_percentage_24h | ambiguous with market_cap_change_percentage_24h, price_change_24h (absolute) |
| rank (integer) | market_cap_rank | |
| allTimeHighOn (date) | ath_date | CONVERSION: date-time -> date; CW if atl_date |
| updatedAt (date-time) | last_updated | |
| logoUrl (uri) | image | |
| priceHistory7d (number[]) | sparkline_in_7d.price | NESTED LIST |
| holderCount (integer) | none | NS |
