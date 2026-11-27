import { activities, categoryOf, compare, crossesMidnight, explainFinderResult, exposureAttribution, exposureImpact, findLowerExposureTime, forecastFrom, indoorSetups, reading, recommendations, transportModes } from './logic.mjs';
import { locate, locationPicker, places, placeFromPin } from './location.mjs';
import { createAssistant } from './assistant.mjs';

const $ = id => document.getElementById(id);
const byName = place => [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(', ');
const formatNumber = number => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(number);
let pinIndex = null;
const ui = {
  place: places.Delhi, forecast: null, actions: [], plan: null, finder: null, request: null,
  searches: null
};
const locationTime = (stamp, full = false) => new Intl.DateTimeFormat('en-IN', {
  timeZone: ui.forecast.timezone, ...(full ? { weekday: 'short', month: 'short', day: 'numeric' } : {}),
  hour: 'numeric', minute: '2-digit'
}).format(stamp * 1000);

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}
function status(id, value) {
  $(id).textContent = value;
  $(id).hidden = !value;
}
const device = locationPicker({
  request: () => locate(navigator.geolocation),
  onPlace: place => loadPlace(place, true),
  onStatus(message, busy) {
    status('geoStatus', message);
    $('locate').disabled = busy;
  }
});

const assistant = createAssistant({
  question: $('question'), button: $('askButton'), cancelButton: $('cancelAi'), form: $('ask'),
  showStatus: message => status('aiStatus', message), showAnswer: message => status('answer', message),
  context: () => ui.plan && ({
    place: byName(ui.place), plan: ui.plan, actions: ui.actions
  })
});

async function getJson(base, params, signal) {
  const url = new URL(base);
  url.search = new URLSearchParams(params);
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
  if (!response.ok) throw new Error('Provider request failed.');
  return response.json();
}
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
  status('placeDetail', place.fromDevice
    ? 'Device location · rounded area ' + place.latitude.toFixed(1) + '°, ' + place.longitude.toFixed(1) + '°'
    : place.pincode
      ? 'India Post PIN ' + place.pincode +
        ' · Representative postal-area location'
      : '');
  clearForecast();
  $('chart').replaceChildren(element('p', 'Loading forecast…'));
  status('forecastStatus', 'Requesting live model data for ' + place.name + '…');
  $('refresh').disabled = true;
  if (jump) $('forecast').scrollIntoView();
  try {
    const data = await getJson('https://air-quality-api.open-meteo.com/v1/air-quality', {
      latitude: place.latitude, longitude: place.longitude, timeformat: 'unixtime', timezone: 'auto',
      current: 'us_aqi,pm2_5,pm10', hourly: 'us_aqi,pm2_5', forecast_days: 3
    }, controller.signal);
    if (ui.request !== controller) return;
    ui.forecast = forecastFrom(data);
    renderForecast();
    status('forecastStatus', '');
  } catch {
    if (ui.request === controller) {
      clearForecast();
      $('category').textContent = 'Unavailable';
      status('forecastStatus', 'The air-quality source could not be reached or returned incomplete data. Try refreshing.');
    }
  } finally {
    if (ui.request === controller) $('refresh').disabled = false;
  }
}

