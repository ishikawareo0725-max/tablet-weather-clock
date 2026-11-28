"use strict";

/* ===================== Storage ===================== */

var SETTINGS_KEY = "digitalClockWeather.settings.v1";
var WEATHER_CACHE_KEY = "digitalClockWeather.weatherCache.v1";

var DAY_LABELS = ["日", "月", "火", "水", "木", "金", "土"];

function defaultBlackoutDays() {
  var days = [];
  for (var i = 0; i < 7; i++) {
    days.push({ enabled: false, startMinutes: 23 * 60, endMinutes: 6 * 60 });
  }
  return days;
}

var DEFAULT_SETTINGS = {
  schemaVersion: 2,
  location: null, // { label, latitude, longitude, timezone }
  blackout: { days: defaultBlackoutDays() } // days[0]=日曜 ... days[6]=土曜 (Date#getDay() と同じ並び)
};

function loadSettings() {
  try {
    var raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    var parsed = JSON.parse(raw);

    var blackout;
    if (parsed.blackout && Array.isArray(parsed.blackout.days) && parsed.blackout.days.length === 7) {
      blackout = parsed.blackout;
    } else if (parsed.blackout && typeof parsed.blackout.enabled !== "undefined") {
      // 旧形式（曜日共通の単一スケジュール）からの移行
      var old = parsed.blackout;
      blackout = {
        days: defaultBlackoutDays().map(function () {
          return { enabled: old.enabled, startMinutes: old.startMinutes, endMinutes: old.endMinutes };
        })
      };
    } else {
      blackout = { days: defaultBlackoutDays() };
    }

    return {
      schemaVersion: 2,
      location: parsed.location || null,
      blackout: blackout
    };
  } catch (e) {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch (e) {
    return false;
  }
}

function loadWeatherCache() {
  try {
    var raw = localStorage.getItem(WEATHER_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveWeatherCache(cache) {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(cache));
  } catch (e) {
    /* localStorage unavailable: keep running with in-memory cache only */
  }
}

/* ===================== Weather ===================== */

var WMO_TABLE = [
  { codes: [0], text: "晴れ", icon: "☀️" },
  { codes: [1], text: "概ね晴れ", icon: "🌤️" },
  { codes: [2], text: "一部曇り", icon: "⛅" },
  { codes: [3], text: "曇り", icon: "☁️" },
  { codes: [45, 48], text: "霧", icon: "🌫️" },
  { codes: [51, 53, 55], text: "霧雨", icon: "🌦️" },
  { codes: [56, 57], text: "着氷性の霧雨", icon: "🌧️" },
  { codes: [61, 63, 65], text: "雨", icon: "🌧️" },
  { codes: [66, 67], text: "着氷性の雨", icon: "🌧️" },
  { codes: [71, 73, 75, 77], text: "雪", icon: "🌨️" },
  { codes: [80, 81, 82], text: "にわか雨", icon: "🌦️" },
  { codes: [85, 86], text: "にわか雪", icon: "🌨️" },
  { codes: [95], text: "雷雨", icon: "⛈️" },
  { codes: [96, 99], text: "雷雨（ひょう）", icon: "⛈️" }
];

function findWmoEntry(code) {
  for (var i = 0; i < WMO_TABLE.length; i++) {
    if (WMO_TABLE[i].codes.indexOf(code) !== -1) return WMO_TABLE[i];
  }
  return null;
}

function wmoToIcon(code) {
  var e = findWmoEntry(code);
  return e ? e.icon : "❓";
}

function wmoToText(code) {
  var e = findWmoEntry(code);
  return e ? e.text : "不明";
}

var TODAY_PERIODS = [
  { key: "morning", label: "朝", hour: 6 },
  { key: "noon", label: "昼", hour: 12 },
  { key: "night", label: "夜", hour: 18 }
];

function buildForecastUrl(location) {
  var params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: "temperature_2m,weather_code",
    hourly: "temperature_2m,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min",
    timezone: location.timezone || "auto",
    past_days: "1",
    forecast_days: "7"
  });
  return "https://api.open-meteo.com/v1/forecast?" + params.toString();
}

