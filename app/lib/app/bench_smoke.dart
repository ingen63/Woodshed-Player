// #168: measuring mode of the built app for the feasibility check of the migration to Tauri
// (docs/UMBAUPLAN-TAURI.md, M1; WP_SMOKE=bench, tools/spike_bench.py). The same steps as the Tauri
// spike (apps/spike/src/main.ts), so the numbers compare (docs/MIGRATION-MESSUNG.md):
// 1. ready: window shown and the generated test file loaded («BENCH ready» with the wall clock);
// 2. play to sound: from the call of play until the position moves, median of 5;
// 3. long run: rate 0.5, loop 5–15 s, position sampled every 20 ms; a stall is a gap of more than
//    100 ms without movement, the lag is how far the played source time trails the wall clock.
// Temporary library, never the real one.
import 'dart:convert';

import '../player/audio_core.dart';

/// Clock and pause of a measurement; real ones in the app, fake ones in tests.
class BenchTime {
  const BenchTime(this.now, this.sleep);

  /// Time since an arbitrary start.
  final Duration Function() now;
  final Future<void> Function(Duration d) sleep;
}

/// Result of the long run.
class LongRun {
  const LongRun({
    required this.seconds,
    required this.stalls,
    required this.longestGapMs,
    required this.lagMs,
  });

  final double seconds;
  final int stalls;
  final int longestGapMs;
  final int lagMs;

  Map<String, Object> toJson() => {
    'seconds': seconds,
    'stalls': stalls,
    'longestGapMs': longestGapMs,
    'lagMs': lagMs,
  };
}

double _ms(Duration d) => d.inMicroseconds / 1000;

/// Milliseconds from [AudioCore.play] until the position moves; NaN after 2 s without movement.
Future<double> playToSound(AudioCore core, BenchTime time) async {
  core
    ..pause()
    ..seek(0);
  await time.sleep(const Duration(milliseconds: 150));
  final start = core.position;
  final t0 = time.now();
  core.play();
  for (;;) {
    final elapsed = time.now() - t0;
    if (core.position > start) return _ms(elapsed);
    if (elapsed > const Duration(seconds: 2)) return double.nan;
    await time.sleep(const Duration(milliseconds: 1));
  }
}

/// Plays loop [a]–[b] at [rate] for [length] and counts stalls and the lag at the end.
Future<LongRun> longRun(
  AudioCore core,
  BenchTime time,
  Duration length, {
  double a = 5,
  double b = 15,
  double rate = 0.5,
}) async {
  core
    ..pause()
    ..rate = rate
    ..setLoop(a, b)
    ..seek(a);
  await time.sleep(const Duration(milliseconds: 150));
  core.play();
  final p0 = core.position;
  final n0 = core.loopPasses;
  final t0 = time.now();
  var last = p0;
  var lastMove = t0;
  var stalls = 0;
  var longest = Duration.zero;
  var progress = 0.0;
  while (time.now() - t0 < length) {
    await time.sleep(const Duration(milliseconds: 20));
    final p = core.position;
    final now = time.now();
    if (p != last) {
      final gap = now - lastMove;
      if (gap > const Duration(milliseconds: 100)) stalls++;
      if (gap > longest) longest = gap;
      last = p;
      lastMove = now;
    }
    progress = (core.loopPasses - n0) * (b - a) + (p - p0);
  }
  final wall = _ms(time.now() - t0) / 1000;
  core.pause();
  return LongRun(
    seconds: wall,
    stalls: stalls,
    longestGapMs: _ms(longest).round(),
    lagMs: ((wall * rate - progress) / rate * 1000).round(),
  );
}

/// Median of five [playToSound] and the [longRun], as the JSON of the line «BENCH result».
Future<String> benchResult(
  AudioCore core,
  BenchTime time,
  Duration length, {
  required String backend,
}) async {
  final latencies = [for (var i = 0; i < 5; i++) await playToSound(core, time)]
    ..sort();
  final run = await longRun(core, time, length);
  return jsonEncode({
    'backend': backend,
    'playToSoundMs': (latencies[2] * 10).round() / 10,
    ...run.toJson(),
  });
}
