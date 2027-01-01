"""Cuts and shapes the game's sounds from the CC0 recordings listed in src/client/audio/samples/CREDITS.md.

Usage: python3 -I tools/build-sounds.py <folder with the unpacked downloads> src/client/audio/samples
Needs numpy, scipy, and ffmpeg with libmp3lame. Only for changing the sounds: the results are in the repository.
"""
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

RATE = 44_100
PEAK = 0.89  # Leaves room for the overshoot that MP3 adds.
RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
noise = np.random.default_rng(7).standard_normal


@lru_cache(maxsize=None)
def recording(name, channel):
    path = next(p for p in sorted(RAW.rglob(name)))
    side = ["-af", f"pan=mono|c0=c{channel}"] if channel is not None else ["-ac", "1"]
    done = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), *side, "-ar", str(RATE), "-f", "f32le", "-"], capture_output=True, check=True)
    return np.frombuffer(done.stdout, "f4").astype(float)


def band(x, low=None, high=None, order=2):
    if low: x = sosfilt(butter(order, low, "highpass", fs=RATE, output="sos"), x)
    if high: x = sosfilt(butter(order, high, "lowpass", fs=RATE, output="sos"), x)
    return x


def speed(x, rate):
    """Below 1 is slower and deeper."""
    return np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)


def cut(name, at, length, rate=1.0, channel=None):
    """Takes `length` seconds of the result, starting just before the loudest jump near `at`. Peak becomes 1."""
    x = recording(name, channel)
    near = x[max(0, int((at - 0.03) * RATE)):int((at + 0.12) * RATE)]
    jump = np.argmax(np.abs(near) > 0.25 * np.abs(near).max())
    start = max(0, int((at - 0.03) * RATE)) + max(0, jump - 40)
    x = speed(x[start:start + int(length * rate * RATE) + 2], rate)
    return x / np.abs(x).max()


def swing(name, rate, length, low=180):
    """A whole swoosh, with the rumble of the microphone taken out and the air brought forward."""
    x = speed(recording(name, None), rate)
    x = band(x, low, order=4)
    x = x + 2.2 * band(x, 1500)
    top = int(np.argmax(np.convolve(np.abs(x), np.ones(900) / 900, "same")))
    start = max(0, top - int(0.07 * RATE))
    x = x[start:start + int(length * RATE)]
    return fade(x / np.abs(x).max(), length * 0.5, 0.012)


def fade(x, out, into=0.0):
    x = x.copy()
    n, m = min(len(x), int(out * RATE)), int(into * RATE)
    if n: x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    if m: x[:m] *= np.linspace(0, 1, m)
    return x


def mix(length, *layers):
    """Layers are (seconds, gain, sound)."""
    out = np.zeros(int(length * RATE))
    for at, gain, x in layers:
        i = int(at * RATE)
        part = x[:len(out) - i]
        out[i:i + len(part)] += gain * part
    return out


def drive(x, amount):
    """Saturates like an overloaded microphone. It lifts the tail, which is what makes a shot feel powerful."""
    return np.tanh(amount * x) / np.tanh(amount)


def rumble(length, high, decay):
    t = np.arange(int(length * RATE)) / RATE
    x = band(noise(len(t)), 28, high, 3) * np.exp(-t / decay)
    return x / np.abs(x).max()


def boom(start, end, length, decay):
    """A falling bass note, far below the range of small microphones."""
    t = np.arange(int(length * RATE)) / RATE
    pitch = end + (start - end) * np.exp(-t / 0.05)
    return np.sin(2 * np.pi * np.cumsum(pitch) / RATE) * np.exp(-t / decay)


def dense(x, power):
    """Brings the quiet part after the crack closer to it, as a loud gun does to an ear or a camera. Hiss below -45 dB stays down."""
    block = np.maximum.accumulate(np.pad(np.abs(x), (0, 1))[::-1])[::-1][:-1]  # The loudest point still to come.
    level = np.maximum(block, 0.0056)
    shaped = np.where(block > 0.0056, level ** (power - 1), 0.0056 ** (power - 1))
    smooth = np.convolve(np.pad(shaped, (220, 220), "edge"), np.ones(441) / 441, "valid")
    return x * smooth[:len(x)]


def gun(name, at, channel, length, amount, bass, rate=1.0):
    """One real shot, recorded near the gun: its own low end lifted, then saturated."""
    x = cut(name, at, length, rate, channel)
    x = band(x, 35) + bass * band(x, 45, 190)
    x = dense(x / np.abs(x).max(), 0.62)
    return fade(drive(x / np.abs(x).max(), amount), length * 0.75)


def click(at, rate=1.0, length=0.14, name="equipment_clicks3.wav"):
    return fade(cut(name, at, length, rate), length * 0.5)


