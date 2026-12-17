// GatiRaksha core logic — pure functions, testable in Node and browser.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GatiCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const R = 6371000;
  const rad = d => d * Math.PI / 180;
  function haversineM(a, b) {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function speedKmh(prev, cur) {
    if (!prev || !cur || cur.t <= prev.t) return 0;
    return haversineM(prev, cur) / ((cur.t - prev.t) / 1000) * 3.6;
  }
  // Warning distance grows with speed: enough road to slow down gently.
  function warningDistanceM(speed) { return Math.round(120 + Math.max(0, speed) * 6); }
  function zoneStatus(pos, speed, zone) {
    const dist = haversineM(pos, zone);
    const inside = dist <= zone.radiusM;
    const approaching = !inside && dist <= zone.radiusM + warningDistanceM(speed);
    const over = speed - zone.limitKmh;
    let level = 'safe';
    if (inside && over > 15) level = 'danger';
    else if (inside && over > 0) level = 'overspeed';
    else if (approaching && over > 0) level = 'approach-fast';
    else if (approaching) level = 'approach';
    else if (inside) level = 'in-zone';
    // Distance left to reach the zone edge, and seconds to it at current speed.
    const edgeM = Math.max(0, Math.round(dist - zone.radiusM));
    const etaSec = speed > 1 ? Math.round(edgeM / (speed / 3.6)) : null;
    // Gentle deceleration (m/s^2) needed to hit the limit exactly at the edge.
    let decel = 0;
    if (!inside && over > 0 && edgeM > 0) {
      const v = speed / 3.6, u = zone.limitKmh / 3.6;
      decel = Math.round(((v * v - u * u) / (2 * edgeM)) * 10) / 10;
    }
    return { zone, distanceM: Math.round(dist), edgeM, etaSec, decel, inside, approaching, overKmh: Math.round(over), level };
  }
  const LEVEL_RANK = { danger: 5, overspeed: 4, 'approach-fast': 3, approach: 2, 'in-zone': 1, safe: 0 };
  // Most urgent zone wins, not merely the nearest centre: a danger zone must
  // never be hidden behind a closer safe zone.
  function nearestStatus(pos, speed, zones) {
    if (!zones.length) return null;
    return zones.map(z => zoneStatus(pos, speed, z))
      .sort((a, b) => (LEVEL_RANK[b.level] - LEVEL_RANK[a.level]) || (a.edgeM - b.edgeM) || (a.distanceM - b.distanceM))[0];
  }
  // Harsh braking: losing more than 12 km/h inside 2 seconds (about 1.7 m/s^2
  // sustained) counts as a harsh event. Gentle early slowing never triggers it.
  function isHarshBraking(prevSpeed, speed, dtSec) {
    if (!dtSec || dtSec <= 0 || dtSec > 4) return false;
    return (prevSpeed - speed) / dtSec > 6; // >6 km/h per second
  }
  // 0-100 trip risk: overspeed magnitude + duration share + harsh events.
  function riskScore(stats) {
    if (!stats.samples) return 0;
    const overShare = stats.overspeedSamples / stats.samples;
    const mag = Math.min(1, (stats.maxOverKmh || 0) / 40);
    const harsh = Math.min(1, (stats.harshEvents || 0) / 10);
    return Math.round(Math.min(100, overShare * 55 + mag * 30 + harsh * 15));
  }
  function compliancePct(stats) {
    if (!stats.zoneSamples) return 100;
    return Math.round(100 * (1 - stats.overspeedSamples / Math.max(1, stats.zoneSamples)));
  }
  function tripGrade(stats) {
    const c = compliancePct(stats), r = riskScore(stats);
    if (!stats.zoneSamples) return { grade: '—', label: 'No zone samples yet' };
    if (c >= 95 && r <= 10) return { grade: 'A', label: 'Excellent zone discipline' };
    if (c >= 85 && r <= 25) return { grade: 'B', label: 'Good, small overspeed' };
    if (c >= 70) return { grade: 'C', label: 'Needs attention' };
    if (c >= 50) return { grade: 'D', label: 'Frequent overspeed' };
    return { grade: 'E', label: 'Unsafe zone speeds' };
  }
  // Minimal RFC4180-style row parser: quoted fields may contain commas.
  function parseCsvRow(line) {
    const out = []; let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  const ZONE_TYPES = ['village', 'school', 'curve', 'hospital', 'crossing'];
  function parseZonesCsv(text) {
    const lines = String(text || '').trim().split(/\r?\n/);
    if (!lines.length || !lines[0]) return { zones: [], errors: ['Empty CSV'] };
    const head = parseCsvRow(lines[0]).map(s => s.toLowerCase());
    const idx = n => head.indexOf(n);
    if (idx('lat') < 0 || idx('lng') < 0) return { zones: [], errors: ['Header must include lat,lng'] };
    const out = [], errors = [], seen = new Set();
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const c = parseCsvRow(lines[i]);
      const type = (c[idx('type')] || 'village').toLowerCase();
      const z = {
        name: (c[idx('name')] || ('Zone ' + i)).slice(0, 80),
        type: ZONE_TYPES.includes(type) ? type : 'village',
        lat: parseFloat(c[idx('lat')]), lng: parseFloat(c[idx('lng')]),
        radiusM: parseFloat(c[idx('radiusm')]) || 300,
        limitKmh: parseFloat(c[idx('limitkmh')]) || 30
      };
      if (!isFinite(z.lat) || !isFinite(z.lng) || z.lat < -90 || z.lat > 90 || z.lng < -180 || z.lng > 180) { errors.push('Line ' + (i + 1) + ': invalid lat/lng'); continue; }
      if (z.radiusM < 50 || z.radiusM > 5000) { errors.push('Line ' + (i + 1) + ': radiusM must be 50–5000'); continue; }
      if (z.limitKmh < 5 || z.limitKmh > 120) { errors.push('Line ' + (i + 1) + ': limitKmh must be 5–120'); continue; }
      const key = z.lat.toFixed(5) + ',' + z.lng.toFixed(5) + ',' + z.name.toLowerCase();
      if (seen.has(key)) { errors.push('Line ' + (i + 1) + ': duplicate zone skipped'); continue; }
      seen.add(key); out.push(z);
    }
    return { zones: out, errors };
  }
  function csvEscape(v) {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  const MESSAGES = {
    en: { approach: z => `Slow down. ${z.name} ahead. Limit ${z.limitKmh}.`, overspeed: z => `Too fast in ${z.name}. Limit ${z.limitKmh}. Slow down now.`, danger: z => `Danger. Far above limit in ${z.name}. Slow down immediately.`, safe: () => 'Safe speed. Well done.' },
    hi: { approach: z => `Dheere chalao. Aage ${z.name} hai. Limit ${z.limitKmh}.`, overspeed: z => `${z.name} mein raftaar zyada hai. Limit ${z.limitKmh}. Abhi dheere karo.`, danger: z => `Khatra. ${z.name} mein limit se bahut zyada raftaar. Turant dheere karo.`, safe: () => 'Surakshit raftaar. Bahut badhiya.' },
    te: { approach: z => `Nidanamga vellandi. Mundhu ${z.name} undi. Limit ${z.limitKmh}.`, overspeed: z => `${z.name} lo vegam ekkuva. Limit ${z.limitKmh}. Ippude tagginchandi.`, danger: z => `Pramadam. ${z.name} lo limit kanna chala ekkuva vegam. Ventane tagginchandi.`, safe: () => 'Surakshita vegam. Chala manchidi.' }
  };
  function alertMessage(lang, level, zone) {
    const m = MESSAGES[lang] || MESSAGES.en;
    if (level === 'danger') return m.danger(zone);
    if (level === 'overspeed') return m.overspeed(zone);
    if (level === 'approach' || level === 'approach-fast') return m.approach(zone);
    return m.safe();
  }
  return { haversineM, speedKmh, warningDistanceM, zoneStatus, nearestStatus, isHarshBraking, riskScore, compliancePct, tripGrade, parseZonesCsv, parseCsvRow, csvEscape, alertMessage, ZONE_TYPES };
});
