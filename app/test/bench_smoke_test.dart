// #168: the measurements of WP_SMOKE=bench (bench_smoke.dart) with a simulated core on a fake clock.
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:woodshed_player/app/bench_smoke.dart';
import 'package:woodshed_player/player/audio_core.dart';
import 'package:wp_core/wp_types.dart';

/// Core whose position follows a fake clock: it starts [latency] after play, stands still during
/// [stalls] (start, length) and loops between a and b.
class SimCore implements AudioCore {
  SimCore({
    this.latency = Duration.zero,
    this.stalls = const [],
    this.moves = true,
  });

  final Duration latency;
  final List<(Duration, Duration)> stalls;
  final bool moves;
  Duration clock = Duration.zero;
  final calls = <String>[];

  /// Clock at each call of [play].
  final playedAt = <Duration>[];

  double _rate = 1;
  double _a = 0, _b = 0;
  double _base = 0;
  Duration? _since;
  int _passesBase = 0;

  BenchTime get time => BenchTime(() => clock, (d) async => clock += d);

  double get _loopLen => _b > _a + 1 ? _b - _a : 0;

  /// Source seconds played since [_since], without the stalls.
  double get _played {
    final since = _since;
    if (since == null || !moves) return 0;
    var run = clock - since - latency;
    for (final (start, length) in stalls) {
      if (clock > start) {
        final end = start + length;
        run -= (clock < end ? clock : end) - start;
      }
    }
    return run.isNegative ? 0 : run.inMicroseconds / 1e6 * _rate;
  }

  double get _raw => _base + _played;

  @override
  double get position {
    final len = _loopLen;
    if (len == 0 || _raw < _b) return _raw;
    return _a + (_raw - _a) % len;
  }

  @override
  int get loopPasses {
    final len = _loopLen;
    if (len == 0 || _raw < _b) return _passesBase;
    return _passesBase + ((_raw - _a) / len).floor();
  }

  void _settle() {
    _passesBase = loopPasses;
    _base = position;
    _since = _since == null ? null : clock;
  }

  @override
  void play() {
    calls.add('play');
    playedAt.add(clock);
    _settle();
    _since = clock;
  }

  @override
  void pause() {
    calls.add('pause');
    _settle();
    _since = null;
  }

  @override
  void seek(double seconds) {
    calls.add('seek $seconds');
    _settle();
    _base = seconds;
  }

  @override
  set rate(double r) {
    calls.add('rate $r');
    _settle();
    _rate = r;
  }

  @override
  void setLoop(double a, double b) {
    calls.add('loop $a $b');
    _settle();
    _a = a;
    _b = b;
  }

  @override
  bool get isPlaying => _since != null;
  @override
  double get duration => 30;
  @override
  int loadAsync(String path) => 0;
  @override
  int get loadState => 0;
  @override
  double get loadProgress => 1;
  @override
  void clearLoop() {}
  @override
  set volume(double v) {}
  @override
  WpWaveform? waveform(double start, double end, int count) => null;
}

void main() {
  group('#168 play to sound', () {
    test('is the time until the position moves', () async {
      final core = SimCore(latency: const Duration(milliseconds: 12));
      final ms = await playToSound(core, core.time);
      expect(ms, inInclusiveRange(12, 14));
      expect(core.calls.take(3), ['pause', 'seek 0.0', 'play']);
    });

    test('waits 150 ms after the seek before playing', () async {
      final core = SimCore();
      await playToSound(core, core.time);
      expect(core.playedAt.single, const Duration(milliseconds: 150));
    });

    test('a start just at 2 s still counts', () async {
      final core = SimCore(latency: const Duration(seconds: 2));
      expect(await playToSound(core, core.time), 2001);
    });

    test('is NaN when the position never moves', () async {
      final core = SimCore(moves: false);
      expect((await playToSound(core, core.time)).isNaN, isTrue);
      expect(core.clock, lessThan(const Duration(seconds: 3)));
    });
  });

  group('#168 long run', () {
    test(
      'sets rate 0.5 and loop 5–15 s and seeks to 5 before playing',
      () async {
        final core = SimCore();
        await longRun(core, core.time, const Duration(seconds: 1));
        expect(core.calls, [
          'pause',
          'rate 0.5',
          'loop 5.0 15.0',
          'seek 5.0',
          'play',
          'pause',
        ]);
      },
    );

    test('waits 150 ms after the seek and runs exactly the length', () async {
      final core = SimCore();
      final r = await longRun(core, core.time, const Duration(seconds: 1));
      expect(core.playedAt.single, const Duration(milliseconds: 150));
      expect(r.seconds, 1.0);
    });

    test('counts the progress from the passes at the start', () async {
      final core = SimCore();
      await longRun(core, core.time, const Duration(seconds: 50));
      expect(core.loopPasses, greaterThan(0));
      final r = await longRun(core, core.time, const Duration(seconds: 50));
      expect(r.lagMs.abs(), lessThanOrEqualTo(30));
    });

    test('a gap of exactly 100 ms is no stall', () async {
      final core = SimCore(
        stalls: [
          (const Duration(seconds: 5), const Duration(milliseconds: 100)),
        ],
      );
      final r = await longRun(core, core.time, const Duration(seconds: 10));
      expect(r.longestGapMs, 100);
      expect(r.stalls, 0);
    });

    test('steady playback over several passes: no stall, no lag', () async {
      final core = SimCore();
      final r = await longRun(core, core.time, const Duration(seconds: 50));
      expect(r.seconds, closeTo(50, 0.05));
      expect(r.stalls, 0);
      expect(r.longestGapMs, lessThanOrEqualTo(20));
      expect(r.lagMs.abs(), lessThanOrEqualTo(30));
      // 50 s at 0.5x are 25 source seconds: two passes through the 10 s loop
      expect(core.loopPasses, 2);
    });

    test('a stall of 300 ms counts once and shows as lag', () async {
      final core = SimCore(
        stalls: [
          (const Duration(seconds: 10), const Duration(milliseconds: 300)),
        ],
      );
      final r = await longRun(core, core.time, const Duration(seconds: 30));
      expect(r.stalls, 1);
      expect(r.longestGapMs, inInclusiveRange(300, 330));
      expect(r.lagMs, inInclusiveRange(270, 330));
    });

    test('a gap of 100 ms or less is no stall', () async {
      final core = SimCore(
        stalls: [
          (const Duration(seconds: 5), const Duration(milliseconds: 80)),
        ],
      );
      final r = await longRun(core, core.time, const Duration(seconds: 10));
      expect(r.stalls, 0);
      expect(r.longestGapMs, inInclusiveRange(80, 100));
    });
  });

  test('#168 result: median of five, the long run and the backend', () async {
    final core = SimCore(latency: const Duration(milliseconds: 9));
    final json = jsonDecode(
      await benchResult(
        core,
        core.time,
        const Duration(seconds: 2),
        backend: 'test',
      ),
    ) as Map<String, Object?>;
    expect(json.keys, {
      'backend',
      'playToSoundMs',
      'seconds',
      'stalls',
      'longestGapMs',
      'lagMs',
    });
    expect(json['backend'], 'test');
    expect(json['playToSoundMs'], inInclusiveRange(9, 11));
    expect(json['stalls'], 0);
    // five measurements of play to sound, then the long run
    expect(core.calls.where((c) => c == 'play'), hasLength(6));
  });
}