function buildGeocodingUrl(name) {
  var params = new URLSearchParams({
    name: name,
    count: "10",
    language: "ja",
    format: "json"
  });
  return "https://geocoding-api.open-meteo.com/v1/search?" + params.toString();
}

function getLocalDateString(date, timeZone) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  } catch (e) {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  }
}

function computeDiff(todayMax, yesterdayMax) {
  if (typeof todayMax !== "number" || typeof yesterdayMax !== "number") return null;
  return Math.round(todayMax - yesterdayMax);
}

async function geocodeCity(name) {
  var res = await fetch(buildGeocodingUrl(name));
  if (!res.ok) throw new Error("HTTP " + res.status);
  var data = await res.json();
  var results = data.results || [];
  results.sort(function (a, b) {
    return (a.country_code === "JP" ? 0 : 1) - (b.country_code === "JP" ? 0 : 1);
  });
  return results;
}

async function fetchWeather(location) {
  try {
    var res = await fetch(buildForecastUrl(location));
    if (!res.ok) throw new Error("HTTP " + res.status);
    var data = await res.json();
    var tz = location.timezone || data.timezone || "UTC";
    var now = new Date();
    var todayStr = getLocalDateString(now, tz);
    var yesterdayStr = getLocalDateString(new Date(now.getTime() - 24 * 60 * 60 * 1000), tz);

    var times = (data.daily && data.daily.time) || [];
    var maxes = (data.daily && data.daily.temperature_2m_max) || [];
    var mins = (data.daily && data.daily.temperature_2m_min) || [];
    var dailyCodes = (data.daily && data.daily.weather_code) || [];

    var todayIdx = times.indexOf(todayStr);
    var yesterdayIdx = times.indexOf(yesterdayStr);
    if (todayIdx === -1) todayIdx = times.length - 1;
    if (yesterdayIdx === -1) yesterdayIdx = 0;

    var todayMax = maxes[todayIdx];
    var yesterdayMax = maxes[yesterdayIdx];

    var hourlyTimes = (data.hourly && data.hourly.time) || [];
    var hourlyTemps = (data.hourly && data.hourly.temperature_2m) || [];
    var hourlyCodes = (data.hourly && data.hourly.weather_code) || [];

    var periods = {};
    TODAY_PERIODS.forEach(function (p) {
      var targetStr = todayStr + "T" + String(p.hour).padStart(2, "0") + ":00";
      var idx = hourlyTimes.indexOf(targetStr);
      periods[p.key] = idx === -1 ? null : { temp: hourlyTemps[idx], code: hourlyCodes[idx] };
    });

    var week = [];
    for (var i = 0; i < 7; i++) {
      var idx2 = todayIdx + i;
      if (idx2 >= times.length) break;
      week.push({
        dateStr: times[idx2],
        isToday: i === 0,
        weatherCode: dailyCodes[idx2],
        max: maxes[idx2],
        min: mins[idx2]
      });
    }

    var cache = {
      fetchedAtEpochMs: Date.now(),
      currentTemp: data.current ? data.current.temperature_2m : null,
      weatherCode: data.current ? data.current.weather_code : null,
      todayMax: typeof todayMax === "number" ? todayMax : null,
      yesterdayMax: typeof yesterdayMax === "number" ? yesterdayMax : null,
      diff: computeDiff(todayMax, yesterdayMax),
      periods: periods,
      week: week,
      ok: true
    };
    saveWeatherCache(cache);
    renderWeather(cache);
  } catch (err) {
    var stale = loadWeatherCache();
    if (stale) {
      stale.ok = false;
      renderWeather(stale);
    } else {
      renderWeather(null);
    }
  }
}

/* ===================== Rendering ===================== */

var els = {};