function svgNode(tag, attributes, content) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  if (content) node.textContent = content;
  return node;
}
function renderChart(hours) {
  const valid = hours.filter(hour => reading(hour.aqi));
  const low = valid.reduce((best, hour) => hour.aqi < best.aqi ? hour : best);
  const peak = Math.max(...valid.map(hour => hour.aqi));
  const max = Math.max(50, Math.ceil(peak / 50) * 50);
  const width = 620;
  const start = hours[0].time;
  const x = time => 40 + (time - start) / (23 * 3600) * (width - 55);
  const y = aqi => 147 - aqi / max * 134;
  const graph = svgNode('svg', { viewBox: '0 0 620 174', 'aria-hidden': 'true' });
  [0, max / 2, max].forEach(value => graph.append(
    svgNode('line', { x1: 40, x2: 605, y1: y(value), y2: y(value), class: 'grid' }),
    svgNode('text', { x: 32, y: y(value) + 4, 'text-anchor': 'end' }, String(value))
  ));
  [0, 5, 11, 17, 23].forEach((offset, index) => {
    const time = start + offset * 3600;
    graph.append(svgNode('text', {
      x: x(time), y: 169, 'text-anchor': index === 4 ? 'end' : index === 0 ? 'start' : 'middle'
    }, locationTime(time)));
  });
  let previous = null;
  const path = valid.map(hour => {
    const prefix = previous !== null && hour.time - previous === 3600 ? 'L' : 'M';
    previous = hour.time;
    return `${prefix}${x(hour.time)},${y(hour.aqi)}`;
  }).join(' ');
  graph.append(svgNode('path', { d: path, class: 'curve' }),
    svgNode('circle', { cx: x(low.time), cy: y(low.aqi), r: 5, class: 'dot' }));
  const midnightCrossed = crossesMidnight(hours, ui.forecast.timezone);
  $('chart').replaceChildren(graph);
  $('chart').setAttribute('aria-label', `Forecast from ${low.aqi} to ${peak} US AQI. Lowest value at ${locationTime(low.time, true)}.`);
  status('lowBadge', 'Low ' + low.aqi + ' · ' + locationTime(low.time, midnightCrossed));
  $('hourDetails').hidden = false;
  $('hourList').replaceChildren(...hours.map(hour => element('span',
    locationTime(hour.time, midnightCrossed) + ' · ' + (reading(hour.aqi) ? hour.aqi : 'Unavailable'))));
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
  for (const [id, key] of [['pm25', 'pm2_5'], ['pm10', 'pm10']]) {
    $(id).textContent = reading(current[key]) ? formatNumber(current[key]) + ' µg/m³' : '—';
  }
  renderChart(hours);
  const valid = hours.filter(hour => reading(hour.aqi));
  for (const id of ['usual', 'alternative']) {
    $(id).replaceChildren(...valid.map(hour => {
      const option = element('option', locationTime(hour.time, true) + ' · AQI ' + hour.aqi);
      option.value = hour.time;
      return option;
    }));
    $(id).disabled = valid.length < 2;
  }
  if (valid.length > 1) {
    const candidates = valid.slice(1);
    const dayHours = new Intl.DateTimeFormat('en-GB', {
      timeZone: ui.forecast.timezone, hour: '2-digit', hourCycle: 'h23'
    });
    const daytime = candidates.filter(hour => {
      const localHour = Number(dayHours.format(hour.time * 1000));
      return localHour >= 6 && localHour <= 21;
    });
    const ranked = (daytime.length ? daytime : candidates).sort((a, b) => a.aqi - b.aqi);
    $('alternative').value = ranked[0].time;
  }
  $('earliestStart').replaceChildren(...hours.map(hour => {
    const option = element('option', locationTime(hour.time, true));
    option.value = hour.time;
    return option;
  }));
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
  renderPlan();
}

