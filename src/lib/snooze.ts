export interface SnoozePreset {
  label: string;
  shortLabel: string;
  ts: number;
}

export function getSnoozePresets(now = Date.now()): SnoozePreset[] {
  const atNineAm = (d: Date) => {
    d.setHours(9, 0, 0, 0);
    return d.getTime();
  };
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const weekend = new Date(now);
  const daysToSat = (6 - weekend.getDay() + 7) % 7 || 7;
  weekend.setDate(weekend.getDate() + daysToSat);

  const nextMon = new Date(now);
  const daysToMon = (1 - nextMon.getDay() + 7) % 7 || 7;
  nextMon.setDate(nextMon.getDate() + daysToMon);

  return [
    { label: "Tomorrow (9:00 AM)", shortLabel: "Tomorrow", ts: atNineAm(tomorrow) },
    {
      label: "This Weekend (Sat 9:00 AM)",
      shortLabel: "This weekend",
      ts: atNineAm(weekend),
    },
    {
      label: "Next Monday (9:00 AM)",
      shortLabel: "Next Monday",
      ts: atNineAm(nextMon),
    },
  ];
}

export function formatSnoozeUntil(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
