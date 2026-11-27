import { $, element, status } from './dom.mjs';
import { renderChart } from './chart.mjs';
import { formatSharePlan } from './share-plan.mjs';
import { requestJson as getJson } from './network.mjs';
import { categoryOf, findLowerExposureTime, forecastFrom, reading } from './logic.mjs';
import { renderPlanner } from './planner.mjs';
import { locate, locationPicker, places, placeFromPin } from './location.mjs';
import { createAssistant } from './assistant.mjs';

const byName = (place) => [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(', ');
const formatNumber = (number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(number);
let pinIndex = null;
const ui = {
  place: places.Delhi,
  forecast: null,
  actions: [],
  plan: null,
  finder: null,
  request: null,
  searches: null,
};
const locationTime = (stamp, full = false) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: ui.forecast.timezone,
    ...(full ? { weekday: 'short', month: 'short', day: 'numeric' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  }).format(stamp * 1000);

const device = locationPicker({
  request: () => locate(navigator.geolocation),
  onPlace: (place) => loadPlace(place, true),
  onStatus(message, busy) {
    status('geoStatus', message);
    $('locate').disabled = busy;
  },
});

const assistant = createAssistant({
  question: $('question'),
  button: $('askButton'),
  cancelButton: $('cancelAi'),
  form: $('ask'),
  showStatus: (message) => status('aiStatus', message),
  showAnswer: (message) => status('answer', message),
  context: () =>
    ui.plan && {
      place: byName(ui.place),
      plan: ui.plan,
      actions: ui.actions,
    },
});

function clearFinder() {
  ui.finder = null;
  $('finderStatus')?.classList.remove('is-error');
  status('finderStatus', '');
}
function clearForecast() {
  ui.forecast = null;
  clearFinder();
  assistant.reset();
  for (const id of ['aqi', 'pm25', 'pm10']) $(id).textContent = '—';
  $('category').textContent = 'Awaiting data';
  $('asOf').textContent = 'Current model estimate';
  document.querySelector('.aqi-card').style.removeProperty('--severity');
  $('chart').replaceChildren(element('p', 'Forecast unavailable'));
  $('chart').setAttribute('aria-label', 'Hourly forecast unavailable');
  $('lowBadge').hidden = true;
  $('hourDetails').hidden = true;
  for (const id of ['usual', 'alternative', 'earliestStart', 'backBy']) {
    $(id).replaceChildren();
    $(id).disabled = true;
  }
  $('findLower').disabled = true;
  renderPlan();
}
function renderPlaceDetail(place) {
  status(
    'placeDetail',
    place.fromDevice
      ? 'Device location · rounded area ' + place.latitude.toFixed(1) + '°, ' + place.longitude.toFixed(1) + '°'
      : place.pincode
        ? 'India Post PIN ' + place.pincode + ' · Representative postal-area location'
        : ''
  );
}

async function loadPlace(place, jump = false) {
  device.cancel();
  ui.request?.abort();
  ui.searches?.abort();
  const controller = new AbortController();
  ui.request = controller;
  ui.place = place;
  $('results').hidden = true;
  status('searchStatus', '');
  $('place').textContent = byName(place);
  renderPlaceDetail(place);
  clearForecast();
  $('chart').replaceChildren(element('p', 'Loading forecast…'));
  status('forecastStatus', 'Requesting live model data for ' + place.name + '…');
  $('refresh').disabled = true;
  if (jump) {
    $('forecast').scrollIntoView();
    $('forecast-title').focus({ preventScroll: true });
  }
  try {
    const data = await getJson(
      'https://air-quality-api.open-meteo.com/v1/air-quality',
      {
        latitude: place.latitude,
        longitude: place.longitude,
        timeformat: 'unixtime',
        timezone: 'auto',
        current: 'us_aqi,pm2_5,pm10',
        hourly: 'us_aqi,pm2_5',
        forecast_days: 3,
      },
      controller.signal
    );
    if (ui.request !== controller) return;
    ui.forecast = forecastFrom(data);
    renderForecast();
    status('forecastStatus', '');
  } catch {
    if (ui.request === controller) {
      clearForecast();
      $('category').textContent = 'Unavailable';
      status(
        'forecastStatus',
        'The air-quality source could not be reached or returned incomplete data. Try refreshing.'
      );
    }
  } finally {
    if (ui.request === controller) $('refresh').disabled = false;
  }
}

function renderForecast() {
  clearFinder();
  const { current, hours } = ui.forecast;
  $('asOf').textContent = 'Model estimate · ' + locationTime(current.time, true);
  if (reading(current.us_aqi)) {
    const [, label, color] = categoryOf(current.us_aqi);
    $('aqi').textContent = current.us_aqi;
    $('category').textContent = label;
    document.querySelector('.aqi-card').style.setProperty('--severity', color);
  } else {
    $('category').textContent = 'Current AQI unavailable';
  }
  for (const [id, key] of [
    ['pm25', 'pm2_5'],
    ['pm10', 'pm10'],
  ]) {
    $(id).textContent = reading(current[key]) ? formatNumber(current[key]) + ' µg/m³' : '—';
  }
  renderChart(hours, ui.forecast.timezone, locationTime);
  const valid = hours.filter((hour) => reading(hour.aqi));
  for (const id of ['usual', 'alternative']) {
    $(id).replaceChildren(
      ...valid.map((hour) => {
        const option = element('option', locationTime(hour.time, true) + ' · AQI ' + hour.aqi);
        option.value = hour.time;
        return option;
      })
    );
    $(id).disabled = valid.length < 2;
  }
  if (valid.length > 1) {
    const candidates = valid.slice(1);
    const dayHours = new Intl.DateTimeFormat('en-GB', {
      timeZone: ui.forecast.timezone,
      hour: '2-digit',
      hourCycle: 'h23',
    });
    const daytime = candidates.filter((hour) => {
      const localHour = Number(dayHours.format(hour.time * 1000));
      return localHour >= 6 && localHour <= 21;
    });
    const ranked = (daytime.length ? daytime : candidates).sort((a, b) => a.aqi - b.aqi);
    $('alternative').value = ranked[0].time;
  }
  renderForecastWindowControls(hours);
  renderPlan();
}

/** Populate the available start times and half-hour return deadlines. */
function renderForecastWindowControls(hours) {
  $('earliestStart').replaceChildren(
    ...hours.map((hour) => {
      const option = element('option', locationTime(hour.time, true));
      option.value = hour.time;
      return option;
    })
  );
  const deadlines = [];
  if (hours.length) {
    const firstDeadline = hours[0].time + 1800;
    const lastDeadline = hours[hours.length - 1].time + 3600;
    for (let t = firstDeadline; t <= lastDeadline; t += 1800) {
      const option = element('option', locationTime(t, true));
      option.value = t;
      deadlines.push(option);
    }
  }
  $('backBy').replaceChildren(...deadlines);
  if (hours.length) {
    $('earliestStart').value = String(hours[0].time);
    $('backBy').value = String(hours[hours.length - 1].time + 3600);
  }
}

function renderPlan() {
  assistant.reset();
  ui.plan = null;
  status('shareStatus', '');
  const result = renderPlanner({
    forecast: ui.forecast,
    finder: ui.finder,
    clearFinder,
    locationTime,
    formatNumber,
  });
  ui.plan = result.plan;
  ui.actions = result.actions;
  assistant.sync();
}

async function searchPostalCode(query, controller) {
  if (!pinIndex) {
    pinIndex = await getJson(new URL('./india-pincodes.json', import.meta.url), {}, controller.signal);
  }

  if (controller.signal.aborted || ui.searches !== controller) return;

  const place = placeFromPin(query, pinIndex);

  if (!place) {
    return status(
      'searchStatus',
      'PIN code not found in the postal directory. Try a nearby town or use your location.'
    );
  }

  await loadPlace(place, true);
}

async function searchCity(query, controller) {
  const data = await getJson(
    'https://geocoding-api.open-meteo.com/v1/search',
    { name: query, count: 6, language: 'en', format: 'json' },
    controller.signal
  );

  if (controller.signal.aborted || ui.searches !== controller) return;

  if (!Array.isArray(data?.results) || !data.results.length) {
    return status(
      'searchStatus',
      'No matching locations. Try a nearby town, an Indian PIN code or a different spelling.'
    );
  }

  status('searchStatus', 'Select a city');

  $('results').replaceChildren(
    ...data.results.map((place) => {
      const button = element('button', byName(place), 'secondary');
      button.addEventListener('click', () => loadPlace(place, true));
      return button;
    })
  );

  $('results').hidden = false;
}

async function searchLocation(event) {
  event.preventDefault();
  device.cancel();
  ui.searches?.abort();

  const query = $('city').value.trim();
  $('results').hidden = true;

  if (query.length < 2) {
    return status('searchStatus', 'Enter at least two characters.');
  }

  const controller = new AbortController();
  ui.searches = controller;
  const isPin = /^[0-9]{6}$/.test(query);

  status('searchStatus', isPin ? 'Looking up Indian PIN code…' : 'Searching locations…');

  try {
    if (isPin) {
      await searchPostalCode(query, controller);
    } else {
      await searchCity(query, controller);
    }
  } catch {
    if (!controller.signal.aborted && ui.searches === controller) {
      status('searchStatus', 'Location search is temporarily unavailable. Try again or use your location.');
    }
  }
}

$('search').addEventListener('submit', searchLocation);
$('locate').addEventListener('click', () => {
  ui.searches?.abort();
  status('searchStatus', '');
  $('results').hidden = true;
  device.useDevice();
});
document
  .querySelectorAll('[data-city]')
  .forEach((button) => button.addEventListener('click', () => loadPlace(places[button.dataset.city], true)));
$('refresh').addEventListener('click', () => loadPlace(ui.place));
$('schedule').addEventListener('change', () => {
  clearFinder();
  if (
    $('schedule').value === 'fixed' &&
    $('altDuration').value === $('duration').value &&
    $('duration').valueAsNumber > 1
  ) {
    $('altDuration').value = Math.max(1, Math.round($('duration').valueAsNumber / 2));
  }
  renderPlan();
});
for (const id of ['activity', 'household', 'indoor']) {
  $(id).addEventListener('change', renderPlan);
}
for (const id of ['usual', 'alternative', 'transport', 'earliestStart', 'backBy']) {
  $(id).addEventListener('change', () => {
    clearFinder();
    renderPlan();
  });
}
for (const id of ['duration', 'altDuration']) {
  $(id).addEventListener('input', () => {
    clearFinder();
    renderPlan();
  });
}
$('findLower').addEventListener('click', () => {
  if (!ui.forecast || $('schedule').value === 'fixed') return;
  const minutes = $('altDuration').valueAsNumber;
  if (!$('altDuration').validity.valid) {
    ui.finder = { status: 'invalid', best: null };
    renderPlan();
    return;
  }
  const usualMinutes = $('duration').validity.valid ? $('duration').valueAsNumber : null;
  ui.finder = findLowerExposureTime({
    hours: ui.forecast.hours,
    earliestStart: $('earliestStart').value,
    backBy: $('backBy').value,
    minutes,
    usualTime: $('usual').value,
    usualMinutes,
    now: Date.now() / 1000,
  });
  if (ui.finder.status === 'ok' && ui.finder.best) {
    $('alternative').value = String(ui.finder.best.time);
  }
  renderPlan();
});
$('share').addEventListener('click', async () => {
  if (!ui.plan) return;
  const plan = ui.plan;
  const message = formatSharePlan(byName(ui.place), plan, ui.actions);
  try {
    await navigator.clipboard.writeText(message);
    status('shareStatus', 'Plan copied. You can paste it into a family or community chat.');
  } catch {
    status('shareStatus', 'Clipboard access was blocked by your browser.');
  }
});
assistant.check();
loadPlace(places.Delhi);