function planCard(action) {
  const card = element('article', '', 'card');
  card.append(element('p', action.kind, 'action-kind'), element('h3', action.name), element('p', action.action), element('p', action.impact, 'impact'));
  return card;
}
function numberCard(label, number) {
  const card = element('div');
  card.append(element('span', label), element('strong', number));
  return card;
}
function renderPlan() {
  assistant.reset();
  ui.plan = null;
  status('shareStatus', '');
  const fixed = $('schedule').value === 'fixed';
  const choice = {
    activity: $('activity').value, sensitive: $('household').value === 'sensitive',
    transport: $('transport').value, indoor: $('indoor').value, fixed
  };
  const usualMinutes = $('duration').valueAsNumber;
  const alternativeMinutes = $('altDuration').valueAsNumber;
  const inputsValid = $('duration').validity.valid && $('altDuration').validity.valid;
  const { hours = [], current } = ui.forecast ?? {};
  $('windowControls').hidden = fixed;
  $('earliestStart').disabled = fixed || !hours.length;
  $('backBy').disabled = fixed || !hours.length;
  $('findLower').disabled = fixed || !hours.length || !$('altDuration').validity.valid;

  const usualTime = $('usual').value;
  if (fixed) {
    $('alternative').value = usualTime;
    clearFinder();
  }
  const altTime = $('alternative').value;
  $('alternative').disabled = fixed || $('alternative').options.length < 2;
  const usual = usualTime && inputsValid ? compare(hours, usualTime, usualMinutes) : null;
  const alternative = altTime && inputsValid ? compare(hours, altTime, alternativeMinutes) : null;
  const identical = usualTime === altTime && usualMinutes === alternativeMinutes;

  const aqiThreshold = (choice.sensitive || choice.activity === 'school') ? 100 : 150;
  const finderNote = !fixed && ui.finder ? explainFinderResult(ui.finder, {
    formatTime: stamp => locationTime(stamp, true),
    formatNumber,
    aqiThreshold
  }) : null;
  if (finderNote) {
    const isOk = ui.finder.status === 'ok' && ui.finder.best;
    $('finderStatus').classList.toggle('is-error', !isOk);
    const announcement = isOk
      ? `${finderNote.headline}: ${locationTime(ui.finder.best.time, true)} for ${ui.finder.best.minutes} min (peak US AQI ${ui.finder.best.aqi}). ${finderNote.comparison}`
      : `${finderNote.headline}. ${finderNote.reason}`;
    status('finderStatus', announcement);
  } else {
    $('finderStatus').classList.remove('is-error');
    status('finderStatus', '');
  }

  const activeFinder = !fixed && ui.finder?.status === 'ok' && inputsValid ? ui.finder : null;
  const values = [usual?.aqi, alternative?.aqi, activeFinder?.best?.aqi, current?.us_aqi].filter(reading);
  const box = $('comparison');
  $('share').disabled = true;

  if (activeFinder && alternative) {
    const best = activeFinder.best;
    const comparison = finderNote.comparison;
    const impact = usual ? exposureImpact(usual.pm25Minutes, best.pm25Minutes)
      : 'Your usual outing falls beyond complete forecast hours, so a direct exposure percentage is unavailable.';
    const attribution = usual ? exposureAttribution({
      usualTime, usualMinutes, altTime: best.time, altMinutes: best.minutes
    }) : '';
    const peakCards = element('div', '', 'numbers');
    if (usual) {
      peakCards.append(numberCard('Usual peak AQI', String(usual.aqi)));
    }
    peakCards.append(
      numberCard('Chosen peak AQI', String(best.aqi)),
      numberCard('Chosen duration', `${best.minutes} min`)
    );
    const chosenLabel = locationTime(best.time, true);
    const endLabel = locationTime(best.end, true);
    const nodes = [
      peakCards,
      element('p', `Chosen local time: ${chosenLabel} – ${endLabel} (${best.minutes} min outdoors).`, 'plain-impact'),
      element('p', comparison),
      element('p', finderNote.reason)
    ];
    if (reading(best.pm25Minutes)) {
      const details = element('details');
      const usualCalc = usual && reading(usual.pm25Minutes)
        ? ` Usual: ${formatNumber(usual.pm25Minutes)}.` : '';
      details.append(element('summary', 'How the estimate is calculated'), element('p',
        `We multiply each hourly regional forecast PM2.5 estimate by minutes spent outside and add the results.${usualCalc} Chosen window: ${formatNumber(best.pm25Minutes)} µg·min/m³. Personal exposure also depends on the route, indoor air and breathing rate.`));
      nodes.push(details);
    }
    box.replaceChildren(...nodes);
    ui.plan = {
      activity: activities[choice.activity],
      household: choice.sensitive ? 'Sensitive household' : 'General household',
      fixed,
      travel: transportModes[choice.transport],
      indoor: indoorSetups[choice.indoor],
      usualMinutes,
      alternativeMinutes: best.minutes,
      usual: usualTime ? locationTime(Number(usualTime), true) : 'Unavailable',
      alternative: chosenLabel,
      usualPeakAqi: usual?.aqi ?? null,
      alternativePeakAqi: best.aqi,
      comparison,
      impact,
      attribution,
      finder: {
        earliestStart: locationTime(Number($('earliestStart').value), true),
        backBy: locationTime(Number($('backBy').value), true),
        chosenStart: chosenLabel,
        chosenEnd: endLabel,
        durationMinutes: best.minutes,
        peakAqi: best.aqi,
        pm25Minutes: Number(best.pm25Minutes.toFixed(1)),
        matchesUsualPlan: activeFinder.matchesUsualPlan,
        tiedCount: activeFinder.tiedOnExposure.length,
        headline: finderNote.headline,
        comparisonWithUsual: comparison,
        reason: finderNote.reason
      }
    };
    $('share').disabled = false;
  } else if (!usual || !alternative || identical) {
    const message = !ui.forecast ? 'Choose a location with an available forecast.'
      : !inputsValid ? 'Enter a whole number from 1 to 120 for both outdoor durations.'
      : identical ? (fixed ? 'Keep the pickup or departure time and change the alternative minutes outdoors.' :
          'Change a start time or outdoor duration to compare the outings.')
      : 'Part of an outing falls beyond available forecast hours. Try an earlier time or a shorter outing.';
    box.replaceChildren(element('p', message));
  } else {
    const delta = usual.aqi - alternative.aqi;
    const comparison = delta === 0 ? 'Both outings have the same forecast peak AQI.'
      : `The alternative peaks ${Math.abs(delta)} US AQI point${Math.abs(delta) === 1 ? '' : 's'} ${delta > 0 ? 'lower' : 'higher'}.`;
    const impact = exposureImpact(usual.pm25Minutes, alternative.pm25Minutes);
    const attribution = exposureAttribution({
      usualTime, usualMinutes, altTime, altMinutes: alternativeMinutes
    });
    const peakCards = element('div', '', 'numbers');
    peakCards.append(numberCard('Usual peak AQI', String(usual.aqi)), numberCard('Alternative peak AQI', String(alternative.aqi)));
    box.replaceChildren(peakCards, element('p', comparison), element('p', impact, 'plain-impact'), element('p', attribution));
    if (reading(usual.pm25Minutes) && reading(alternative.pm25Minutes)) {
      const details = element('details');
      details.append(element('summary', 'How the estimate is calculated'), element('p',
        `We multiply each hourly regional forecast PM2.5 estimate by minutes spent outside and add the results. Usual: ${formatNumber(usual.pm25Minutes)}. Alternative: ${formatNumber(alternative.pm25Minutes)} µg·min/m³. Personal exposure also depends on the route, indoor air and breathing rate.`));
      box.append(details);
    }
    ui.plan = {
      activity: activities[choice.activity], household: choice.sensitive ? 'Sensitive household' : 'General household',
      fixed, travel: transportModes[choice.transport], indoor: indoorSetups[choice.indoor],
      usualMinutes, alternativeMinutes, usual: locationTime(Number(usualTime), true), alternative: locationTime(Number(altTime), true),
      usualPeakAqi: usual.aqi, alternativePeakAqi: alternative.aqi, comparison, impact, attribution
    };
    $('share').disabled = false;
  }
  ui.actions = values.length ? recommendations({ ...choice, aqi: Math.max(...values) }) : [];
  $('actions').replaceChildren(...(ui.actions.length ? ui.actions.map(planCard)
    : [element('p', 'Recommendations appear when the forecast is available.', 'muted')]));
  assistant.sync();
}

