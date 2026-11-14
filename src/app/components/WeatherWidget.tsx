'use client';
import { useState, useEffect } from 'react';

export function WeatherWidget() {
  const [weather, setWeather] = useState<{ temp: number, wind: number } | null>(null);

  useEffect(() => {
    // Default to Lagos coordinates. In a real app, this would come from the Farm's location.
    fetch('https://api.open-meteo.com/v1/forecast?latitude=6.5244&longitude=3.3792&current_weather=true')
      .then(r => r.json())
      .then(d => setWeather({ temp: d.current_weather.temperature, wind: d.current_weather.windspeed }))
      .catch(() => {});
  }, []);

  if (!weather) return null;

  const isHot = weather.temp > 32;
  const isWindy = weather.wind > 20;

  return (
    <div className={`rounded-xl p-4 border ${isHot ? 'bg-amber-50 border-amber-200' : 'bg-sky-50 border-sky-200'} flex items-center gap-4`}>
      <div className="text-3xl">{isHot ? '🌡️' : '⛅'}</div>
      <div>
        <div className="font-semibold text-slate-900">Lagos Weather: {weather.temp}°C</div>
        <div className="text-xs text-slate-600">
          Wind: {weather.wind} km/h
          {isHot && ' · ⚠️ Heatwave warning: reduce feed & monitor DO'}
          {isWindy && ' · ⚠️ High winds: secure nets'}
        </div>
      </div>
    </div>
  );
}