def thud(length=0.16, rate=1.0):
    return fade(band(cut("hit12.mp3.flac", 0.15, length, rate), 110), length * 0.6)


def boltwork(rate=1.0):
    """Open, back, forward, lock: a real bolt action."""
    return mix(0.62, (0, 0.8, click(2.18, rate)), (0.13, 0.6, click(2.31, rate)), (0.34, 0.8, click(3.73, rate)), (0.43, 1, click(3.80, rate)))


def sniper(name, at, channel):
    return mix(1.5, (0, 1, gun(name, at, channel, 1.5, 9, 1.8, 0.92)), (0, 0.35, boom(120, 42, 0.5, 0.11)), (0.004, 0.22, rumble(1.4, 420, 0.32)), (0.68, 0.11, boltwork()))


def explosion(firework, at, channel):
    blast = fade(drive(cut(firework, at, 1.7, 0.55), 2.5), 1.1)
    crack = gun("O_21P.wav", 0.43 if channel == 0 else 3.46, channel, 1.2, 5, 2, 0.5)
    return fade(drive(mix(1.9, (0, 0.75, blast), (0, 0.8, crack), (0, 0.9, boom(95, 30, 1.0, 0.24)), (0.01, 0.55, rumble(1.9, 240, 0.5)), (0.05, 0.12, rumble(1.6, 2600, 0.35))), 1.8), 1.0)


def launcher():
    """A deep thump, then the motor of the rocket rushing away."""
    t = np.arange(int(0.8 * RATE)) / RATE
    rush = band(noise(len(t)), 350, 3200) * np.minimum(1, t / 0.05) * np.exp(-t / 0.2)
    thump = gun("H_21P.wav", 0.46, 0, 0.8, 3.5, 2, 0.6)
    return fade(drive(mix(0.9, (0, 1, band(thump, high=2400)), (0, 0.6, boom(140, 50, 0.3, 0.08)), (0.03, 0.45, rush / np.abs(rush).max())), 2.2), 0.5)


