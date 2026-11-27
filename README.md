# Airshift

Airshift is an urban air-quality assistant for PromptWars Virtual, Challenge 6. A family or community organiser can use the local forecast to plan a school pickup, commute, workout, errand or event. The public app runs at [Airshift live application](https://jocular-crisp-7b3af7.netlify.app).

## Try a fixed-time school pickup

1. Select **Use my location**, search for a city, or choose a city button. The browser asks before sharing a device location. Airshift immediately rounds it to one decimal degree and sends that approximate position to Open-Meteo.
2. Select **School pickup** and **The time is fixed**. Choose a school dismissal hour and compare 30 minutes outside with 10. Read the change in peak US AQI and estimated outdoor PM2.5 exposure. The calculation is expandable.
3. Change **Indoor setup** or **Commute mode**. Each suggestion explains a direct effect, such as capturing cooking particles or avoiding a solo car trip.
4. Ask a question about the plan. Gemini Nano runs on supported desktop Chrome devices. Other compatible browsers can download Google FLAN-T5-small, which runs in a Web Worker. The first FLAN-T5 use downloads approximately 95 MB of model weights plus the WebAssembly runtime.
5. Select **Copy shareable plan** to prepare a message for family members or event attendees. Sharing it is a separate user action.

## Run locally or deploy

Run `npm run build`, then serve the generated `dist/` directory from any HTTPS static host. For local development:

```sh
python3 -m http.server 8080 --directory dist
```

Open `http://localhost:8080`. Location permissions work on trusted localhost and HTTPS origins. The site requires no account or API key. Live data, search and the first model download require network access.

The application has no runtime package dependencies. Generate the static deployment with `npm run build`. With Node.js 20 or later:

```sh
node --test tests/airshift.test.mjs
```

## Data and calculations

- The page requests real current and hourly Open-Meteo data from CAMS, displays the forecast timestamp in the selected time zone, and labels the US AQI scale. It shows a source error if no usable forecast is available. Exact street or indoor readings would require sensors.
- The planner starts at the next full forecast hour and compares complete outings. For each outing, peak AQI is the maximum hourly US AQI. The PM2.5 exposure estimate is the sum of each outdoor segment's minutes times the modeled hourly concentration in µg/m³. A missing concentration suppresses the exposure claim. Personal dose also depends on breathing rate, route and indoor conditions.
- At a fixed time within one forecast hour, reducing outdoor minutes from 30 to 10 lowers the modeled concentration–time product by about 67% when PM2.5 is above zero. The forecast AQI for that hour is the same for both outings.
- Emission benefits are tied to specific substitutions, such as removing a separate private-car trip or reducing idling. Airshift makes no claim about measured fuel savings, a change in the city’s AQI, or the air quality inside a home.
- Recommendations consider the activity, time flexibility, travel mode, indoor equipment, household sensitivity and local forecast. Severe conditions change the outdoor activity advice.

## Instant responses

The default assistant returns immediate, deterministic
answers grounded in the current forecast plan without
downloading a language model. Ask with GenAI optionally
runs Gemini Nano or FLAN-T5 and keeps the initial answer
visible while the model processes the question.

## GenAI and privacy

Gemini Nano receives the current plan, the available actions and the visitor's question through Chrome’s Prompt API. Google FLAN-T5-small uses Transformers.js 3.8.1 with a pinned ONNX model revision. It generates a short answer from the plan and matches the result to a supporting passage. Topic-specific questions narrow the evidence, and the app presents the matching advice and its impact. An unmatched response produces an explicit message. The small model runs in a cancellable worker and loads only on demand. These models explain calculated forecasts and choices. Open-Meteo supplies the environmental data.

The app uses one-shot browser location access. It keeps the rounded location and lifestyle selections in page memory, and leaves exact device coordinates out of model prompts and copied plans. Language-model inference takes place on-device. jsDelivr and Hugging Face serve model software and weights during FLAN-T5 setup.

## Code and testing

- `src/location.mjs` handles permission outcomes, coordinate rounding and stale callbacks.
- `src/logic.mjs` validates forecasts, compares durations and selects recommendations.
- `src/app.mjs` connects the search, planner, chart and clipboard to the interface.
- `src/assistant.mjs`, `src/language-worker.mjs` and `src/plan-answer.mjs` handle model loading, cancellation and grounded explanations.
- `tests/airshift.test.mjs` covers location success and failure, a late callback after city selection, future local hours, changed durations, missing data, high-pollution guidance and answer relevance.

## Data and guidance

- [Open-Meteo and CAMS air-quality forecasts](https://open-meteo.com/en/docs/air-quality-api) and [Open-Meteo / GeoNames city search](https://open-meteo.com/en/docs/geocoding-api).
- [AirNow US AQI categories](https://www.airnow.gov/aqi/aqi-basics/), [EPA outdoor activity planning](https://www.epa.gov/wildfire-smoke-course/using-air-quality-index-aqi-plan-daily-activities), [EPA on indoor particles](https://www.epa.gov/indoor-air-quality-iaq/sources-indoor-particulate-matter-pm), and [EPA idle-free schools](https://www.epa.gov/dera/idle-free-schools-toolkit-healthy-school-environment).
- [CPCB India station dashboard](https://airquality.cpcb.gov.in/AQI_India/) for official Indian station readings on India’s AQI scale.
- [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api), [Google FLAN-T5-small](https://huggingface.co/google/flan-t5-small) and [ONNX model conversion](https://huggingface.co/Xenova/flan-t5-small). The skyline is an AI-generated illustration of winter smog.

Read [the build narrative](BUILD_NOTES.md) for the design decisions behind the project.


## Indian PIN-code search

The local india-pincodes.json index is derived from the
Department of Posts 2025 georeferenced PIN-code boundaries,
published via data.gov.in and distributed by Bharatlas.

Source: https://bharatlas.com/view/datagov_pincodes

License: Government Open Data License – India.

Coordinates represent points within postal-area geometries.
They are not household coordinates or sensor measurements.
Unmapped PIN codes are reported without inventing coordinates.


## Quality checks

Run the entire test suite:

```sh
node --test tests/*.test.mjs
```

Inspect measured test coverage:

```sh
node --experimental-test-coverage --test tests/*.test.mjs
```

The network module provides cancellable requests,
HTTP error handling and bounded request timeouts.
Regression tests validate the full mapped PIN-code
directory and provider failure handling.
GitHub Actions runs tests on Node.js 22 and 24.

## Browser testing and architecture

Install locked development dependencies and Chromium:

    npm ci
    npx playwright install chromium
    npm run test:e2e

The browser suite covers forecast rendering, PIN lookup,
invalid inputs, routine comparisons, instant answers,
clipboard sharing, keyboard navigation, responsive layout
and automated WCAG accessibility checks.

The application separates network requests, DOM utilities,
chart rendering, plan formatting, location handling,
forecast calculations and AI integration into modules.

Test fixtures are isolated to tests. The deployed
application continues to request real environmental data.


## Source and release architecture

- `src/`: readable application modules, HTML and CSS.
- `public/`: static assets and licensed postal reference data.
- `dist/`: generated static deployment (not versioned).
- `scripts/build.mjs`: dependency-free, reproducible static build.

Run `npm ci`, `npm run lint`, `npm test`, `npm run test:e2e`,
and `npm run build` before deployment.


## Coverage and formatting

Run `npm run format:check`, `npm run lint`, and `npm run test:coverage` for source formatting, static checks and Node unit-test coverage. Run `npm run test:browser-coverage` for the Chromium integration/accessibility suite and a separate V8 source-range coverage report (main page only). Browser tests use controlled fixtures; production requests live regional forecasts. Browser coverage is not merged into unit-test coverage.
