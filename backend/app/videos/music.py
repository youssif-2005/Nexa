"""Original music and sound effects for the standard reel videos, made from numbers (no samples, no licences).

Everything runs at 96 beats per minute, so 5, 10 and 15 seconds are exactly 2, 4 and 6 bars of 4 beats.
Three moods: oriental (darbuka and oud, Hijaz scale), upbeat (kick, claps, plucks) and calm (soft chords, no drums).
"""

import io
import wave

import numpy as np

SR = 44100
BEAT = 0.625  # seconds
MOODS = ("oriental", "upbeat", "calm")


def _t(d: float) -> np.ndarray:
    return np.arange(int(d * SR)) / SR


def _band(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    n = len(x) * 2
    f = np.fft.rfftfreq(n, 1 / SR)
    return np.fft.irfft(np.fft.rfft(x, n) / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 4), n)[: len(x)]


def _hz(semitones: float) -> float:
    return 146.83 * 2 ** (semitones / 12)  # 0 = D3


class Track:
    def __init__(self, seconds: float, seed: int):
        self.n = int(seconds * SR)
        self.rng = np.random.default_rng(seed)
        self.dry = np.zeros((self.n + SR * 3, 2))
        self.wet = np.zeros_like(self.dry)

    def put(self, x: np.ndarray, at: float, gain: float = 1.0, pan: float = 0.0, room: float = 0.15) -> None:
        i = max(0, int(at * SR))
        x = x[: max(0, len(self.dry) - i)] * gain
        both = np.stack([x * np.sqrt((1 - pan) / 2), x * np.sqrt((1 + pan) / 2)], 1) * 1.41
        self.dry[i : i + len(x)] += both
        self.wet[i : i + len(x)] += both * room

    def noise(self, d: float) -> np.ndarray:
        return self.rng.normal(size=int(d * SR))

    # ---- instruments
    def dum(self) -> np.ndarray:
        t = _t(0.5)
        body = np.sin(2 * np.pi * (72 * t + 2.2 * (1 - np.exp(-t / 0.045)))) * np.exp(-t / 0.16)
        return body + 0.35 * _band(self.noise(0.5), 200, 1800) * np.exp(-t / 0.012)

    def tek(self) -> np.ndarray:
        t = _t(0.22)
        ring = 0.5 * np.sin(2 * np.pi * 410 * t) * np.exp(-t / 0.05) + 0.3 * np.sin(2 * np.pi * 930 * t) * np.exp(
            -t / 0.03
        )
        return _band(self.noise(0.22), 1400, 7500) * np.exp(-t / 0.028) + ring

    def hat(self) -> np.ndarray:
        return _band(self.noise(0.13), 7000, 15000) * np.exp(-_t(0.13) / 0.035)

    def clap(self) -> np.ndarray:
        t = _t(0.3)
        hits = sum(np.exp(-abs(t - d) / 0.004) for d in (0.0, 0.012, 0.024))
        return _band(self.noise(0.3), 900, 5000) * (np.exp(-t / 0.07) + hits) * 0.6

    def pluck(self, hz: float, d: float = 1.1, bright: float = 0.55) -> np.ndarray:
        """A plucked string (Karplus-Strong), one period at a time."""
        n, m = int(SR / hz), int(d * SR)
        e = self.rng.uniform(-1, 1, n)
        e = np.convolve(np.r_[e, e], np.ones(5) / 5, "same")[n:]
        e = e - 0.8 * np.roll(e, int(n * 0.18))
        y = np.zeros(m + n)
        y[:n] = e
        for i in range(n, m, n):
            p = y[i - n : i]
            q = np.r_[y[i - n - 1] if i > n else 0, p[:-1]]
            y[i : i + n] = 0.9965 * (bright * p + (1 - bright) * q)
        y = y[:m] * np.exp(-_t(d)[:m] / 0.55)
        k = int(0.02 * SR)
        y[-k:] *= np.linspace(1, 0, k)
        return _band(y, 90, 6000)

    def pad(self, hz: float, d: float) -> np.ndarray:
        t = _t(d)
        tone = sum(np.sin(2 * np.pi * hz * k * (1 + det) * t) / k**1.7 for k in (1, 2, 3) for det in (-0.0012, 0.0012))
        return tone * np.minimum(1, t / 0.35) * np.minimum(1, (d - t) / 0.5) * 0.3

    def bass(self, hz: float, d: float = 1.1) -> np.ndarray:
        t = _t(d)
        tone = np.sin(2 * np.pi * hz * t) + 0.3 * np.sin(4 * np.pi * hz * t)
        return tone * np.exp(-t / 0.5) * np.minimum(1, t / 0.008)

    # ---- effects
    def whoosh(self, d: float) -> np.ndarray:
        p = np.linspace(0, 1, int(d * SR))
        x = self.noise(d)[: len(p)]
        return (_band(x, 200, 900) * (1 - p) + _band(x, 1200, 5000) * p * 1.2) * np.sin(np.pi * p**1.6) ** 2

    def ding(self, hz: float) -> np.ndarray:
        t = _t(0.7)
        return np.sin(2 * np.pi * hz * t) * np.exp(-t / 0.16)

    def key(self) -> np.ndarray:
        return _band(self.noise(0.032), 1800, 7000) * np.exp(-_t(0.032) / 0.0043)

    def master(self) -> np.ndarray:
        n = len(self.wet) * 2
        t = _t(1.3)
        out = self.dry.copy()
        for c in (0, 1):
            ir = _band(self.noise(1.3) * np.exp(-t / 0.28), 250, 5000)
            out[:, c] += np.fft.irfft(np.fft.rfft(self.wet[:, c], n) * np.fft.rfft(ir, n), n)[: len(out)] * 0.045
        x = out[: self.n]
        x = np.tanh(x / (np.percentile(abs(x), 99.7) + 1e-9) * 0.95)
        k = int(0.35 * SR)
        x[-k:] *= np.linspace(1, 0, k)[:, None] ** 1.2
        return x * 0.84 / (abs(x).max() + 1e-9)


