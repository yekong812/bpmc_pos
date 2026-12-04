import type { MenuTemperature } from "@prisma/client";

export const temperatureLabels: Record<MenuTemperature, string> = { HOT: "Hot", ICE: "Ice" };

export function menuNameWithTemperature(name: string, temperature?: MenuTemperature | null) {
  return temperature ? `${name} (${temperatureLabels[temperature]})` : name;
}
