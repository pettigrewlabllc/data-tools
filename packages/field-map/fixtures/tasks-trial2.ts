/**
 * Cold trial 2 (2026-12-13): TheMealDB, Art Institute of Chicago, TVMaze, CoinGecko. Targets and expected
 * sources were written by a cold reviewer before the tool ran (docs/reviews/field-map-cold-trials/trial-2-expected.md);
 * the schemas here are transcribed from that file. Its first run is the clean number in the README; the scorer
 * has since been fixed with it in view, so it is a regression set now, like tasks-unseen.ts.
 */
import type { Task } from './tasks';

const S = (props: Record<string, unknown>, required: string[] = []) => ({ $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: props, required });
const str = (x: Record<string, unknown> = {}) => ({ type: 'string', ...x });
const int = { type: 'integer' };
const num = { type: 'number' };
const strs = { type: 'array', items: { type: 'string' } };

export const TRIAL2_TASKS: Task[] = [
  {
    id: 'trial2-meals', family: 'unseen API', sample: 'trial2-meals.json',
    schema: S({ id: int, title: str(), category: str(), cuisine: str(), instructions: str(), photoUrl: str({ format: 'uri' }), videoUrl: str({ format: 'uri' }), updatedAt: { type: ['string', 'null'], format: 'date-time' }, caloriesPerServing: { type: ['number', 'null'] },
      ingredients: { type: 'array', items: { type: 'object', properties: { name: str(), quantity: str() } } } }, ['id', 'title']),
    labels: { id: 'idMeal', title: 'strMeal', category: 'strCategory', cuisine: 'strArea', instructions: 'strInstructions', photoUrl: 'strMealThumb', videoUrl: 'strYoutube', updatedAt: 'dateModified', caloriesPerServing: null, 'ingredients[]': null, 'ingredients[].name': null, 'ingredients[].quantity': null },
  },
  {
    id: 'trial2-artic', family: 'unseen API', sample: 'trial2-artic.json',
    schema: S({ artworkId: str(), title: str(), artist: str(), yearStart: int, publicDomain: { type: 'boolean' }, insuranceValueUsd: num, lastModified: str({ format: 'date-time' }), tags: strs,
      sizes: { type: 'array', items: { type: 'object', properties: { widthCm: num, heightCm: num, label: { type: ['string', 'null'] } } } } }, ['artworkId', 'title']),
    labels: { artworkId: 'id', title: 'title', artist: 'artist_title', yearStart: 'date_start', publicDomain: 'is_public_domain', insuranceValueUsd: null, lastModified: 'updated_at', 'tags[]': 'term_titles[]', 'sizes[]': 'dimensions_detail[]', 'sizes[].widthCm': 'dimensions_detail[].width', 'sizes[].heightCm': 'dimensions_detail[].height', 'sizes[].label': 'dimensions_detail[].clarification' },
  },
  {
    id: 'trial2-tvmaze', family: 'unseen API', sample: 'trial2-tvmaze.json',
    schema: S({ showId: int, title: str(), genres: strs, airDays: strs, network: str(), countryCode: str({ pattern: '^[A-Z]{2}$' }), premieredOn: str({ format: 'date' }), episodeMinutes: int, rating: num, posterUrl: str({ format: 'uri' }), updatedAt: str({ format: 'date-time' }), seasonCount: int }, ['showId', 'title']),
    labels: { showId: 'show.id', title: 'show.name', 'genres[]': 'show.genres[]', 'airDays[]': 'show.schedule.days[]', network: 'show.network.name', countryCode: 'show.network.country.code', premieredOn: 'show.premiered', episodeMinutes: ['show.averageRuntime', 'show.runtime'], rating: 'show.rating.average', posterUrl: ['show.image.medium', 'show.image.original'], updatedAt: 'show.updated', seasonCount: null },
  },
  {
    id: 'trial2-coingecko', family: 'unseen API', sample: 'trial2-coingecko.json',
    schema: S({ coinId: str(), ticker: str(), name: str(), priceUsd: num, marketCapUsd: num, change24hPct: num, rank: int, allTimeHighOn: str({ format: 'date' }), updatedAt: str({ format: 'date-time' }), logoUrl: str({ format: 'uri' }), priceHistory7d: { type: 'array', items: num }, holderCount: int }, ['coinId']),
    labels: { coinId: 'id', ticker: 'symbol', name: 'name', priceUsd: 'current_price', marketCapUsd: 'market_cap', change24hPct: 'price_change_percentage_24h', rank: 'market_cap_rank', allTimeHighOn: 'ath_date', updatedAt: 'last_updated', logoUrl: 'image', 'priceHistory7d[]': 'sparkline_in_7d.price[]', holderCount: null },
  },
];