PPSH, AK, COLT, NOVA = "P_30P.wav", "C_28P.wav", "A_42P.wav", "O_21P.wav"
RELOAD, RIFLE_RELOAD, SHELL, RACK = "reload.wav", "assaultriflereload1_0.wav", "First Shell.mp3", "Rack.mp3"
SOUNDS = {
    "rifle-1": lambda: gun(AK, 0.61, 0, 0.6, 4, 1.4), "rifle-2": lambda: gun(AK, 3.25, 0, 0.6, 4, 1.4), "rifle-3": lambda: gun(AK, 9.15, 0, 0.6, 4, 1.4),
    "pistol-1": lambda: gun(COLT, 0.94, 0, 0.5, 3.5, 1.2), "pistol-2": lambda: gun(COLT, 5.0, 0, 0.5, 3.5, 1.2), "pistol-3": lambda: gun(COLT, 0.94, 1, 0.5, 3.5, 1.2),
    "smg-1": lambda: gun(PPSH, 0.96, 0, 0.34, 2.5, 1.2, 1.04), "smg-2": lambda: gun(PPSH, 4.38, 0, 0.34, 2.5, 1.2, 1.04),
    "smg-3": lambda: gun(PPSH, 8.24, 1, 0.34, 2.5, 1.2, 1.04), "smg-4": lambda: gun(PPSH, 11.42, 1, 0.34, 2.5, 1.2, 1.04),
    "shotgun-1": lambda: mix(0.8, (0, 1, gun(NOVA, 0.43, 0, 0.8, 10, 2.2, 0.88)), (0, 0.35, boom(130, 48, 0.3, 0.07))),
    "shotgun-2": lambda: mix(0.8, (0, 1, gun(NOVA, 3.46, 0, 0.8, 10, 2.2, 0.88)), (0, 0.35, boom(130, 48, 0.3, 0.07))),
    "shotgun-3": lambda: mix(0.8, (0, 1, gun(NOVA, 0.43, 1, 0.8, 10, 2.2, 0.88)), (0, 0.35, boom(130, 48, 0.3, 0.07))),
    "sniper-1": lambda: sniper("M_21P.wav", 1.03, 0), "sniper-2": lambda: sniper("M_21P.wav", 5.01, 1),
    "launcher-1": launcher,
    "explosion-1": lambda: explosion("bang_01.ogg", 0.01, 0), "explosion-2": lambda: explosion("bang_06.ogg", 0.01, 1),
    "knife-1": lambda: swing("swosh-22.flac", 1.25, 0.24), "knife-2": lambda: swing("swosh-20.flac", 1.25, 0.24), "knife-3": lambda: swing("swosh-16.flac", 1.25, 0.24),
    "katana-1": lambda: swing("swosh-26.flac", 1.0, 0.36, 260), "katana-2": lambda: swing("swosh-39.flac", 1.0, 0.36, 260),
    "hammer-1": lambda: swing("swosh-37.flac", 0.62, 0.6, 90), "hammer-2": lambda: swing("swosh-19.flac", 0.5, 0.6, 90),
    "throw-1": lambda: swing("swosh-25.flac", 0.85, 0.3),
    **{f"hit-body-{i + 1}": (lambda name=name, at=at: fade(drive(band(cut(name, at, 0.26), 70), 1.8), 0.16))
       for i, (name, at) in enumerate([("hit12.mp3.flac", 0.15), ("hit17.mp3.flac", 0.13), ("hit14.mp3.flac", 0.13)])},
    # A crack of metal on top of the blow, so that a head hit is told apart without looking.
    "hit-head-1": lambda: mix(0.3, (0, 0.8, fade(drive(band(cut("hit18.mp3.flac", 0.24, 0.28), 120), 2), 0.18)), (0, 0.85, click(2.18, 0.8, 0.2))),
    "hit-head-2": lambda: mix(0.3, (0, 0.8, fade(drive(band(cut("hit16.mp3.flac", 0.24, 0.28), 120), 2), 0.18)), (0, 0.85, click(3.73, 0.8, 0.2))),
    "kill-1": lambda: mix(0.7, (0, 1, fade(drive(cut("hit29.mp3.flac", 0.21, 0.6, 0.85), 2.2), 0.4)), (0, 0.5, click(3.80, 0.65, 0.25)), (0.09, 0.6, fade(drive(cut("hit28.mp3.flac", 0.17, 0.5, 0.75), 2), 0.35))),
    "hurt-1": lambda: fade(drive(cut("hit06.mp3.flac", 0.27, 0.32, 0.9), 2), 0.22), "hurt-2": lambda: fade(drive(cut("hit13.mp3.flac", 0.16, 0.32, 0.9), 2), 0.22),
    # Every reload ends with its last click just before the weapon is ready.
    "reload-rifle-1": lambda: mix(1.65, (0.12, 0.45, click(0.25, 1, 0.3, RIFLE_RELOAD)), (0.78, 0.8, click(1.04, 1, 0.16, RIFLE_RELOAD)), (0.78, 0.5, thud()), (1.3, 0.8, click(1.20, 1, 0.3, RIFLE_RELOAD))),
    "reload-pistol-1": lambda: mix(1.15, (0.05, 0.5, click(0.10, 1, 0.2, RELOAD)), (0.5, 0.8, click(0.60, 1, 0.2, RELOAD)), (0.5, 0.3, thud(0.12, 1.3)), (0.88, 0.8, click(1.18, 1, 0.26, RELOAD))),
    "reload-smg-1": lambda: mix(1.35, (0.08, 0.5, click(7.23, 0.9)), (0.62, 0.8, click(0.60, 0.8, 0.2, RELOAD)), (0.62, 0.35, thud(0.12, 1.1)), (1.0, 0.6, click(12.16, 1)), (1.12, 0.9, click(22.54, 1))),
    "reload-shotgun-1": lambda: mix(0.7, (0.02, 0.7, click(0.36, 0.9, 0.24, SHELL)), (0.02, 0.25, thud(0.1, 1.3)), (0.33, 0.8, click(0.63, 0.9, 0.17, RACK)), (0.5, 1, click(0.83, 0.9, 0.19, RACK)), (0.5, 0.3, thud(0.12, 0.9))),
    "reload-sniper-1": lambda: mix(2.5, (0.1, 0.8, click(2.18, 0.9)), (0.25, 0.6, click(2.31, 0.9)), (0.85, 0.45, click(5.70, 0.8)), (1.2, 0.45, click(8.97, 0.8)), (1.5, 0.7, click(0.60, 0.75, 0.2, RELOAD)), (1.5, 0.35, thud()), (2.05, 0.8, click(3.73, 0.9)), (2.2, 1, click(3.80, 0.9))),
    "reload-launcher-1": lambda: mix(1.75, (0.08, 0.6, click(2.18, 0.6, 0.25)), (0.7, 0.9, thud(0.3, 0.6)), (0.72, 0.45, click(0.60, 0.5, 0.3, RELOAD)), (1.35, 0.8, click(3.80, 0.6, 0.25)), (1.35, 0.5, thud(0.2, 0.8))),
}


def save(name):
    x = SOUNDS[name]()
    x = fade(x, 0.01)
    x = x / np.abs(x).max() * PEAK
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "96k", str(OUT / f"{name}.mp3")],
                   input=x.astype("f4").tobytes(), check=True)


OUT.mkdir(parents=True, exist_ok=True)
with ThreadPoolExecutor(8) as pool:
    list(pool.map(save, SOUNDS))
print(f"{len(SOUNDS)} sounds, {sum(f.stat().st_size for f in OUT.glob('*.mp3')) // 1024} KB")
