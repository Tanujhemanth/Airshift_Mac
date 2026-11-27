import { $, element, status } from './dom.mjs';
import { reading, crossesMidnight } from './logic.mjs';

function svgNode(tag, attributes, content) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  if (content) node.textContent = content;
  return node;
}
export function renderChart(hours, timezone, locationTime) {
  const valid = hours.filter((hour) => reading(hour.aqi));
  const low = valid.reduce((best, hour) => (hour.aqi < best.aqi ? hour : best));
  const peak = Math.max(...valid.map((hour) => hour.aqi));
  const max = Math.max(50, Math.ceil(peak / 50) * 50);
  const width = 620;
  const start = hours[0].time;
  const x = (time) => 40 + ((time - start) / (23 * 3600)) * (width - 55);
  const y = (aqi) => 147 - (aqi / max) * 134;
  const graph = svgNode('svg', { viewBox: '0 0 620 174', 'aria-hidden': 'true' });
  [0, max / 2, max].forEach((value) =>
    graph.append(
      svgNode('line', { x1: 40, x2: 605, y1: y(value), y2: y(value), class: 'grid' }),
      svgNode('text', { x: 32, y: y(value) + 4, 'text-anchor': 'end' }, String(value))
    )
  );
  [0, 5, 11, 17, 23].forEach((offset, index) => {
    const time = start + offset * 3600;
    graph.append(
      svgNode(
        'text',
        {
          x: x(time),
          y: 169,
          'text-anchor': index === 4 ? 'end' : index === 0 ? 'start' : 'middle',
        },
        locationTime(time)
      )
    );
  });
  let previous = null;
  const path = valid
    .map((hour) => {
      const prefix = previous !== null && hour.time - previous === 3600 ? 'L' : 'M';
      previous = hour.time;
      return `${prefix}${x(hour.time)},${y(hour.aqi)}`;
    })
    .join(' ');
  graph.append(
    svgNode('path', { d: path, class: 'curve' }),
    svgNode('circle', { cx: x(low.time), cy: y(low.aqi), r: 5, class: 'dot' })
  );
  const midnightCrossed = crossesMidnight(hours, timezone);
  $('chart').replaceChildren(graph);
  $('chart').setAttribute(
    'aria-label',
    `Forecast from ${low.aqi} to ${peak} US AQI. Lowest value at ${locationTime(low.time, true)}.`
  );
  status('lowBadge', 'Low ' + low.aqi + ' · ' + locationTime(low.time, midnightCrossed));
  $('hourDetails').hidden = false;
  $('hourList').replaceChildren(
    ...hours.map((hour) =>
      element('span', locationTime(hour.time, midnightCrossed) + ' · ' + (reading(hour.aqi) ? hour.aqi : 'Unavailable'))
    )
  );
}
