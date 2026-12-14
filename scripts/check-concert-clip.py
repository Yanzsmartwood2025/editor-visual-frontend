#!/usr/bin/env python3
"""Technical QA only: inspect a locally downloaded Nayla MP4 without sending it anywhere."""
import argparse
import json
import math
import statistics
import subprocess
from fractions import Fraction
from pathlib import Path


def ff(command):
    return subprocess.run(command, check=True, capture_output=True, timeout=30).stdout


def seconds(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def probe(path):
    return json.loads(ff(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]))


def sample_frame(path, position):
    cmd = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-ss", str(position), "-i",
           str(path), "-map", "0:v:0", "-frames:v", "1", "-vf", "scale=96:96:flags=area",
           "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"]
    rgb = ff(cmd)
    if len(rgb) != 96 * 96 * 3:
        raise ValueError("No se pudo decodificar un fotograma.")
    return rgb


def rgb_at(frame, x, y):
    pos = (y * 96 + x) * 3
    return tuple(frame[pos:pos + 3])


def check(path, duration, orientation, require_green):
    info = probe(path)
    videos = [s for s in info.get("streams", []) if s["codec_type"] == "video" and not s.get("disposition", {}).get("attached_pic")]
    audios = [s for s in info.get("streams", []) if s["codec_type"] == "audio"]
    issues = []
    result = {"video": None, "audio": None, "technicalIssues": issues}
    if len(videos) != 1 or len(audios) != 1:
        issues.append("Se espera una pista de imagen y una pista de audio.")
        return result
    v, a = videos[0], audios[0]
    width, height = v["width"], v["height"]
    rate = v.get("avg_frame_rate", "0/1")
    try:
        fps = float(Fraction(rate))
    except (ValueError, ZeroDivisionError):
        fps = 0
    vtime, atime = seconds(v.get("duration")), seconds(a.get("duration"))
    vstart, astart = seconds(v.get("start_time")), seconds(a.get("start_time"))
    result.update(video={"dimensions": [width, height], "fps": fps, "seconds": vtime, "start": vstart},
                  audio={"sampleRate": a.get("sample_rate"), "seconds": atime, "start": astart})
    if (orientation == "portrait" and height <= width) or (orientation == "landscape" and width <= height):
        issues.append("La orientación no coincide con el pedido.")
    if fps < 15:
        issues.append("Tasa de fotogramas desconocida o demasiado baja.")
    tolerance = max(0.12, 2 / fps) if fps else 0.12
    if vtime is None or atime is None or vstart is None or astart is None:
        issues.append("No se pudo comprobar duración e inicio por pista.")
    else:
        if abs(vtime - duration) > tolerance or abs(atime - duration) > tolerance:
            issues.append("Una de las pistas no coincide con la duración pedida.")
        if abs(vstart - astart) > tolerance or abs((vstart + vtime) - (astart + atime)) > tolerance:
            issues.append("Las pistas no comienzan o no terminan juntas.")
    if require_green and vtime and vtime >= 1:
        frames = [sample_frame(path, round(vtime * ratio, 3)) for ratio in (0.15, 0.4, 0.65, 0.9)]
        points = [(x, y) for x in (3, 7, 88, 92) for y in (5, 20, 35, 61, 77, 90)]
        edges = [[rgb_at(frame, x, y) for x, y in points] for frame in frames]
        green_share = [sum(g >= 90 and g >= max(r, b) + 35 for r, g, b in row)/len(points) for row in edges]
        center_green = [[p[1] for p in row if p[1] >= 90 and p[1] >= max(p[0], p[2]) + 35] for row in edges]
        medians = [statistics.median(row) for row in center_green if row]
        result["greenEdgeShare"] = green_share
        result["greenEdgeLumaDrift"] = (max(medians)-min(medians)) if medians else None
        if min(green_share) < 0.80 or (medians and max(medians)-min(medians) > 25):
            issues.append("El verde del borde no es consistente en los fotogramas muestreados.")
        if len(set(frames)) == 1:
            issues.append("Los fotogramas muestreados son idénticos.")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--seconds", required=True, type=int, choices=(3, 5))
    parser.add_argument("--orientation", required=True, choices=("portrait", "landscape"))
    parser.add_argument("--green", action="store_true", help="Muestrea el verde periférico; no certifica un recorte.")
    args = parser.parse_args()
    if not args.path.is_file():
        parser.error("Se necesita un archivo local.")
    try:
        result = check(args.path, args.seconds, args.orientation, args.green)
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as error:
        result = {"technicalIssues": [f"No se pudo inspeccionar el clip: {type(error).__name__}."]}
    result["manualReviewRequired"] = ["sincronía labial", "identidad", "vestuario", "cuerpo entero", "gestos", "estabilidad de cámara"]
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 1 if result["technicalIssues"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
