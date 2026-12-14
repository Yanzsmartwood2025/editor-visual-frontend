export const videoStudioModes = [
  { id: "image", label: "Fotografía a video", detail: "Wan 2.2 TI2V 5B · clip sin audio disponible para cotizar", enabled: true },
  { id: "text", label: "Texto a video", detail: "Falta validar el motor sin imagen inicial", enabled: false },
  { id: "frames", label: "Fotograma inicial y final", detail: "Falta un motor que acepte ambos fotogramas", enabled: false },
  { id: "reference", label: "Referencias de personajes", detail: "Falta probar la conservación de identidad", enabled: false },
  { id: "sing", label: "Fotografía + audio", detail: "Canto y habla · Wan 2.2 S2V 14B aún sin prueba real", enabled: false },
  { id: "motion", label: "Transferencia de movimientos", detail: "Falta un motor probado con un video conductor", enabled: false },
  { id: "extend", label: "Extender video", detail: "Falta un motor de continuación probado", enabled: false },
] as const;

export const cameraDirections = {
  free: "",
  fixed: "Cámara fija y estable, sin paneo ni zoom.",
  push: "La cámara se acerca lentamente.",
  lateral: "La cámara se desplaza suavemente de lado.",
} as const;

export function buildVideoPrompt(text: string, angle: keyof typeof cameraDirections) {
  const brief = text.trim();
  if (!brief || angle === "free") return brief;
  return `${cameraDirections[angle]} ${brief}`.slice(0, 1500);
}