$('search').addEventListener('submit', async event => {
  event.preventDefault();
  device.cancel();
  ui.searches?.abort();
  const query = $('city').value.trim();
  $('results').hidden = true;
  if (query.length < 2) return status('searchStatus', 'Enter at least two characters.');
  const controller = new AbortController();
  ui.searches = controller;
  const isPin = /^[0-9]{6}$/.test(query);

  status('searchStatus', isPin
    ? 'Looking up Indian PIN code…'
    : 'Searching locations…');

  try {
    if (isPin) {
      if (!pinIndex) {
        const response = await fetch(
          new URL('./india-pincodes.json', import.meta.url),
          { signal: controller.signal }
        );

        if (!response.ok)
          throw new Error('PIN-code directory unavailable');

        pinIndex = await response.json();
      }

      if (controller.signal.aborted ||
          ui.searches !== controller) return;

      const place = placeFromPin(query, pinIndex);

      if (!place) {
        return status('searchStatus',
          'PIN code not found in the postal directory. Try a nearby town or use your location.');
      }

      loadPlace(place, true);
      return;
    }

    const data = await getJson('https://geocoding-api.open-meteo.com/v1/search', {
      name: query, count: 6, language: 'en', format: 'json'
    }, controller.signal);
    if (controller.signal.aborted) return;
    if (!data.results?.length) return status('searchStatus', 'No matching locations. Try a nearby town, an Indian PIN code or a different spelling.');
    status('searchStatus', 'Select a city');
    $('results').replaceChildren(...data.results.map(place => {
      const button = element('button', byName(place), 'secondary');
      button.addEventListener('click', () => loadPlace(place, true));
      return button;
    }));
    $('results').hidden = false;
  } catch {
    if (!controller.signal.aborted) status('searchStatus', 'Location search is temporarily unavailable. Try again or use your location.');
  }
});
$('locate').addEventListener('click', () => {
  ui.searches?.abort();
  status('searchStatus', '');
  $('results').hidden = true;
  device.useDevice();
});
document.querySelectorAll('[data-city]').forEach(button => button.addEventListener('click', () => loadPlace(places[button.dataset.city], true)));
$('refresh').addEventListener('click', () => loadPlace(ui.place));
$('schedule').addEventListener('change', () => {
  clearFinder();
  if ($('schedule').value === 'fixed' && $('altDuration').value === $('duration').value && $('duration').valueAsNumber > 1) {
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
    now: Date.now() / 1000
  });
  if (ui.finder.status === 'ok' && ui.finder.best) {
    $('alternative').value = String(ui.finder.best.time);
  }
  renderPlan();
});
$('share').addEventListener('click', async () => {
  if (!ui.plan) return;
  const plan = ui.plan;
  const lines = [
    `Airshift · ${byName(ui.place)}`, `${plan.activity} · ${plan.household}`,
    plan.usualPeakAqi !== null
      ? `Usual: ${plan.usual} · ${plan.usualMinutes} min outside (peak US AQI ${plan.usualPeakAqi})`
      : `Usual: ${plan.usual} · ${plan.usualMinutes} min outside (beyond available forecast)`,
    `Alternative: ${plan.alternative} · ${plan.alternativeMinutes} min outside (peak US AQI ${plan.alternativePeakAqi})`
  ];
  if (plan.finder) {
    lines.push(
      `Availability window: ${plan.finder.earliestStart} to ${plan.finder.backBy}`,
      `Chosen lower-exposure start: ${plan.finder.chosenStart} – ${plan.finder.chosenEnd} · ${plan.finder.durationMinutes} min outside (peak US AQI ${plan.finder.peakAqi}, ${plan.finder.pm25Minutes} µg·min/m³)`,
      plan.comparison,
      plan.finder.reason
    );
  } else {
    lines.push(plan.comparison, plan.impact, ...(plan.attribution ? [plan.attribution] : []));
  }
  lines.push(
    ...ui.actions.map(item => item.name + '. ' + item.action + ' ' + item.impact),
    'Regional forecast estimates via Open-Meteo / CAMS. Recheck before changing plans.'
  );
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    status('shareStatus', 'Plan copied. You can paste it into a family or community chat.');
  } catch {
    status('shareStatus', 'Clipboard access was blocked by your browser.');
  }
});
assistant.check();
loadPlace(places.Delhi);
