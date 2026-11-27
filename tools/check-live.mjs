import assert from 'node:assert/strict';
import { places } from '../dist/location.mjs';
import { compare, exposureImpact, findLowerExposureTime, forecastFrom, reading } from '../dist/logic.mjs';

async function checkLive(cityName) {
  const city = Object.values(places).find(place =>
    place.name.toLowerCase() === cityName.toLowerCase());
  if (!city) throw new Error('Choose a city from ' + Object.keys(places).join(', ') + '.');

  const endpoint = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
  endpoint.search = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    current: 'us_aqi,pm2_5,pm10',
    hourly: 'us_aqi,pm2_5',
    forecast_days: '3',
    timezone: 'auto',
    timeformat: 'unixtime'
  });
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('Open-Meteo returned HTTP ' + response.status + '.');

  const { current, hours, timezone } = forecastFrom(await response.json());
  const localTime = new Intl.DateTimeFormat('en-IN', {
    timeZone: timezone, dateStyle: 'medium', timeStyle: 'short'
  });
  const formatTime = seconds => localTime.format(seconds * 1000);
  console.log(city.name + ' · Open-Meteo/CAMS · ' + timezone);
  console.log('Model time ' + formatTime(current.time) + ' · US AQI ' +
    (reading(current.us_aqi) ? current.us_aqi : 'unavailable') +
    ' · PM2.5 ' + (reading(current.pm2_5) ? current.pm2_5 + ' µg/m³' : 'unavailable'));

  const complete = hour => hour && reading(hour.aqi) && reading(hour.pm25);
  const start = hours.findIndex((hour, index) => {
    const next = hours[index + 1];
    return complete(hour) && complete(next) && next.time - hour.time === 3600;
  });
  if (start < 0) throw new Error('Two complete, consecutive forecast hours are unavailable. The live comparison could not be checked.');

  const first = hours[start];
  const second = hours[start + 1];
  const outing = compare(hours, first.time, 90);
  assert.equal(outing?.aqi, Math.max(first.aqi, second.aqi), '90-minute peak AQI');
  assert.equal(outing.pm25Minutes, first.pm25 * 60 + second.pm25 * 30, '90-minute concentration × time');

  const usual = compare(hours, first.time, 30);
  const shorter = compare(hours, first.time, 10);
  assert.equal(usual?.aqi, first.aqi, '30-minute peak AQI');
  assert.equal(shorter?.aqi, first.aqi, '10-minute peak AQI');
  assert.equal(usual.pm25Minutes, first.pm25 * 30, '30-minute concentration × time');
  assert.equal(shorter.pm25Minutes, first.pm25 * 10, '10-minute concentration × time');
  console.log('90 minutes from ' + formatTime(first.time) + ' · peak US AQI ' +
    outing.aqi + ' · ' + Number(outing.pm25Minutes.toFixed(2)) + ' µg·min/m³');
  console.log('Fixed start, 30 min vs 10 min · ' + exposureImpact(usual.pm25Minutes, shorter.pm25Minutes));

  const windowEnd = hours[hours.length - 1].time + 3600;
  const finder = findLowerExposureTime({
    hours,
    earliestStart: hours[0].time,
    backBy: windowEnd,
    minutes: 90,
    usualTime: first.time,
    usualMinutes: 90
  });
  assert.equal(finder.status, 'ok', '90-minute lower-exposure search');
  assert.ok(finder.best.time >= hours[0].time && finder.best.end <= windowEnd, 'best outing fits within availability');
  console.log('Best 90-min window · ' + formatTime(finder.best.time) + ' · peak US AQI ' +
    finder.best.aqi + ' · ' + Number(finder.best.pm25Minutes.toFixed(2)) + ' µg·min/m³');
  console.log('Live forecast and all planner calculations passed.');
}

try {
  await checkLive(process.argv[2] || 'Vijayawada');
} catch (error) {
  console.error('Live check incomplete. ' + error.message);
  process.exitCode = 1;
}