function cacheEls() {
  els.clockTime = document.getElementById("clock-time");
  els.clockDate = document.getElementById("clock-date");
  els.weatherIcon = document.getElementById("weather-icon");
  els.weatherText = document.getElementById("weather-text");
  els.weatherTemp = document.getElementById("weather-temp");
  els.weatherDiff = document.getElementById("weather-diff");
  els.weatherWeek = document.getElementById("weather-week");
  els.weatherUpdated = document.getElementById("weather-updated");
  els.blackoutOverlay = document.getElementById("blackout-overlay");
  els.revealZone = document.getElementById("reveal-zone");
  els.settingsPanel = document.getElementById("settings-panel");
  els.locationCurrent = document.getElementById("location-current");
  els.tabCity = document.getElementById("tab-city");
  els.tabLatlon = document.getElementById("tab-latlon");
  els.panelCity = document.getElementById("panel-city");
  els.panelLatlon = document.getElementById("panel-latlon");
  els.cityInput = document.getElementById("city-input");
  els.citySearchBtn = document.getElementById("city-search-btn");
  els.cityResults = document.getElementById("city-results");
  els.latInput = document.getElementById("lat-input");
  els.lonInput = document.getElementById("lon-input");
  els.latlonLabelInput = document.getElementById("latlon-label-input");
  els.latlonApplyBtn = document.getElementById("latlon-apply-btn");
  els.blackoutDays = document.getElementById("blackout-days");
  els.settingsError = document.getElementById("settings-error");
  els.settingsSaveBtn = document.getElementById("settings-save-btn");
  els.settingsCloseBtn = document.getElementById("settings-close-btn");
  els.fullscreenBtn = document.getElementById("fullscreen-btn");

  buildBlackoutDayRows();
}

function buildBlackoutDayRows() {
  els.blackoutDays.innerHTML = "";
  state.blackoutDayEls = [];
  for (var i = 0; i < 7; i++) {
    var row = document.createElement("div");
    row.className = "blackout-day-row";

    var checkboxLabel = document.createElement("label");
    checkboxLabel.className = "checkbox-row";
    var checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkboxLabel.appendChild(checkbox);
    checkboxLabel.appendChild(document.createTextNode(DAY_LABELS[i] + "曜"));

    var startInput = document.createElement("input");
    startInput.type = "time";

    var endInput = document.createElement("input");
    endInput.type = "time";

    row.appendChild(checkboxLabel);
    row.appendChild(startInput);
    row.appendChild(endInput);
    els.blackoutDays.appendChild(row);

    state.blackoutDayEls.push({ enabled: checkbox, start: startInput, end: endInput });
  }
}

function renderClock() {
  var now = new Date();
  var hh = String(now.getHours()).padStart(2, "0");
  var mm = String(now.getMinutes()).padStart(2, "0");
  els.clockTime.textContent = hh + ":" + mm;
  els.clockDate.textContent = now.toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short"
  });
}

function renderPeriods(periods) {
  TODAY_PERIODS.forEach(function (p) {
    var entry = periods && periods[p.key];
    var iconEl = document.getElementById("period-" + p.key + "-icon");
    var tempEl = document.getElementById("period-" + p.key + "-temp");
    if (entry) {
      iconEl.textContent = wmoToIcon(entry.code);
      tempEl.textContent = typeof entry.temp === "number" ? Math.round(entry.temp) + "℃" : "--℃";
    } else {
      iconEl.textContent = "❓";
      tempEl.textContent = "--℃";
    }
  });
}

function dayLabelFromDateStr(dateStr, isToday) {
  if (isToday) return "今日";
  var parts = dateStr.split("-").map(Number);
  var d = new Date(parts[0], parts[1] - 1, parts[2]);
  return DAY_LABELS[d.getDay()] + "曜";
}

