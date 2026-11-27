import { $, element, status } from './dom.mjs';
import {
  activities,
  compare,
  explainFinderResult,
  exposureAttribution,
  exposureImpact,
  indoorSetups,
  reading,
  recommendations,
  transportModes,
} from './logic.mjs';

function choiceFromControls() {
  return {
    activity: $('activity').value,
    sensitive: $('household').value === 'sensitive',
    transport: $('transport').value,
    indoor: $('indoor').value,
    fixed: $('schedule').value === 'fixed',
  };
}

function syncControls(fixed, hours, clearFinder) {
  $('windowControls').hidden = fixed;
  $('earliestStart').disabled = fixed || !hours.length;
  $('backBy').disabled = fixed || !hours.length;
  $('findLower').disabled = fixed || !hours.length || !$('altDuration').validity.valid;
  if (fixed) {
    $('alternative').value = $('usual').value;
    clearFinder();
  }
  $('alternative').disabled = fixed || $('alternative').options.length < 2;
  for (const id of ['duration', 'altDuration']) {
    $(id).setAttribute('aria-invalid', String(!$(id).validity.valid));
  }
}

function readInputs(forecast, clearFinder) {
  const choice = choiceFromControls();
  const hours = forecast?.hours ?? [];
  syncControls(choice.fixed, hours, clearFinder);
  return {
    choice,
    hours,
    usualTime: $('usual').value,
    altTime: $('alternative').value,
    usualMinutes: $('duration').valueAsNumber,
    alternativeMinutes: $('altDuration').valueAsNumber,
    inputsValid: $('duration').validity.valid && $('altDuration').validity.valid,
    earliestStart: $('earliestStart').value,
    backBy: $('backBy').value,
  };
}

function compareInput(hours, time, minutes, valid) {
  return time && valid ? compare(hours, time, minutes) : null;
}

/** Calculate both outings without coupling the calculation to the DOM. */
export function comparePlannerInputs(input) {
  const { hours, usualTime, altTime, usualMinutes, alternativeMinutes, inputsValid } = input;
  return {
    usual: compareInput(hours, usualTime, usualMinutes, inputsValid),
    alternative: compareInput(hours, altTime, alternativeMinutes, inputsValid),
    identical: usualTime === altTime && usualMinutes === alternativeMinutes,
  };
}

function basePlan(input, time) {
  const { choice, usualMinutes, alternativeMinutes, usualTime, altTime } = input;
  return {
    activity: activities[choice.activity],
    household: choice.sensitive ? 'Sensitive household' : 'General household',
    fixed: choice.fixed,
    travel: transportModes[choice.transport],
    indoor: indoorSetups[choice.indoor],
    usualMinutes,
    alternativeMinutes,
    usual: usualTime ? time(Number(usualTime), true) : 'Unavailable',
    alternative: altTime ? time(Number(altTime), true) : 'Unavailable',
  };
}

function comparisonText(usual, alternative) {
  const delta = usual.aqi - alternative.aqi;
  if (delta === 0) return 'Both outings have the same forecast peak AQI.';
  const points = Math.abs(delta);
  return `The alternative peaks ${points} US AQI point${points === 1 ? '' : 's'} ${delta > 0 ? 'lower' : 'higher'}.`;
}

function attribution(input, altTime = input.altTime, altMinutes = input.alternativeMinutes) {
  return exposureAttribution({
    usualTime: input.usualTime,
    usualMinutes: input.usualMinutes,
    altTime,
    altMinutes,
  });
}

function manualPlan(input, metrics, time) {
  const { usual, alternative } = metrics;
  return {
    ...basePlan(input, time),
    usualPeakAqi: usual.aqi,
    alternativePeakAqi: alternative.aqi,
    comparison: comparisonText(usual, alternative),
    impact: exposureImpact(usual.pm25Minutes, alternative.pm25Minutes),
    attribution: attribution(input),
  };
}

function finderDetails(input, finder, note, time) {
  const { best } = finder;
  return {
    earliestStart: time(Number(input.earliestStart), true),
    backBy: time(Number(input.backBy), true),
    chosenStart: time(best.time, true),
    chosenEnd: time(best.end, true),
    durationMinutes: best.minutes,
    peakAqi: best.aqi,
    pm25Minutes: Number(best.pm25Minutes.toFixed(1)),
    matchesUsualPlan: finder.matchesUsualPlan,
    tiedCount: finder.tiedOnExposure.length,
    headline: note.headline,
    comparisonWithUsual: note.comparison,
    reason: note.reason,
  };
}

function optimizedPlan(input, usual, finder, note, time) {
  const { best } = finder;
  return {
    ...basePlan(input, time),
    alternativeMinutes: best.minutes,
    alternative: time(best.time, true),
    usualPeakAqi: usual?.aqi ?? null,
    alternativePeakAqi: best.aqi,
    comparison: note.comparison,
    impact: usual
      ? exposureImpact(usual.pm25Minutes, best.pm25Minutes)
      : 'Your usual outing falls beyond complete forecast hours, so a direct exposure percentage is unavailable.',
    attribution: usual ? attribution(input, best.time, best.minutes) : '',
    finder: finderDetails(input, finder, note, time),
  };
}

function numberCard(label, number) {
  const card = element('div');
  card.append(element('span', label), element('strong', String(number)));
  return card;
}

function calculationDetails(text) {
  const details = element('details');
  details.append(
    element('summary', 'How the estimate is calculated'),
    element(
      'p',
      `We multiply each hourly regional forecast PM2.5 estimate by minutes spent outside and add the results. ${text} Personal exposure also depends on the route, indoor air and breathing rate.`
    )
  );
  return details;
}

