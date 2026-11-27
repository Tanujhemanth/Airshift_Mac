export function formatSharePlan(placeName, plan, actions) {
  const lines = [
    `Airshift · ${placeName}`,
    `${plan.activity} · ${plan.household}`,
    plan.usualPeakAqi !== null
      ? `Usual: ${plan.usual} · ${plan.usualMinutes} min outside (peak US AQI ${plan.usualPeakAqi})`
      : `Usual: ${plan.usual} · ${plan.usualMinutes} min outside (beyond available forecast)`,
    `Alternative: ${plan.alternative} · ${plan.alternativeMinutes} min outside (peak US AQI ${plan.alternativePeakAqi})`,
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
    ...actions.map((item) => item.name + '. ' + item.action + ' ' + item.impact),
    'Regional forecast estimates via Open-Meteo / CAMS. Recheck before changing plans.'
  );
  return lines.join('\n');
}