function renderWeek(week) {
  els.weatherWeek.innerHTML = "";
  if (!week) return;
  week.forEach(function (day) {
    var col = document.createElement("div");
    col.className = "week-day" + (day.isToday ? " today" : "");

    var label = document.createElement("div");
    label.className = "week-day-label";
    label.textContent = dayLabelFromDateStr(day.dateStr, day.isToday);

    var icon = document.createElement("div");
    icon.className = "week-day-icon";
    icon.textContent = wmoToIcon(day.weatherCode);

    var temps = document.createElement("div");
    temps.className = "week-day-temps";
    var maxStr = typeof day.max === "number" ? Math.round(day.max) : "--";
    var minStr = typeof day.min === "number" ? Math.round(day.min) : "--";
    temps.textContent = maxStr + "°/" + minStr + "°";

    col.appendChild(label);
    col.appendChild(icon);
    col.appendChild(temps);
    els.weatherWeek.appendChild(col);
  });
}

function renderWeather(cache) {
  if (!cache) {
    els.weatherIcon.textContent = "❓";
    els.weatherText.textContent = "地点が未設定です";
    els.weatherTemp.textContent = "--℃";
    els.weatherDiff.textContent = "";
    els.weatherUpdated.textContent = "";
    renderPeriods(null);
    renderWeek(null);
    return;
  }

  els.weatherIcon.textContent = wmoToIcon(cache.weatherCode);
  els.weatherText.textContent = wmoToText(cache.weatherCode);
  els.weatherTemp.textContent =
    typeof cache.currentTemp === "number" ? Math.round(cache.currentTemp) + "℃" : "--℃";

  if (typeof cache.diff === "number") {
    var sign = cache.diff >= 0 ? "+" : "";
    els.weatherDiff.textContent = "前日比 " + sign + cache.diff + "℃";
    els.weatherDiff.classList.toggle("positive", cache.diff > 0);
    els.weatherDiff.classList.toggle("negative", cache.diff < 0);
  } else {
    els.weatherDiff.textContent = "前日比 --℃";
    els.weatherDiff.classList.remove("positive", "negative");
  }

  var fetchedDate = new Date(cache.fetchedAtEpochMs);
  var hh = String(fetchedDate.getHours()).padStart(2, "0");
  var mm = String(fetchedDate.getMinutes()).padStart(2, "0");
  var staleMs = Date.now() - cache.fetchedAtEpochMs;
  var isStale = staleMs > 90 * 60 * 1000 || cache.ok === false;

  els.weatherUpdated.textContent = "最終更新: " + hh + ":" + mm + (cache.ok === false ? "（取得失敗中）" : "");
  els.weatherUpdated.classList.toggle("stale", isStale);

  renderPeriods(cache.periods);
  renderWeek(cache.week);
}

/* ===================== Blackout ===================== */

// cfgはその曜日の「夜」の設定。日をまたぐ場合（start >= end）は当日の夜分だけを見る
// （日をまたいだ翌朝分は dayConfigActiveThisMorning 側で前日の設定として判定する）
function dayConfigActiveTonight(cfg, nowMinutes) {
  if (!cfg || !cfg.enabled || cfg.startMinutes === cfg.endMinutes) return false;
  if (cfg.startMinutes < cfg.endMinutes) {
    return nowMinutes >= cfg.startMinutes && nowMinutes < cfg.endMinutes;
  }
  return nowMinutes >= cfg.startMinutes;
}

function dayConfigActiveThisMorning(cfg, nowMinutes) {
  if (!cfg || !cfg.enabled || cfg.startMinutes === cfg.endMinutes) return false;
  if (cfg.startMinutes >= cfg.endMinutes) {
    return nowMinutes < cfg.endMinutes;
  }
  return false;
}

function isBlackoutNow(now, days) {
  var nowMinutes = now.getHours() * 60 + now.getMinutes();
  var todayIdx = now.getDay();
  var yesterdayIdx = (todayIdx + 6) % 7;
  if (dayConfigActiveTonight(days[todayIdx], nowMinutes)) return true;
  if (dayConfigActiveThisMorning(days[yesterdayIdx], nowMinutes)) return true;
  return false;
}