function renderManual(plan, metrics, formatNumber) {
  const { usual, alternative } = metrics;
  const cards = element('div', '', 'numbers');
  cards.append(numberCard('Usual peak AQI', usual.aqi), numberCard('Alternative peak AQI', alternative.aqi));
  const box = $('comparison');
  box.replaceChildren(
    cards,
    element('p', plan.comparison),
    element('p', plan.impact, 'plain-impact'),
    element('p', plan.attribution)
  );
  if (reading(usual.pm25Minutes) && reading(alternative.pm25Minutes)) {
    box.append(
      calculationDetails(
        `Usual: ${formatNumber(usual.pm25Minutes)}. Alternative: ${formatNumber(alternative.pm25Minutes)} µg·min/m³.`
      )
    );
  }
}

function renderOptimized(plan, usual, best, formatNumber) {
  const cards = element('div', '', 'numbers');
  if (usual) cards.append(numberCard('Usual peak AQI', usual.aqi));
  cards.append(numberCard('Chosen peak AQI', best.aqi), numberCard('Chosen duration', `${best.minutes} min`));
  const { chosenStart, chosenEnd, reason } = plan.finder;
  const box = $('comparison');
  box.replaceChildren(
    cards,
    element('p', `Chosen local time: ${chosenStart} – ${chosenEnd} (${best.minutes} min outdoors).`, 'plain-impact'),
    element('p', plan.comparison),
    element('p', reason)
  );
  if (reading(best.pm25Minutes)) {
    const prior = usual && reading(usual.pm25Minutes) ? `Usual: ${formatNumber(usual.pm25Minutes)}. ` : '';
    box.append(calculationDetails(`${prior}Chosen window: ${formatNumber(best.pm25Minutes)} µg·min/m³.`));
  }
}

function incompleteMessage(forecast, input, identical) {
  if (!forecast) return 'Choose a location with an available forecast.';
  if (!input.inputsValid) return 'Enter a whole number from 1 to 120 for both outdoor durations.';
  if (!identical)
    return 'Part of an outing falls beyond available forecast hours. Try an earlier time or a shorter outing.';
  return input.choice.fixed
    ? 'Keep the pickup or departure time and change the alternative minutes outdoors.'
    : 'Change a start time or outdoor duration to compare the outings.';
}

function finderNoteFor(input, finder, time, formatNumber) {
  if (input.choice.fixed || !finder) return null;
  const aqiThreshold = input.choice.sensitive || input.choice.activity === 'school' ? 100 : 150;
  return explainFinderResult(finder, { formatTime: (stamp) => time(stamp, true), formatNumber, aqiThreshold });
}

function renderFinderStatus(finder, note, time) {
  const node = $('finderStatus');
  if (!note) {
    node.classList.remove('is-error');
    status('finderStatus', '');
    return;
  }
  const isOk = finder.status === 'ok' && Boolean(finder.best);
  node.classList.toggle('is-error', !isOk);
  const message = isOk
    ? `${note.headline}: ${time(finder.best.time, true)} for ${finder.best.minutes} min (peak US AQI ${finder.best.aqi}). ${note.comparison}`
    : `${note.headline}. ${note.reason}`;
  status('finderStatus', message);
}

function planCard(action) {
  const card = element('article', '', 'card');
  card.append(
    element('p', action.kind, 'action-kind'),
    element('h3', action.name),
    element('p', action.action),
    element('p', action.impact, 'impact')
  );
  return card;
}

function renderActions(choice, metrics, activeFinder, current) {
  const values = [metrics.usual?.aqi, metrics.alternative?.aqi, activeFinder?.best?.aqi, current?.us_aqi].filter(
    reading
  );
  const actions = values.length ? recommendations({ ...choice, aqi: Math.max(...values) }) : [];
  $('actions').replaceChildren(
    ...(actions.length
      ? actions.map(planCard)
      : [element('p', 'Recommendations appear when the forecast is available.', 'muted')])
  );
  return actions;
}

function buildAndRenderPlan(context) {
  const { input, metrics, activeFinder, note, forecast, time, formatNumber } = context;
  const { usual, alternative, identical } = metrics;
  if (activeFinder && alternative) {
    const plan = optimizedPlan(input, usual, activeFinder, note, time);
    renderOptimized(plan, usual, activeFinder.best, formatNumber);
    return plan;
  }
  if (!usual || !alternative || identical) {
    $('comparison').replaceChildren(element('p', incompleteMessage(forecast, input, identical)));
    return null;
  }
  const plan = manualPlan(input, metrics, time);
  renderManual(plan, metrics, formatNumber);
  return plan;
}

/** Coordinate planner input, calculation and rendering; return the current plan. */
export function renderPlanner({ forecast, finder, clearFinder, locationTime: time, formatNumber }) {
  const input = readInputs(forecast, clearFinder);
  const metrics = comparePlannerInputs(input);
  const note = finderNoteFor(input, finder, time, formatNumber);
  renderFinderStatus(finder, note, time);
  const activeFinder = !input.choice.fixed && finder?.status === 'ok' && input.inputsValid ? finder : null;
  const plan = buildAndRenderPlan({ input, metrics, activeFinder, note, forecast, time, formatNumber });
  $('share').disabled = !plan;
  const actions = renderActions(input.choice, metrics, activeFinder, forecast?.current);
  return { plan, actions };
}
