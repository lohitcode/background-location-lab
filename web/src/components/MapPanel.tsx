import L from "leaflet";
import { useEffect, useRef } from "react";
import type { Point, Trip } from "../types";

type Props = {
  points: Point[];
  activeTrip: Trip | null;
  fitKey: number;
};

export default function MapPanel({ points, activeTrip, fitKey }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const lineRef = useRef<L.Polyline | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const accuracyRef = useRef<L.Circle | null>(null);
  const fittedTripRef = useRef<string | null>(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([17.385, 78.4867], 13);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      subdomains: "abc",
      maxZoom: 19,
    }).addTo(map);

    lineRef.current = L.polyline([], {
      color: "#38e8c6",
      weight: 3,
      opacity: 0.9,
    }).addTo(map);

    accuracyRef.current = L.circle([17.385, 78.4867], {
      radius: 0,
      color: "#38e8c6",
      weight: 1,
      fillOpacity: 0.08,
      opacity: 0,
    }).addTo(map);

    markerRef.current = L.circleMarker([17.385, 78.4867], {
      radius: 7,
      color: "#081014",
      weight: 2,
      fillColor: "#38e8c6",
      fillOpacity: 0,
      opacity: 0,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      lineRef.current = null;
      markerRef.current = null;
      accuracyRef.current = null;
    };
  }, []);

  useEffect(() => {
    const line = lineRef.current;
    const marker = markerRef.current;
    const accuracy = accuracyRef.current;
    if (!line || !marker || !accuracy) return;

    const latlngs = points.map((point) => [point.lat, point.lng] as [number, number]);
    line.setLatLngs(latlngs);

    const last = points[points.length - 1];
    if (!last) {
      line.setLatLngs([]);
      marker.setStyle({ opacity: 0, fillOpacity: 0 });
      accuracy.setStyle({ opacity: 0, fillOpacity: 0 });
      return;
    }

    marker.setStyle({ opacity: 1, fillOpacity: 1 });
    marker.setLatLng([last.lat, last.lng]);
    accuracy.setStyle({ opacity: 1, fillOpacity: 0.08 });
    accuracy.setLatLng([last.lat, last.lng]);
    accuracy.setRadius(Math.max(last.accuracy ?? 0, 1));
  }, [points]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || points.length === 0) return;
    if (fittedTripRef.current === activeTrip?.id) return;
    map.fitBounds(L.latLngBounds(points.map((point) => [point.lat, point.lng] as [number, number])), {
      padding: [40, 40],
      maxZoom: 17,
    });
    fittedTripRef.current = activeTrip?.id ?? null;
  }, [activeTrip?.id, points]);

  useEffect(() => {
    if (fitKey === 0) return;
    const map = mapRef.current;
    const current = pointsRef.current;
    if (!map || current.length === 0) return;
    map.fitBounds(
      L.latLngBounds(current.map((point) => [point.lat, point.lng] as [number, number])),
      { padding: [40, 40], maxZoom: 17 },
    );
  }, [fitKey]);

  return <div ref={containerRef} className="map" />;
}