# One melody phrase per bar: (beat, semitones from D, loudness)
_HIJAZ = [
    [(0, 12, 1), (0.5, 10, 0.7), (0.75, 8, 0.6), (1, 7, 0.9), (1.5, 5, 0.7), (1.75, 4, 0.7), (2, 5, 0.9), (3, 7, 0.8)],
    [(0, 5, 1), (0.5, 7, 0.7), (1, 8, 0.9), (1.5, 7, 0.8), (1.75, 5, 0.6), (2, 4, 1), (2.5, 1, 0.7), (3, 0, 1)],
    [(0, 7, 1), (0.5, 7, 0.6), (0.75, 8, 0.6), (1, 7, 0.9), (1.5, 5, 0.7), (2, 4, 0.9), (2.5, 5, 0.7), (3, 1, 0.9)],
    [(0, 12, 1), (0.5, 12, 0.6), (1, 12, 1), (1.5, 10, 0.6), (2, 8, 0.9), (2.5, 7, 0.7), (3, 5, 0.8), (3.5, 4, 0.8)],
]
_HIJAZ_END = [
    (0, 0, 1),
    (0.5, 4, 0.7),
    (1, 7, 0.9),
    (1.5, 8, 0.7),
    (2, 5, 0.8),
    (2.25, 4, 0.8),
    (2.5, 1, 0.8),
    (3, 0, 1.1),
]
_CHORDS = [(0, 4, 7), (-3, 0, 4), (-7, -3, 0), (-5, -1, 2)]  # D, Bm, G, A


