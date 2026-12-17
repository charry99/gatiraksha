'use strict';
const C = window.GatiCore;
const $ = id => document.getElementById(id);
const DEMO_ZONES = [
  { name: 'Rampur village (demo)', type: 'village', lat: 17.3850, lng: 78.4867, radiusM: 350, limitKmh: 30 },
  { name: 'ZP School gate (demo)', type: 'school', lat: 17.3920, lng: 78.4940, radiusM: 250, limitKmh: 25 },
  { name: 'Blind curve (demo)', type: 'curve', lat: 17.3990, lng: 78.5020, radiusM: 300, limitKmh: 35 }
];
const ZONE_COLORS = { village: '#ffb020', school: '#38bdf8', curve: '#f472b6', hospital: '#34d399', crossing: '#a78bfa' };
const ZONE_ICONS = { village: '⌂', school: '🎒', curve: '↪', hospital: '✚', crossing: '🚶' };
let zones = loadZones();
let timer = null, watchId = null, prev = null, pos = null, lastLevel = 'safe', lastSpeak = 0;
let stats, events, mode = 'idle', demoState = null, prevSpeed = null, wakeLock = null, tripStart = null;

function loadZones() {
  try {
    const saved = JSON.parse(localStorage.getItem('gatiraksha-zones') || 'null');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch (e) { /* storage unavailable */ }
  return DEMO_ZONES.slice();
}
function saveZones() {
  try { localStorage.setItem('gatiraksha-zones', JSON.stringify(zones)); } catch (e) { /* ignore */ }
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function reset() {
  stats = { samples: 0, zoneSamples: 0, overspeedSamples: 0, maxOverKmh: 0, harshEvents: 0, alerts: 0, distanceM: 0, maxSpeed: 0, overspeedSec: 0 };
  events = []; prev = null; prevSpeed = null; lastLevel = 'safe'; tripStart = Date.now();
  $('log').innerHTML = '<li>No alerts yet.</li>';
  $('demoProgress').style.width = '0%';
  renderStats();
}
function speak(text) {
  if (!$('voice').checked) return;
  const now = Date.now(); if (now - lastSpeak < 6000) return; lastSpeak = now;
  if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
  if (!window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' }[$('lang').value] || 'en-IN'; u.rate = 1.02;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
function renderZones() {
  $('zoneList').innerHTML = zones.map(z =>
    `<li><span aria-hidden="true">${ZONE_ICONS[z.type] || '•'}</span> <strong>${esc(z.name)}</strong> · ${esc(z.type)} · limit ${z.limitKmh} km/h · radius ${z.radiusM} m</li>`
  ).join('') || '<li>No zones loaded.</li>';
}
function renderStats() {
  $('stDist').textContent = (stats.distanceM / 1000).toFixed(1) + ' km';
  $('stMax').textContent = Math.round(stats.maxSpeed) + ' km/h';
  $('stComp').textContent = C.compliancePct(stats) + '%';
  $('stRisk').textContent = C.riskScore(stats) + ' / 100';
  $('stAlerts').textContent = stats.alerts;
  $('stOver').textContent = Math.round(stats.overspeedSec) + ' s';
  $('stHarsh').textContent = stats.harshEvents;
  $('stZoneSamples').textContent = stats.zoneSamples;
  const g = C.tripGrade(stats);
  $('stGrade').textContent = g.grade;
  $('stGrade').title = g.label;
}
function drawRoad(speed) {
  const cv = $('road'), x = cv.getContext('2d'), W = cv.width, H = cv.height;
  const grad = x.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#0d3b26'); grad.addColorStop(1, '#07231a');
  x.fillStyle = grad; x.fillRect(0, 0, W, H);
  // fields
  x.strokeStyle = 'rgba(46,230,107,.16)'; x.lineWidth = 2;
  for (let i = -2; i < 12; i++) { x.beginPath(); x.moveTo(i * 110, H); x.lineTo(i * 110 + 160, 0); x.stroke(); }
  // trees
  for (let i = 0; i < 34; i++) {
    const tx = (i * 173 + 40) % W, ty = (i * 97 + 30) % H;
    x.fillStyle = 'rgba(22,101,52,.85)'; x.beginPath(); x.arc(tx, ty, 17, 0, 7); x.fill();
    x.fillStyle = 'rgba(74,222,128,.5)'; x.beginPath(); x.arc(tx - 5, ty - 5, 9, 0, 7); x.fill();
  }
  const roadPath = () => { x.beginPath(); x.moveTo(-20, H - 60); x.bezierCurveTo(W * .3, H - 40, W * .45, 70, W + 20, 60); };
  x.lineCap = 'round';
  x.strokeStyle = '#1e293b'; x.lineWidth = 86; roadPath(); x.stroke();
  x.strokeStyle = '#3b4a63'; x.lineWidth = 74; roadPath(); x.stroke();
  x.strokeStyle = 'rgba(255,176,32,.85)'; x.lineWidth = 3;
  x.save(); x.translate(0, -34); roadPath(); x.stroke(); x.restore();
  x.save(); x.translate(0, 34); roadPath(); x.stroke(); x.restore();
  x.strokeStyle = '#f8fafc'; x.lineWidth = 4; x.setLineDash([26, 22]); roadPath(); x.stroke(); x.setLineDash([]);
  const shown = zones.slice(0, 5);
  const pts = shown.map((z, i) => ({ z, px: W * (0.24 + i * 0.17), py: H * (0.76 - i * 0.15) }));
  pts.forEach(({ z, px, py }) => {
    const col = ZONE_COLORS[z.type] || '#ffb020';
    x.fillStyle = col + '2e'; x.beginPath(); x.arc(px, py, 60, 0, 7); x.fill();
    x.strokeStyle = col + '88'; x.lineWidth = 2; x.setLineDash([6, 6]); x.beginPath(); x.arc(px, py, 60, 0, 7); x.stroke(); x.setLineDash([]);
    // limit sign
    x.fillStyle = '#fff'; x.beginPath(); x.arc(px, py, 19, 0, 7); x.fill();
    x.strokeStyle = '#dc2626'; x.lineWidth = 6; x.beginPath(); x.arc(px, py, 16, 0, 7); x.stroke();
    x.fillStyle = '#111827'; x.font = '900 15px system-ui'; x.textAlign = 'center'; x.fillText(z.limitKmh + '', px, py + 5);
    const label = (ZONE_ICONS[z.type] || '') + ' ' + z.name.replace(' (demo)', '');
    x.font = '700 14px system-ui';
    const w = x.measureText(label).width + 18;
    x.fillStyle = 'rgba(7,17,32,.88)';
    x.beginPath(); x.roundRect(px - w / 2, py - 92, w, 26, 13); x.fill();
    x.fillStyle = '#fff'; x.fillText(label, px, py - 74);
    x.textAlign = 'left';
  });
  const t = Math.min(1, stats.distanceM / 2600);
  const vx = 40 + t * (W - 90), vy = (H - 60) - t * (H - 130) + Math.sin(t * 9) * 16;
  x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.ellipse(vx, vy + 14, 24, 8, 0, 0, 7); x.fill();
  x.fillStyle = '#f8fafc'; x.beginPath(); x.roundRect(vx - 24, vy - 13, 48, 26, 9); x.fill();
  x.fillStyle = speed > 40 ? '#dc2626' : '#16a34a'; x.beginPath(); x.roundRect(vx - 13, vy - 10, 26, 20, 6); x.fill();
  x.fillStyle = '#0f172a';
  [[-15, 12], [15, 12], [-15, -12], [15, -12]].forEach(([dx, dy]) => { x.beginPath(); x.arc(vx + dx, vy + dy, 5, 0, 7); x.fill(); });
  x.font = '900 16px system-ui'; x.textAlign = 'center';
  const sp = Math.round(speed) + ' km/h', w2 = x.measureText(sp).width + 18;
  x.fillStyle = 'rgba(7,17,32,.9)'; x.beginPath(); x.roundRect(vx - w2 / 2, vy - 48, w2, 26, 13); x.fill();
  x.fillStyle = '#fff'; x.fillText(sp, vx, vy - 30); x.textAlign = 'left';
}
function guidanceText(st, speed) {
  if (!st) return 'No zones loaded. Import verified zones to start guarding.';
  if (st.level === 'danger') return `Far above the ${st.zone.limitKmh} limit inside ${st.zone.name}. Slow down immediately, gently but firmly.`;
  if (st.level === 'overspeed') return `Inside ${st.zone.name} at ${Math.round(speed)} km/h. Ease off to ${st.zone.limitKmh} now.`;
  if (st.level === 'approach-fast') return `${st.zone.name} edge in ${st.edgeM} m${st.etaSec ? ' (~' + st.etaSec + ' s)' : ''}. Start slowing now to reach ${st.zone.limitKmh} gently${st.decel ? ' (about ' + st.decel + ' m/s²)' : ''}.`;
  if (st.level === 'approach') return `${st.zone.name} ahead in ${st.edgeM} m. You are at a safe speed for its ${st.zone.limitKmh} limit. Hold steady.`;
  if (st.level === 'in-zone') return `Inside ${st.zone.name}, within the ${st.zone.limitKmh} limit. Well done, keep it steady.`;
  return `Next zone: ${st.zone.name}, ${st.edgeM} m to its edge. Warning will come early as speed rises.`;
}
function update(p, speed, dtSec) {
  pos = p;
  if (prev) stats.distanceM += C.haversineM(prev, p);
  if (prevSpeed !== null && C.isHarshBraking(prevSpeed, speed, dtSec)) {
    stats.harshEvents++;
    events.push({ time: new Date().toISOString(), level: 'harsh-braking', zone: '—', speedKmh: Math.round(speed), limitKmh: '', distanceM: '' });
  }
  prevSpeed = speed;
  stats.samples++; stats.maxSpeed = Math.max(stats.maxSpeed, speed);
  const st = C.nearestStatus(p, speed, zones);
  $('speed').textContent = Math.round(speed);
  const frac = Math.min(1, speed / 100);
  const arc = $('gaugeArc');
  arc.style.strokeDashoffset = String(267 * (1 - frac));
  arc.style.stroke = !st || st.level === 'safe' || st.level === 'in-zone' ? '#2ee66b'
    : st.level === 'danger' ? '#ff4040' : '#ffb020';
  if (st) {
    $('limit').textContent = st.zone.limitKmh + ' km/h';
    $('overBy').textContent = st.inside && st.overKmh > 0 ? '+' + st.overKmh + ' over' : '';
    $('zoneName').textContent = st.zone.name;
    $('zoneDist').textContent = st.inside ? 'inside zone' : st.edgeM + ' m to zone edge';
    $('barFill').style.width = Math.min(100, speed / 80 * 100) + '%';
    $('guidance').textContent = guidanceText(st, speed);
    $('roadSummary').textContent = `Vehicle at ${Math.round(speed)} km/h. ${st.inside ? 'Inside' : 'Approaching'} ${st.zone.name}, limit ${st.zone.limitKmh} km/h, status ${st.level}.`;
    if (st.inside || st.approaching) stats.zoneSamples++;
    if (st.inside && st.overKmh > 0) { stats.overspeedSamples++; stats.overspeedSec += dtSec; stats.maxOverKmh = Math.max(stats.maxOverKmh, st.overKmh); }
    const msg = C.alertMessage($('lang').value, st.level, st.zone);
    const el = $('status'); el.className = 'status ' + (st.level === 'in-zone' ? 'safe' : st.level);
    el.textContent = st.level === 'safe' || st.level === 'in-zone' ? 'Safe speed. Keep going steady.' : msg;
    if (st.level !== lastLevel && ['approach', 'approach-fast', 'overspeed', 'danger'].includes(st.level)) {
      stats.alerts++; speak(msg);
      const ev = { time: new Date().toISOString(), level: st.level, zone: st.zone.name, speedKmh: Math.round(speed), limitKmh: st.zone.limitKmh, distanceM: st.distanceM };
      events.push(ev);
      if (stats.alerts === 1) $('log').innerHTML = '';
      const li = document.createElement('li');
      li.textContent = `${ev.level.toUpperCase()} · ${ev.zone} · ${ev.speedKmh}/${ev.limitKmh} km/h · ${ev.distanceM} m`;
      $('log').prepend(li);
    }
    lastLevel = st.level;
  }
  prev = p; renderStats(); drawRoad(speed);
}
async function requestWakeLock() {
  try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ }
}
function releaseWakeLock() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }
function setRunning(running) {
  $('stopBtn').disabled = !running;
  $('pauseBtn').disabled = mode !== 'demo' || !running && !demoState;
  $('demoBtn').disabled = running;
  $('gpsBtn').disabled = running;
}
function saveLastTrip() {
  if (!stats || !stats.samples) return;
  const summary = {
    endedAt: new Date().toISOString(), mode,
    distanceKm: +(stats.distanceM / 1000).toFixed(2), maxSpeed: Math.round(stats.maxSpeed),
    compliancePct: C.compliancePct(stats), riskScore: C.riskScore(stats),
    grade: C.tripGrade(stats).grade, alerts: stats.alerts,
    overspeedSec: Math.round(stats.overspeedSec), harshEvents: stats.harshEvents
  };
  try { localStorage.setItem('gatiraksha-last-trip', JSON.stringify(summary)); } catch (e) { /* ignore */ }
  showLastTrip(summary);
}
function showLastTrip(s) {
  if (!s) { try { s = JSON.parse(localStorage.getItem('gatiraksha-last-trip') || 'null'); } catch (e) { s = null; } }
  if (s) $('lastTrip').textContent = `Last trip (${s.mode}): ${s.distanceKm} km · compliance ${s.compliancePct}% · risk ${s.riskScore}/100 · grade ${s.grade} · ${s.alerts} alerts. Stored on this device only.`;
}
function stopAll(finished) {
  if (timer) clearInterval(timer); timer = null;
  if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId); watchId = null;
  releaseWakeLock();
  if (finished) saveLastTrip();
  mode = 'idle'; demoState = null;
  $('pauseBtn').textContent = 'Pause';
  setRunning(false);
  $('status').textContent = 'Trip ended. Export the report or run again.'; $('status').className = 'status safe';
  $('gpsMeta').textContent = '';
}
function demoTrace() {
  const speeds = [42, 52, 58, 55, 48, 44, 38, 34, 31, 29, 27, 26, 30, 38, 46, 52, 49, 41, 34, 28, 24, 23, 25, 32, 40, 47, 44, 38, 34, 33, 31, 29];
  return speeds.map((s, i) => ({ lat: 17.378 + i * 0.00072, lng: 78.479 + i * 0.00078, t: i * 4000, speed: s }));
}
function runDemoStep() {
  if (!demoState) return;
  if (demoState.i >= demoState.trace.length) { stopAll(true); return; }
  const p = demoState.trace[demoState.i];
  update(p, p.speed, 4);
  demoState.i++;
  $('demoProgress').style.width = Math.round(demoState.i / demoState.trace.length * 100) + '%';
}
function startDemoTimer() {
  if (timer) clearInterval(timer);
  timer = setInterval(runDemoStep, Number($('demoSpeed').value) || 850);
}
$('demoBtn').onclick = () => {
  stopAll(false); reset(); mode = 'demo';
  zones = DEMO_ZONES.slice(); renderZones();
  $('modeNote').innerHTML = 'Running <strong>labelled synthetic demo trace</strong> through synthetic zones.';
  demoState = { trace: demoTrace(), i: 0 };
  setRunning(true); requestWakeLock(); runDemoStep(); startDemoTimer();
};
$('pauseBtn').onclick = () => {
  if (mode !== 'demo' || !demoState) return;
  if (timer) { clearInterval(timer); timer = null; $('pauseBtn').textContent = 'Resume'; $('status').textContent = 'Demo paused.'; }
  else { $('pauseBtn').textContent = 'Pause'; startDemoTimer(); }
};
$('demoSpeed').onchange = () => { if (mode === 'demo' && timer) startDemoTimer(); };
$('gpsBtn').onclick = () => {
  if (!navigator.geolocation) { $('status').textContent = 'GPS not available in this browser.'; return; }
  stopAll(false); reset(); mode = 'gps'; setRunning(true); requestWakeLock();
  $('modeNote').textContent = 'Live GPS mode. Location stays on this device. Drive safely, do not look at the phone.';
  let last = null, smoothed = 0;
  watchId = navigator.geolocation.watchPosition(g => {
    const p = { lat: g.coords.latitude, lng: g.coords.longitude, t: g.timestamp };
    const raw = g.coords.speed != null && g.coords.speed >= 0 ? g.coords.speed * 3.6 : (last ? C.speedKmh(last, p) : 0);
    smoothed = last ? smoothed * 0.5 + raw * 0.5 : raw;
    const acc = g.coords.accuracy ? Math.round(g.coords.accuracy) : null;
    $('gpsMeta').textContent = acc !== null
      ? `GPS accuracy ±${acc} m${acc > 50 ? ' — weak signal, treat speed with care' : ''} · ${new Date(g.timestamp).toLocaleTimeString()}`
      : '';
    update(p, Math.max(0, smoothed), last ? Math.max(1, (p.t - last.t) / 1000) : 1);
    last = p;
  }, e => {
    $('status').textContent = 'GPS error: ' + e.message + (e.code === 1 ? ' Allow location permission to use live mode.' : '');
    $('status').className = 'status overspeed';
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
};
$('stopBtn').onclick = () => stopAll(true);
$('importBtn').onclick = () => {
  const r = C.parseZonesCsv($('csv').value);
  if (r.zones.length) { zones = r.zones; saveZones(); renderZones(); drawRoad(0); }
  $('importMsg').textContent = r.zones.length + ' zones imported and saved on this device. ' + r.errors.join(' ');
};
$('sampleBtn').onclick = () => {
  $('csv').value = 'name,type,lat,lng,radiusM,limitKmh\n"Rampur, North entry",village,17.3850,78.4867,350,30\nZP School gate,school,17.3920,78.4940,250,25\nDistrict hospital,hospital,17.3955,78.4975,300,25\nRail crossing,crossing,17.3970,78.5000,200,20\nBlind curve,curve,17.3990,78.5020,300,35';
  $('importMsg').textContent = 'Sample loaded. Press Import zones.';
};
$('resetZonesBtn').onclick = () => {
  zones = DEMO_ZONES.slice();
  try { localStorage.removeItem('gatiraksha-zones'); } catch (e) { /* ignore */ }
  renderZones(); drawRoad(0);
  $('importMsg').textContent = 'Demo zones restored.';
};
$('addZoneBtn').onclick = () => {
  const p = pos || { lat: 17.385, lng: 78.4867 };
  zones.push({ name: 'My zone ' + (zones.length + 1), type: 'village', lat: p.lat, lng: p.lng, radiusM: 300, limitKmh: 30 });
  saveZones(); renderZones(); drawRoad(0);
};
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function reportObject() {
  return {
    generatedAt: new Date().toISOString(), mode,
    note: 'Demo data synthetic unless live GPS + imported verified zones were used.',
    stats, compliancePct: C.compliancePct(stats), riskScore: C.riskScore(stats),
    grade: C.tripGrade(stats), zones: zones.map(z => z.name), events
  };
}
$('exportCsv').onclick = () => download('gatiraksha-events.csv',
  'time,level,zone,speedKmh,limitKmh,distanceM\n' +
  events.map(e => [e.time, e.level, e.zone, e.speedKmh, e.limitKmh, e.distanceM].map(C.csvEscape).join(',')).join('\n'),
  'text/csv');
$('exportJson').onclick = () => download('gatiraksha-report.json', JSON.stringify(reportObject(), null, 2), 'application/json');
$('copySummary').onclick = async () => {
  const r = reportObject();
  const text = `GatiRaksha pilot summary (${r.mode}): compliance ${r.compliancePct}%, risk ${r.riskScore}/100, grade ${r.grade.grade}, alerts ${stats.alerts}, overspeed ${Math.round(stats.overspeedSec)}s, harsh braking ${stats.harshEvents}, distance ${(stats.distanceM / 1000).toFixed(1)} km.`;
  try { await navigator.clipboard.writeText(text); $('lastTrip').textContent = 'Pilot summary copied: ' + text; }
  catch (e) { $('lastTrip').textContent = text; }
};
function netBadge() {
  $('netBadge').textContent = navigator.onLine ? 'Offline-ready · No account' : 'Offline now · Still working';
}
window.addEventListener('online', netBadge);
window.addEventListener('offline', netBadge);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline cache optional */ });
}
reset(); renderZones(); drawRoad(0); showLastTrip(); netBadge();
if (new URLSearchParams(location.search).get('demo') === '1') setTimeout(() => $('demoBtn').click(), 400);
