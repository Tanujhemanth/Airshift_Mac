export function evidenceFor({ place, plan, actions }) {
  const [routine, indoor, travel] = actions;
  const timingParts = [
    `${place}: ${plan.usual} for ${plan.usualMinutes} minutes versus ${plan.alternative} for ${plan.alternativeMinutes} minutes.`,
  ];
  if (plan.finder) {
    timingParts.push(
      `Availability window ${plan.finder.earliestStart} to ${plan.finder.backBy}: chosen start ${plan.finder.chosenStart} to ${plan.finder.chosenEnd} for ${plan.finder.durationMinutes} minutes (peak US AQI ${plan.finder.peakAqi}, ${plan.finder.pm25Minutes} µg·min/m³).`,
      plan.finder.comparisonWithUsual,
      plan.finder.reason
    );
  } else {
    timingParts.push(plan.comparison, plan.impact, plan.attribution);
  }
  return {
    timing: timingParts.filter(Boolean).join(' '),
    routine: routine.action + ' ' + routine.impact,
    home: indoor.action + ' ' + indoor.impact,
    travel: travel.action + ' ' + travel.impact,
  };
}

const normalize = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}%]+/gu, ' ')
    .trim();

// Only an excerpt that can be traced to this exact plan may select a passage.
export function supportedPassage(generated, passages) {
  const excerpt = normalize(generated);
  if (excerpt.split(' ').length < 3) return null;
  return Object.values(passages).find((text) => normalize(text).includes(excerpt)) ?? null;
}

// Give the small model a narrower passage when the question names a specific part of the plan.
const topicClues = {
  home: /\b(hepa|filter|purifier|cleaner|window|windows|candle|candles|incense|kitchen|cook|cooking|frying|hood|dust|home|bedroom)\b/g,
  timing:
    /\b(compare|comparison|minutes|percentage|percent|hour|hours|peak|aqi|pm2|exposure|earlier|later|difference|forecast|window|earliest|back|leave|start|tie|tied|combined|lowest|lower)\b/g,
  travel: /\b(bus|buses|metro|carpool|car|vehicle|fuel|emissions|tailpipe|cycling|bike|bicycle|transport|idling)\b/g,
  routine: /\b(pickup|school|exercise|event|workout|gathering|errands|organiser|organizer|practice|routine)\b/g,
};
export function focusPassages(question, passages) {
  const words = question.toLowerCase();
  const scores = Object.entries(topicClues).map(([topic, pattern]) => [topic, (words.match(pattern) ?? []).length]);
  const highest = Math.max(...scores.map(([, score]) => score));
  if (!highest) return passages;
  return Object.fromEntries(scores.filter(([, score]) => score === highest).map(([topic]) => [topic, passages[topic]]));
}

// Immediate, deterministic answers from the current forecast plan.
export function instantAnswer(question, passages) {
  const focused = focusPassages(question, passages);
  const labels = {
    timing: 'Timing and exposure',
    routine: 'Daily activity',
    home: 'Indoor air',
    travel: 'Transport',
  };

  const selected =
    focused === passages
      ? /air quality|pollution|smog|recommend|advice|safer|what should i do/i.test(question)
        ? passages
        : {}
      : focused;

  const result = Object.entries(selected)
    .filter(([, value]) => typeof value === 'string' && value.trim())
    .map(([key, value]) => labels[key] + ': ' + value)
    .join('\n\n');

  return result || 'Ask about your outing time, exposure, indoor air, or transport for the current plan.';
}
