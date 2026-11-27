// These city centres label nearby fixes. Forecasts always use the selected coordinates.
export const places = {
  Delhi: { name: 'Delhi', country: 'India', latitude: 28.65195, longitude: 77.23149 },
  Vijayawada: { name: 'Vijayawada', country: 'India', latitude: 16.50617, longitude: 80.64801 },
  Hyderabad: { name: 'Hyderabad', country: 'India', latitude: 17.38405, longitude: 78.45636 },
  Bengaluru: { name: 'Bengaluru', country: 'India', latitude: 12.97194, longitude: 77.59369 },
};

export function placeFromPosition(coords) {
  if (
    !Number.isFinite(coords?.latitude) ||
    Math.abs(coords.latitude) > 90 ||
    !Number.isFinite(coords?.longitude) ||
    Math.abs(coords.longitude) > 180
  ) {
    throw new Error('Location has invalid coordinates.');
  }
  const latitude = Number(coords.latitude.toFixed(1));
  const longitude = Number(coords.longitude.toFixed(1));
  const longitudeScale = Math.cos((latitude * Math.PI) / 180);
  const near = Object.values(places).find(
    (city) => Math.hypot(latitude - city.latitude, (longitude - city.longitude) * longitudeScale) < 0.2
  );
  return {
    name: near ? 'Near ' + near.name : 'Your area',
    country: near?.country,
    latitude,
    longitude,
    fromDevice: true,
  };
}

export function locate(geolocation) {
  return new Promise((resolve, reject) => {
    if (!geolocation) {
      reject(new Error('Location is unavailable in this browser. Search for a city below.'));
      return;
    }
    geolocation.getCurrentPosition(
      (position) => {
        try {
          resolve(placeFromPosition(position.coords));
        } catch (error) {
          reject(error);
        }
      },
      (error) => {
        const messages = {
          1: 'Location access was denied. Allow it in site settings, or search for a city.',
          2: 'Your device could not determine its location. Try again or search for a city.',
          3: 'The location request timed out. Try again or search for a city.',
        };
        reject(new Error(messages[error.code] ?? 'Location is unavailable. Search for a city.'));
      },
      { enableHighAccuracy: false, maximumAge: 300000, timeout: 10000 }
    );
  });
}

// A native permission prompt cannot be cancelled. Ignore its callbacks after another selection.
export function locationPicker({ request, onPlace, onStatus }) {
  let revision = 0;
  function cancel() {
    revision++;
    onStatus('', false);
  }
  async function useDevice() {
    const ticket = ++revision;
    onStatus('Waiting for your device location…', true);
    try {
      const place = await request();
      if (revision !== ticket) return;
      onStatus('', false);
      onPlace(place);
    } catch (error) {
      if (revision === ticket) onStatus(error.message, false);
    }
  }
  return { cancel, useDevice };
}

// Resolve an exact Indian PIN code using the postal-area index.
export function placeFromPin(pin, index) {
  if (!/^[1-9][0-9]{5}$/.test(pin)) return null;

  const entry = index?.[pin];

  if (!Array.isArray(entry) || entry.length !== 5) return null;

  const [office, district, state, latitude, longitude] = entry;

  if (!validPostalCoordinates(latitude, longitude)) return null;

  return {
    name: office + ' · PIN ' + pin,
    admin1: [district, state].filter(Boolean).join(', '),
    country: 'India',
    latitude,
    longitude,
    pincode: pin,
  };
}

/** Validate representative coordinates in the Indian postal directory. */
function validPostalCoordinates(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= 6 &&
    latitude <= 38 &&
    longitude >= 68 &&
    longitude <= 98
  );
}
