# PromptWars Challenge 6 submission

Select **[Challenge 6] Urban Air Quality Assistant**. The participant dashboard screenshot gives a deadline of **29 November 2026 at 11:59 PM IST** and allows up to three submissions.

## Link fields

| Portal field | Status at handoff |
| --- | --- |
| Public GitHub Repository Link | Add the public Airshift repository containing the final Mac changes. The portal requires the repository to be under 10 MB. |
| Project Deployed Link | [Current Airshift deployment](https://airshift-promptwars.cooldaffodil4.chatgpt.site). Verify the final Antigravity revision on this URL before submitting. |
| Project Demo Video Submission | Record the final feature and the source timestamp with a real forecast. Use an unlisted YouTube or accessible Drive link. The earlier walkthrough shows the baseline. |
| LinkedIn Post | Add the permalink to the published build post. A draft and a profile URL do not supply this field. |

## Describe the changes/updates made in the deployed version

Airshift requests one-time location permission and rounds device coordinates before loading a local Open-Meteo/CAMS forecast. People can also search for their city. Families and community organisers can compare fixed and flexible outings by peak US AQI and estimated outdoor PM2.5 exposure. Daily routines, indoor-air actions and travel suggestions adapt to the activity, household, equipment and transport. Each action explains its impact. A family can copy the plan to share with a school or community group.

## Mention the Gen AI services utilized in the submission, and where did you utilize it?

Codex assisted development of the initial app. Within Airshift, Google Gemini Nano integrates through Chrome’s Prompt API on supported devices. Google FLAN-T5-small runs on-device through Transformers.js in a browser worker and was tested end to end. The assistant uses the selected plan and household recommendations to explain an action. Open-Meteo/CAMS supplies the forecasts. Airshift calculates peak AQI and outdoor PM2.5 concentration × time before generating an explanation.

These two text fields describe the public baseline. Once the Mac revision is tested and deployed, add the observed planner change to the first field and Google Antigravity’s actual development contribution to the second. Each field permits 1,024 characters. The technical narrative is in [BUILD_NOTES.md](BUILD_NOTES.md).
