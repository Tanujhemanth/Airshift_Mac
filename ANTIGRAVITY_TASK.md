# Find a lower-exposure time

Open this folder as a local project in Google Antigravity IDE on your Mac. Send this message to the IDE agent.

> Implement the outing planner in ANTIGRAVITY_TASK.md in this workspace. Run the unit tests and the real Vijayawada forecast check, then start the app so I can test “Use my location”. Show the changed files, test results and local app URL.

## The family’s decision

A family has 90 minutes of errands to do between school and dinner. The first hour of an outing can look fine while the second hour has much higher particle levels. Let the family enter when they can leave and when they need to be back. Show the forecast start time with the lowest estimated outdoor PM2.5 exposure that fits the *whole outing* inside their availability. A school dismissal with a fixed time should still let a parent compare a shorter wait at that same time.

## Implement in the local project

- In the flexible planner, add labelled **Earliest start**, **Back by** and **Find a lower-exposure time** controls. Show dates and times in the selected location’s time zone. Include tomorrow’s date when the next 24 forecast hours cross midnight.
- Reuse the loaded hourly forecast and `compare()` in `dist/logic.mjs`. Evaluate each hourly start with the selected alternative outdoor duration. Accept an outing ending exactly at the deadline. Skip starts outside availability, gaps and incomplete coverage.
- Among complete PM2.5 and AQI records, rank by the sum of hourly PM2.5 concentration × minutes outdoors. Break ties by lower peak US AQI, then by earlier start. Report ties or a best time equal to the usual plan honestly. If no eligible start has complete PM2.5, explain why a lowest-exposure time cannot be determined and leave the manual AQI comparison available.
- Show the chosen local time, duration, peak US AQI, comparison with the usual outing and a plain-language reason. If both timing and duration change, attribute the difference to the combined choices. During severe smog, keep the existing advice for shortening, moving indoors or rescheduling. Describe the values as regional forecast estimates.
- Use the same computed result in the copied plan and the GenAI assistant’s context. Clear the old result when location, forecast, availability, mode or duration changes. Keep city search, permission-based location, household advice and manual comparison usable. Label controls for keyboards and screen readers and announce the search result.

## Verify the change

1. Add regressions for a 90-minute outing whose second hour changes the ranking, an exact end boundary, midnight, ties, expired hours, missing data, no feasible start and fixed pickup. Numerical test cases belong in tests. The running app must request actual data and show an unavailable state when the provider fails.
2. From the project root, run the following commands. Node.js 20 or newer and Python 3 are sufficient.

   ```sh
   node --test tests/*.test.mjs
   node tools/check-live.mjs Vijayawada
   python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
   ```

3. Open [the local app](http://localhost:8080). Try a flexible 90-minute outing with Vijayawada’s actual forecast, then a fixed 30-minute versus 10-minute school pickup. Check the displayed numbers and copied plan. Change the indoor equipment and ask the assistant an indoor-air question. Record which model answered or the message shown.
4. On the Mac, the participant can click **Use my location** and grant browser permission. Check that an approximate area, forecast source and time appear. Keep precise coordinates out of notes and shared messages. Mark device and browser checks as pending until actually exercised.
5. Update `BUILD_NOTES.md` with the Antigravity changes and observed results. Return the changed files, commands and output, including any check that was blocked.
