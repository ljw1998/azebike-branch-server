const { BadRequestError } = require('../utils/errors');

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY;
const PLACES_AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const PLACES_DETAIL_URL = 'https://places.googleapis.com/v1/places';

// Malaysian state enum values (must match the DB enum)
const MALAYSIAN_STATES = [
  'Johor', 'Kedah', 'Kelantan', 'Melaka', 'Negeri Sembilan', 'Pahang',
  'Perak', 'Perlis', 'Pulau Pinang', 'Sabah', 'Sarawak', 'Selangor',
  'Terengganu', 'WP Kuala Lumpur', 'WP Labuan', 'WP Putrajaya',
];

const GOOGLE_STATE_ALIASES = {
  'Federal Territory of Kuala Lumpur': 'WP Kuala Lumpur',
  'Wilayah Persekutuan Kuala Lumpur': 'WP Kuala Lumpur',
  'Kuala Lumpur': 'WP Kuala Lumpur',
  'Federal Territory of Labuan': 'WP Labuan',
  'Wilayah Persekutuan Labuan': 'WP Labuan',
  'Labuan': 'WP Labuan',
  'Federal Territory of Putrajaya': 'WP Putrajaya',
  'Wilayah Persekutuan Putrajaya': 'WP Putrajaya',
  'Putrajaya': 'WP Putrajaya',
  'Penang': 'Pulau Pinang',
  'Malacca': 'Melaka',
};

function normalizeMalaysianState(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (MALAYSIAN_STATES.includes(trimmed)) return trimmed;
  if (GOOGLE_STATE_ALIASES[trimmed]) return GOOGLE_STATE_ALIASES[trimmed];
  return null;
}

function parseAddressComponents(components = []) {
  const find = (...types) => {
    for (const t of types) {
      const hit = components.find(c => Array.isArray(c.types) && c.types.includes(t));
      if (hit) return hit.longText || hit.shortText || null;
    }
    return null;
  };
  const rawState = find('administrative_area_level_1');
  return {
    postcode: find('postal_code'),
    city: find('locality', 'administrative_area_level_2', 'postal_town'),
    state: normalizeMalaysianState(rawState),
    state_raw: rawState,
  };
}

class GooglePlacesService {
  async autocomplete(input, { countryCode = 'MY' } = {}) {
    if (!input || input.length < 2) {
      throw new BadRequestError('Search input must be at least 2 characters');
    }

    if (!GOOGLE_MAPS_API_KEY) {
      throw new BadRequestError('Google Maps API key not configured');
    }

    const response = await fetch(PLACES_AUTOCOMPLETE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
      },
      body: JSON.stringify({
        input,
        includedRegionCodes: [countryCode],
        languageCode: 'en',
      }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new BadRequestError(err.error?.message || 'Places autocomplete failed');
    }

    const data = await response.json();

    return (data.suggestions || []).map(s => ({
      place_id: s.placePrediction?.placeId,
      description: s.placePrediction?.text?.text,
    }));
  }

  async getPlaceDetails(placeId) {
    if (!placeId) {
      throw new BadRequestError('Place ID is required');
    }

    if (!GOOGLE_MAPS_API_KEY) {
      throw new BadRequestError('Google Maps API key not configured');
    }

    const url = `${PLACES_DETAIL_URL}/${placeId}`;
    const response = await fetch(url, {
      headers: {
        'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
        'X-Goog-FieldMask': 'displayName,formattedAddress,location,addressComponents',
      },
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new BadRequestError(err.error?.message || 'Place details fetch failed');
    }

    const place = await response.json();
    const parsed = parseAddressComponents(place.addressComponents);

    return {
      name: place.displayName?.text,
      address: place.formattedAddress,
      latitude: place.location?.latitude,
      longitude: place.location?.longitude,
      postcode: parsed.postcode,
      city: parsed.city,
      state: parsed.state,
      state_raw: parsed.state_raw,
    };
  }
}

module.exports = new GooglePlacesService();