function timeStrToMinutes(str) {
  var parts = str.split(":");
  return Number(parts[0]) * 60 + Number(parts[1]);
}

function minutesToTimeStr(mins) {
  var h = String(Math.floor(mins / 60) % 24).padStart(2, "0");
  var m = String(mins % 60).padStart(2, "0");
  return h + ":" + m;
}

function applyBlackoutState() {
  if (state.settingsPanelOpen) {
    els.blackoutOverlay.classList.remove("active");
    return;
  }
  var days = state.settings.blackout && state.settings.blackout.days;
  if (!days) {
    els.blackoutOverlay.classList.remove("active");
    return;
  }
  var now = new Date();
  els.blackoutOverlay.classList.toggle("active", isBlackoutNow(now, days));
}

/* ===================== Settings UI ===================== */

var state = {
  settings: null,
  settingsPanelOpen: false,
  pendingLocation: null,
  weatherIntervalId: null
};

function locationLabel(loc) {
  if (!loc) return "未設定";
  return loc.label + "（" + loc.latitude.toFixed(2) + ", " + loc.longitude.toFixed(2) + "）";
}

function openSettings() {
  state.settingsPanelOpen = true;
  state.pendingLocation = null;
  els.settingsError.classList.add("hidden");
  els.settingsError.textContent = "";
  els.cityResults.innerHTML = "";
  els.cityInput.value = "";

  els.locationCurrent.textContent = locationLabel(state.settings.location);
  state.settings.blackout.days.forEach(function (cfg, i) {
    var rowEls = state.blackoutDayEls[i];
    rowEls.enabled.checked = !!cfg.enabled;
    rowEls.start.value = minutesToTimeStr(cfg.startMinutes);
    rowEls.end.value = minutesToTimeStr(cfg.endMinutes);
  });

  els.settingsPanel.classList.remove("hidden");
  applyBlackoutState();
}

function closeSettings() {
  state.settingsPanelOpen = false;
  els.settingsPanel.classList.add("hidden");
  applyBlackoutState();
}

function switchTab(tab) {
  var isCity = tab === "city";
  els.tabCity.classList.toggle("active", isCity);
  els.tabLatlon.classList.toggle("active", !isCity);
  els.panelCity.classList.toggle("hidden", !isCity);
  els.panelLatlon.classList.toggle("hidden", isCity);
}

function renderCityResults(results) {
  els.cityResults.innerHTML = "";
  if (results.length === 0) {
    var p = document.createElement("p");
    p.textContent = "見つかりませんでした。ローマ字表記や緯度経度直接入力をお試しください。";
    els.cityResults.appendChild(p);
    return;
  }
  results.forEach(function (r) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "city-result-item";
    var parts = [r.name];
    if (r.admin1) parts.push(r.admin1);
    if (r.country) parts.push(r.country);
    btn.textContent = parts.join(" / ");
    btn.addEventListener("click", function () {
      state.pendingLocation = {
        label: r.name,
        latitude: r.latitude,
        longitude: r.longitude,
        timezone: r.timezone || "auto"
      };
      Array.prototype.forEach.call(els.cityResults.children, function (child) {
        child.classList.remove("selected");
      });
      btn.classList.add("selected");
      els.locationCurrent.textContent = "候補: " + locationLabel(state.pendingLocation);
    });
    els.cityResults.appendChild(btn);
  });
}

async function handleCitySearch() {
  var name = els.cityInput.value.trim();
  if (!name) return;
  els.cityResults.innerHTML = "<p>検索中...</p>";
  try {
    var results = await geocodeCity(name);
    renderCityResults(results);
  } catch (e) {
    els.cityResults.innerHTML = "<p>検索に失敗しました。通信状態を確認してください。</p>";
  }
}

