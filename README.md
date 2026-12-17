# GatiRaksha — Safer Speeds for Rural Roads

**Road Safety Hackathon 2027 (IIT Madras CoERS) · Theme 01: Safer Speeds on Rural Roads and Highways**
Solo entry prototype. Free, phone-only, offline-first.

Live prototype: https://gatiraksha-staging.pages.dev/

## 1. Theme and problem
Official page (checked 17 Dec 2026): rural areas had 70.8% of road deaths in 2024, over-speeding was linked to about 70% of crashes, National Highways carried 36.6% of deaths. Source: https://coers.iitm.ac.in/road-safety-hackathon-2027/

Problem: drivers enter villages, school gates and blind curves on rural roads at highway speed. Signage is missed at night, speed breakers damage vehicles and are often unmarked, and enforcement cannot stand at every village entry. The dangerous moment is the transition, before the hazard, not after it.

## 2. Solution overview
GatiRaksha is a phone speed guardian:
- Warns **before** a hazard zone, with warning distance that grows with speed, so the driver can slow gently.
- Voice alerts in English, Hindi and Telugu, plus vibration. Eyes stay on the road.
- Works offline after load. No account. Live GPS stays on the device.
- Trip report: distance, max speed, zone compliance %, risk score, trip grade, overspeed time, harsh-braking count, alert log, CSV/JSON export, copyable pilot summary.
- Zones are importable by CSV (village, school, curve, hospital, crossing), so a panchayat, school or fleet loads its own verified zones. Imported zones persist on the phone.

Users: school-van and bus drivers, fleet operators, panchayats, district road-safety cells.

## 3. How it works
Static web app, no backend, no build step.
- `core.js` pure logic: haversine distance, speed from GPS trace, speed-aware warning distance, zone status levels (safe / approach / approach-fast / in-zone / overspeed / danger), most-urgent-zone priority (a danger zone is never hidden behind a nearer safe zone), distance-to-edge + ETA + gentle-deceleration guidance, harsh-braking detection, risk score, compliance %, trip grade A–E, robust CSV import (quoted fields, bounds, duplicates), trilingual alert messages.
- `app.js` UI: live GPS via `navigator.geolocation.watchPosition` (device speed when available, else trace-derived, smoothed, with GPS accuracy readout), labelled synthetic demo trace with pause/resume and 1×/2×/4× speed, animated speed gauge, canvas schematic road view with speed-limit signs, speech synthesis, vibration, wake lock, zones + last-trip summary saved on-device, CSV/JSON export and copyable pilot summary.
- `sw.js` + `manifest.webmanifest`: installable offline web app. App shell is cached after first load; no location data is cached or sent anywhere.
- `index.html` + `styles.css` premium responsive UI, desktop and mobile.

## 4. Setup and run
```bash
# any static server, or open index.html directly
python3 -m http.server 8000
# open http://localhost:8000  (add ?demo=1 to auto-run demo)
node tests/core.test.js   # 24 tests
```
Live GPS needs HTTPS or localhost and user permission. Demo mode needs neither.

## 5. Data or components
- Demo zones and demo trace are **synthetic and labelled in the UI**. They are not real places or real measurements.
- Real deployment: verified zones supplied by the deploying authority via CSV (`name,type,lat,lng,radiusM,limitKmh`), sample in `submission/sample-zones.csv`.
- Cost: ₹0 hardware for a phone owner. Optional dashboard mount. No data plan after zones load.

## 6. Results
- Unit tests: **24/24 pass** (distance, speed, warning distance, all alert levels, urgent-zone priority, edge ETA, gentle-deceleration guidance, harsh braking, trip grade, risk, compliance, CSV quoted/bounds/duplicate/header cases, trilingual alerts).
- Browser flow checks: **20/20 pass** in Chromium (demo run/pause/resume/report, CSV+JSON export downloads, zone import + persistence + XSS-safe names, Telugu mode, mocked live GPS, service-worker registration, offline reload, mobile zero horizontal overflow, zero page errors).
- Demo drive runs end to end: approach, overspeed and safe states, alert log, trip report, exports.
- Desktop and mobile screenshots inspected during QA. Demo video submitted with the hackathon entry (101 s, synthetic demo labelled).
- Honest limits: GPS drift under trees/ghats, phone speed accuracy varies, voice quality depends on device TTS, no field pilot yet. **No crash-reduction claim is made.** Impact must be measured in a pilot: zone compliance % and overspeed seconds, before vs after, per route.

## 7. Demo and pitch links
- Live staging: https://gatiraksha-staging.pages.dev/
- Demo video (≤2 min): 101 s captioned video submitted with the hackathon entry (problem cards + real prototype demo drive + mobile view + pilot plan, synthetic demo labelled), script in `submission/VIDEO-SCRIPT.md`
- Pitch deck (10 slides): `submission/deck.html` (print to PDF)
- Idea submission text: `submission/IDEA.md`
- Submission checklist: `submission/CHECKLIST.md`

## 8. Team
Solo: Nimmakayala Prasad (product, code, tests, deck). AI assistance used for coding; all results verified by tests and screenshots above.

## Pilot plan
1. One school-van route, 10–20 locally verified zones, 2 weeks baseline (alerts off, report only), 2 weeks alerts on.
2. Measure zone compliance %, overspeed seconds per trip, max zone speed.
3. If compliance rises, expand to panchayat village entries on the same corridor. Cost stays phone-only.
