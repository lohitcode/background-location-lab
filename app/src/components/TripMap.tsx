import { useMemo } from "react";
import { WebView } from "react-native-webview";
import type { LocationPoint } from "../types";

function buildHtml(points: LocationPoint[]): string {
  const data = JSON.stringify(
    points.map((point) => ({
      lat: point.lat,
      lng: point.lng,
      source: point.source,
      accuracy: point.accuracy,
      capturedAt: point.capturedAt,
    })),
  ).replace(/</g, "\\u003c");

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map { height: 100%; margin: 0; background: #0b0f14; }
    .leaflet-control-attribution { background: rgba(11,15,20,.8) !important; color: #8b9bb0 !important; }
    .leaflet-control-attribution a { color: #38e8c6 !important; }
    .leaflet-control-zoom a { background: #121821 !important; color: #e6edf3 !important; border-color: #1e2a36 !important; }
    .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.9) saturate(0.8); }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const points = ${data};
    const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([17.385, 78.4867], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      subdomains: 'abc',
      maxZoom: 19
    }).addTo(map);
    const colors = { foreground: '#3ddc97', background: '#f5a524', closed: '#ff6b6b', unknown: '#8b9bb0' };
    const latlngs = points.map((p) => [p.lat, p.lng]);
    if (latlngs.length > 0) {
      L.polyline(latlngs, { color: '#38e8c6', weight: 4, opacity: 0.95 }).addTo(map);
      points.forEach((p) => {
        L.circleMarker([p.lat, p.lng], {
          radius: 4,
          color: '#081014',
          weight: 1,
          fillColor: colors[p.source] || colors.unknown,
          fillOpacity: 1
        }).addTo(map);
      });
      map.fitBounds(L.latLngBounds(latlngs), { padding: [28, 28], maxZoom: 17 });
    }
  </script>
</body>
</html>`;
}

export default function TripMap({ points }: { points: LocationPoint[] }) {
  const html = useMemo(() => buildHtml(points), [points]);
  return (
    <WebView
      originWhitelist={["*"]}
      source={{ html }}
      style={{ flex: 1, backgroundColor: "#0b0f14" }}
      javaScriptEnabled
      domStorageEnabled
      setSupportMultipleWindows={false}
    />
  );
}