function handleLatlonApply() {
  var lat = parseFloat(els.latInput.value);
  var lon = parseFloat(els.lonInput.value);
  if (isNaN(lat) || isNaN(lon)) {
    els.settingsError.textContent = "緯度・経度を数値で入力してください。";
    els.settingsError.classList.remove("hidden");
    return;
  }
  els.settingsError.classList.add("hidden");
  var label = els.latlonLabelInput.value.trim() || (lat.toFixed(2) + ", " + lon.toFixed(2));
  state.pendingLocation = { label: label, latitude: lat, longitude: lon, timezone: "auto" };
  els.locationCurrent.textContent = "候補: " + locationLabel(state.pendingLocation);
}

function handleSettingsSave() {
  var newDays = state.blackoutDayEls.map(function (rowEls) {
    return {
      enabled: rowEls.enabled.checked,
      startMinutes: timeStrToMinutes(rowEls.start.value || "23:00"),
      endMinutes: timeStrToMinutes(rowEls.end.value || "06:00")
    };
  });

  var newSettings = {
    schemaVersion: 2,
    location: state.pendingLocation || state.settings.location,
    blackout: { days: newDays }
  };

  if (!newSettings.location) {
    els.settingsError.textContent = "地点を設定してください。";
    els.settingsError.classList.remove("hidden");
    return;
  }

  var locationChanged =
    !state.settings.location ||
    state.settings.location.latitude !== newSettings.location.latitude ||
    state.settings.location.longitude !== newSettings.location.longitude;

  state.settings = newSettings;
  saveSettings(state.settings);
  closeSettings();

  if (locationChanged) {
    fetchWeather(state.settings.location);
  }
}

/* ===================== Long-press reveal zone ===================== */

function setupRevealZone() {
  var pressTimer = null;
  var LONG_PRESS_MS = 500;

  function startPress() {
    clearTimeout(pressTimer);
    pressTimer = setTimeout(function () {
      openSettings();
    }, LONG_PRESS_MS);
  }

  function cancelPress() {
    clearTimeout(pressTimer);
    pressTimer = null;
  }

  els.revealZone.addEventListener("pointerdown", startPress);
  els.revealZone.addEventListener("pointerup", cancelPress);
  els.revealZone.addEventListener("pointercancel", cancelPress);
  els.revealZone.addEventListener("pointerleave", cancelPress);
}

/* ===================== Bootstrap ===================== */

function startClockLoop() {
  renderClock();
  applyBlackoutState();
  setInterval(function () {
    renderClock();
    applyBlackoutState();
  }, 1000);
}

function startWeatherLoop() {
  var REFRESH_MS = 15 * 60 * 1000;

  function tick() {
    if (state.settings.location) {
      fetchWeather(state.settings.location);
    }
  }

  tick();
  state.weatherIntervalId = setInterval(tick, REFRESH_MS);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState !== "visible" || !state.settings.location) return;
    var cache = loadWeatherCache();
    if (!cache || Date.now() - cache.fetchedAtEpochMs > REFRESH_MS) {
      fetchWeather(state.settings.location);
    }
  });
}

function wireEvents() {
  els.tabCity.addEventListener("click", function () {
    switchTab("city");
  });
  els.tabLatlon.addEventListener("click", function () {
    switchTab("latlon");
  });
  els.citySearchBtn.addEventListener("click", handleCitySearch);
  els.cityInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") handleCitySearch();
  });
  els.latlonApplyBtn.addEventListener("click", handleLatlonApply);
  els.settingsSaveBtn.addEventListener("click", handleSettingsSave);
  els.settingsCloseBtn.addEventListener("click", closeSettings);
  els.fullscreenBtn.addEventListener("click", function () {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen();
    }
  });
  setupRevealZone();
}

function init() {
  cacheEls();
  state.settings = loadSettings();
  wireEvents();

  var cachedWeather = loadWeatherCache();
  renderWeather(cachedWeather);

  startClockLoop();
  startWeatherLoop();

  if (!state.settings.location) {
    openSettings();
  }
}

document.addEventListener("DOMContentLoaded", init);