def _oriental(k: Track, bars: int) -> None:
    for bar in range(bars):
        o = bar * 4
        hits = [(0, "d", 1), (0.5, "t", 0.8), (1.5, "t", 0.75), (2, "d", 1), (3, "t", 0.85), (3.5, "t", 0.25)]
        if bar == 0:
            hits = [
                (0, "d", 0.8),
                (1, "d", 1.1),
                (1.5, "t", 0.7),
                (2, "d", 1),
                (2.5, "t", 0.8),
                (3, "t", 0.9),
                (3.5, "t", 0.7),
            ]
        for b, kind, g in hits:
            hit = k.dum() * 0.95 if kind == "d" else k.tek() * 0.5
            k.put(hit, (o + b) * BEAT, g, 0 if kind == "d" else 0.15)
        for s in range(16):
            if bar or s >= 4:
                k.put(k.hat(), (o + s / 4) * BEAT, 0.28 if s % 4 == 2 else 0.13, 0.35)
        for b, note, g in _HIJAZ_END if bar == bars - 1 else _HIJAZ[bar % 4]:
            k.put(k.pluck(_hz(note + 12)), (o + b) * BEAT, g * 0.6, -0.18, 0.3)
            k.put(k.pluck(_hz(note)), (o + b) * BEAT + 0.006, g * 0.4, 0.12, 0.2)
        for b in (0, 2):
            k.put(k.bass(_hz(-12)), (o + b) * BEAT, 0.34, 0, 0)


def _upbeat(k: Track, bars: int) -> None:
    for bar in range(bars):
        o, chord = bar * 4, _CHORDS[bar % 4] if bar < bars - 1 else _CHORDS[0]
        for b in range(4):
            if bar or b >= 1:
                k.put(k.dum(), (o + b) * BEAT, 0.95, 0, 0.05)
            if b % 2:
                k.put(k.clap(), (o + b) * BEAT, 0.42, -0.1, 0.3)
            k.put(k.hat(), (o + b + 0.5) * BEAT, 0.34, 0.3)
            k.put(k.bass(_hz(chord[0] - 12), 0.5), (o + b + 0.5) * BEAT, 0.42, 0, 0)
        for i, step in enumerate((0, 0.75, 1.5, 2, 2.75, 3.5)):
            k.put(
                k.pluck(_hz(chord[i % 3] + 12 + 12 * (i // 3)), 0.8, 0.7), (o + step) * BEAT, 0.62, -0.3 + 0.12 * i, 0.4
            )
        for note in chord:
            k.put(k.pad(_hz(note), 4 * BEAT + 0.4), o * BEAT, 0.13, 0, 0.3)


def _calm(k: Track, bars: int) -> None:
    for bar in range(bars):
        o, chord = bar * 4, _CHORDS[bar % 4] if bar < bars - 1 else _CHORDS[0]
        for i, note in enumerate(chord):
            k.put(k.pad(_hz(note), 4 * BEAT + 0.6), o * BEAT, 0.3, -0.4 + 0.4 * i, 0.6)
        k.put(k.bass(_hz(chord[0] - 12), 2), o * BEAT, 0.3, 0, 0.1)
        for i in range(8 if bar < bars - 1 else 5):
            note = chord[(0, 1, 2, 1)[i % 4]] + (24 if i in (3, 6) else 12)
            k.put(k.pluck(_hz(note), 1.5, 0.45), (o + i / 2) * BEAT, 0.5 if i % 4 == 0 else 0.36, 0.25 * (-1) ** i, 0.8)


def compose(
    seconds: int, mood: str, cuts: list[float], reveal: float | None, typing: tuple[float, ...], seed: int
) -> bytes:
    """A stereo WAV: the music, a whoosh on every cut, the opening, and soft key clicks while the comment is typed."""
    k = Track(seconds, seed)
    {"oriental": _oriental, "upbeat": _upbeat, "calm": _calm}[mood](k, round(seconds / (4 * BEAT)))
    soft = 0.45 if mood == "calm" else 1.0
    for c in cuts:
        k.put(k.whoosh(0.34), c - 0.22, 0.42 * soft, float(k.rng.uniform(-0.4, 0.4)), 0.2)
    if reveal is not None:
        k.put(k.whoosh(0.6), reveal - 0.1, 0.55 * soft, -0.2, 0.3)
    for at in typing:
        k.put(k.key(), at, 0.5 * soft, 0.1, 0.05)
    if typing:
        k.put(k.ding(1174.7), typing[-1] + 0.12, 0.17, 0.1, 0.4)
        k.put(k.ding(1760.0), typing[-1] + 0.21, 0.17, 0.1, 0.4)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((k.master() * 32767).astype("<i2").tobytes())
    return buf.getvalue()
