/// Dart-Anbindung des Audio-Kerns (packages/audio-core/include/wp_core.h).
/// Alle Aufrufe sind kurz und laufen direkt im Haupt-Isolate. Laden geht mit [WpPlayer.loadAsync] im
/// Hintergrund; [WpPlayer.load] wartet dagegen, bis die ganze Datei dekodiert ist.
/// Ein Test (app/test/ffi_coverage_test.dart) prüft, dass jede Funktion aus wp_core.h hier angebunden ist.
library;

import 'dart:async';
import 'dart:ffi';
import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';

import 'package:ffi/ffi.dart';

import 'wp_types.dart';

export 'wp_types.dart';

String? _libraryPath;

/// Nur für Tests: Pfad der Kern-Bibliothek (z. B. `packages/audio-core/build/libwp_core.dylib`), vor dem ersten Aufruf setzen.
set wpCoreLibraryPath(String path) => _libraryPath = path;

final DynamicLibrary _lib = () {
  if (_libraryPath != null) return DynamicLibrary.open(_libraryPath!);
  if (Platform.isMacOS) {
    return DynamicLibrary.open('wp_core.framework/wp_core');
  }
  if (Platform.isAndroid || Platform.isLinux) {
    return DynamicLibrary.open('libwp_core.so');
  }
  if (Platform.isWindows) return DynamicLibrary.open('wp_core.dll');
  throw UnsupportedError('Platform not supported: ${Platform.operatingSystem}');
}();

final class _Player extends Opaque {}

final class _TrimResult extends Opaque {}

/// #188: `wp_seq_event` of wp_core.h.
final class _SeqEvent extends Struct {
  @Double()
  external double beat;
  @Double()
  external double length;
  @Float()
  external double volume;
  @Float()
  external double pan;
  @Int32()
  external int sample;
  @Int32()
  external int track;
}

final _create = _lib
    .lookupFunction<Pointer<_Player> Function(), Pointer<_Player> Function()>(
      'wp_create',
    );
final _destroy = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>),
      void Function(Pointer<_Player>)
    >('wp_destroy');
final _load = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Pointer<Utf8>),
      int Function(Pointer<_Player>, Pointer<Utf8>)
    >('wp_load');
final _loadAsync = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Pointer<Utf8>),
      int Function(Pointer<_Player>, Pointer<Utf8>)
    >('wp_load_async');
final _loadState = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_load_state');
final _loadProgress = _lib
    .lookupFunction<
      Double Function(Pointer<_Player>),
      double Function(Pointer<_Player>)
    >('wp_load_progress');
final _loadWait = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_load_wait');
final _fileDuration = _lib
    .lookupFunction<
      Double Function(Pointer<Utf8>),
      double Function(Pointer<Utf8>)
    >('wp_file_duration');
final _errorMessage = _lib
    .lookupFunction<Pointer<Utf8> Function(Int32), Pointer<Utf8> Function(int)>(
      'wp_error_message',
    );
final _play = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>),
      void Function(Pointer<_Player>)
    >('wp_play');
final _pause = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>),
      void Function(Pointer<_Player>)
    >('wp_pause');
final _isPlaying = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_is_playing');
final _seek = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Double),
      void Function(Pointer<_Player>, double)
    >('wp_seek');
final _setRate = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Double),
      void Function(Pointer<_Player>, double)
    >('wp_set_rate');
final _setLoop = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Double, Double),
      void Function(Pointer<_Player>, double, double)
    >('wp_set_loop');
final _setVolume = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Float),
      void Function(Pointer<_Player>, double)
    >('wp_set_volume');
final _position = _lib
    .lookupFunction<
      Double Function(Pointer<_Player>),
      double Function(Pointer<_Player>)
    >('wp_position');
final _duration = _lib
    .lookupFunction<
      Double Function(Pointer<_Player>),
      double Function(Pointer<_Player>)
    >('wp_duration');
final _loopPasses = _lib
    .lookupFunction<
      Int64 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_loop_passes');
final _waveform = _lib
    .lookupFunction<
      Int32 Function(
        Pointer<_Player>,
        Double,
        Double,
        Int32,
        Pointer<Float>,
        Pointer<Float>,
      ),
      int Function(
        Pointer<_Player>,
        double,
        double,
        int,
        Pointer<Float>,
        Pointer<Float>,
      )
    >('wp_waveform');

final _mStart = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>),
      void Function(Pointer<_Player>)
    >('wp_metro_start');
final _mStop = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>),
      void Function(Pointer<_Player>)
    >('wp_metro_stop');
final _mIsRunning = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_metro_is_running');
final _mSetBpm = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32),
      void Function(Pointer<_Player>, int)
    >('wp_metro_set_bpm');
final _mBpm = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_metro_bpm');
final _mSetMeter = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32),
      void Function(Pointer<_Player>, int)
    >('wp_metro_set_meter');
final _mSetSub = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32),
      void Function(Pointer<_Player>, int)
    >('wp_metro_set_subdivision');
final _mSetVolume = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Float),
      void Function(Pointer<_Player>, double)
    >('wp_metro_set_volume');
final _mSetRamp = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32, Int32, Int32, Int32, Int32),
      void Function(Pointer<_Player>, int, int, int, int, int)
    >('wp_metro_set_ramp');
final _mSetRampTimed = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32, Int32, Int32, Int32),
      void Function(Pointer<_Player>, int, int, int, int)
    >('wp_metro_set_ramp_timed');

// #188: the sample sequencer, bound so the binding covers the whole C-API (test/ffi_coverage_test.dart). The
// frozen Flutter app does not use it; the lookups run only when [wpSequencerBindings] is read.
final _seqSampleLoad = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Pointer<Utf8>),
      int Function(Pointer<_Player>, Pointer<Utf8>)
    >('wp_seq_sample_load');
final _seqSampleLoadMemory = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Pointer<Void>, Size),
      int Function(Pointer<_Player>, Pointer<Void>, int)
    >('wp_seq_sample_load_memory');
final _seqSampleLoadPcm = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Pointer<Float>, Int32, Int32, Int32),
      int Function(Pointer<_Player>, Pointer<Float>, int, int, int)
    >('wp_seq_sample_load_pcm');
final _seqSampleFree = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Int32),
      int Function(Pointer<_Player>, int)
    >('wp_seq_sample_free');
final _seqSchedule = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Double, Pointer<_SeqEvent>, Int32),
      int Function(Pointer<_Player>, double, Pointer<_SeqEvent>, int)
    >('wp_seq_schedule');
final _seqClearFrom = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Double),
      int Function(Pointer<_Player>, double)
    >('wp_seq_clear_from');
final _seqStart = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Double),
      int Function(Pointer<_Player>, double)
    >('wp_seq_start');
final _seqStop = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>),
      void Function(Pointer<_Player>)
    >('wp_seq_stop');
final _seqIsRunning = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_seq_is_running');
final _seqSetBpm = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Double),
      void Function(Pointer<_Player>, double)
    >('wp_seq_set_bpm');
final _seqBpm = _lib
    .lookupFunction<
      Double Function(Pointer<_Player>),
      double Function(Pointer<_Player>)
    >('wp_seq_bpm');
final _seqSetLoop = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Double, Double),
      void Function(Pointer<_Player>, double, double)
    >('wp_seq_set_loop');
final _seqLoopPasses = _lib
    .lookupFunction<
      Int64 Function(Pointer<_Player>),
      int Function(Pointer<_Player>)
    >('wp_seq_loop_passes');
final _seqSetRamp = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32, Double, Double, Double, Int32),
      void Function(Pointer<_Player>, int, double, double, double, int)
    >('wp_seq_set_ramp');
final _seqTrackVolume = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32, Float),
      void Function(Pointer<_Player>, int, double)
    >('wp_seq_track_volume');
final _seqTrackMute = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Int32, Int32),
      void Function(Pointer<_Player>, int, int)
    >('wp_seq_track_mute');
// #204: envelope per track.
final _seqTrackEnvelope = _lib
    .lookupFunction<
      Int32 Function(Pointer<_Player>, Int32, Double, Double, Int32),
      int Function(Pointer<_Player>, int, double, double, int)
    >('wp_seq_track_envelope');
// #203: beat and time of the same block, and the start time of a recording in that clock.
final _seqTiming = _lib
    .lookupFunction<
      Void Function(Pointer<_Player>, Pointer<Double>, Pointer<Double>),
      void Function(Pointer<_Player>, Pointer<Double>, Pointer<Double>)
    >('wp_seq_timing');
final _recStartTime = _lib.lookupFunction<Double Function(), double Function()>(
  'wp_rec_start_time',
);
final _seqPositionBeats = _lib
    .lookupFunction<
      Double Function(Pointer<_Player>),
      double Function(Pointer<_Player>)
    >('wp_seq_position_beats');

/// #188: the bound sequencer functions (see above).
List<Function> get wpSequencerBindings => [
  _seqSampleLoad,
  _seqSampleLoadMemory,
  _seqSampleLoadPcm,
  _seqSampleFree,
  _seqSchedule,
  _seqClearFrom,
  _seqStart,
  _seqStop,
  _seqIsRunning,
  _seqSetBpm,
  _seqBpm,
  _seqSetLoop,
  _seqLoopPasses,
  _seqSetRamp,
  _seqTrackVolume,
  _seqTrackMute,
  _seqPositionBeats,
  _seqTrackEnvelope,
  _seqTiming,
  _recStartTime,
];

final _recAvailable = _lib.lookupFunction<Int32 Function(), int Function()>(
  'wp_rec_available',
);
final _recSourceAvailable = _lib
    .lookupFunction<Int32 Function(Int32), int Function(int)>(
      'wp_rec_source_available',
    );
final _recStart = _lib
    .lookupFunction<Int32 Function(Pointer<Utf8>), int Function(Pointer<Utf8>)>(
      'wp_rec_start',
    );
final _recStartSource = _lib
    .lookupFunction<
      Int32 Function(Pointer<Utf8>, Int32),
      int Function(Pointer<Utf8>, int)
    >('wp_rec_start_source');
final _recStartArmed = _lib
    .lookupFunction<
      Int32 Function(Pointer<Utf8>, Int32, Double, Double),
      int Function(Pointer<Utf8>, int, double, double)
    >('wp_rec_start_armed');
final _recStartArmedTail = _lib
    .lookupFunction<
      Int32 Function(Pointer<Utf8>, Int32, Double, Double, Double),
      int Function(Pointer<Utf8>, int, double, double, double)
    >('wp_rec_start_armed_tail');
final _recGateState = _lib.lookupFunction<Int32 Function(), int Function()>(
  'wp_rec_gate_state',
);
final _recKeptSeconds = _lib
    .lookupFunction<Double Function(), double Function()>(
      'wp_rec_kept_seconds',
    );
final _recStop = _lib.lookupFunction<Void Function(), void Function()>(
  'wp_rec_stop',
);
final _recIsRecording = _lib.lookupFunction<Int32 Function(), int Function()>(
  'wp_rec_is_recording',
);
final _recSeconds = _lib.lookupFunction<Double Function(), double Function()>(
  'wp_rec_seconds',
);
final _recLevel = _lib.lookupFunction<Float Function(), double Function()>(
  'wp_rec_level',
);
final _recOnlySilence = _lib.lookupFunction<Int32 Function(), int Function()>(
  'wp_rec_only_silence',
);
final _recOsStatus = _lib.lookupFunction<Int32 Function(), int Function()>(
  'wp_rec_os_status',
);
final _recError = _lib
    .lookupFunction<Pointer<Utf8> Function(), Pointer<Utf8> Function()>(
      'wp_rec_error',
    );
final _recSetInput = _lib
    .lookupFunction<Int32 Function(Int32), int Function(int)>(
      'wp_rec_set_input',
    );
// #216: input device and channels of the recording. Bound so that the binding covers wp_core.h; the
// Flutter app records from the default input device.
final _recInputs = _lib.lookupFunction<Int32 Function(), int Function()>(
  'wp_rec_inputs',
);
final _recInputId = _lib
    .lookupFunction<Pointer<Utf8> Function(Int32), Pointer<Utf8> Function(int)>(
      'wp_rec_input_id',
    );
final _recInputName = _lib
    .lookupFunction<Pointer<Utf8> Function(Int32), Pointer<Utf8> Function(int)>(
      'wp_rec_input_name',
    );
final _recInputChannels = _lib
    .lookupFunction<Int32 Function(Int32), int Function(int)>(
      'wp_rec_input_channels',
    );
final _recInputIsDefault = _lib
    .lookupFunction<Int32 Function(Int32), int Function(int)>(
      'wp_rec_input_is_default',
    );
final _recChooseInput = _lib
    .lookupFunction<
      Int32 Function(Pointer<Utf8>, Int32, Int32),
      int Function(Pointer<Utf8>, int, int)
    >('wp_rec_choose_input');

/// #216: the input selection of wp_core.h, not used by the Flutter app.
List<Function> get wpRecordingInputBindings => [
  _recInputs,
  _recInputId,
  _recInputName,
  _recInputChannels,
  _recInputIsDefault,
  _recChooseInput,
];

/// Ein Player mit eigenem Audiogerät.
class WpPlayer {
  WpPlayer() : _p = _create() {
    if (_p == nullptr) throw WpException('Could not create audio core');
  }

  final Pointer<_Player> _p;

  /// Lädt eine Datei (MP3, WAV, FLAC). Wirft bei Fehlern.
  void load(String path) {
    final c = path.toNativeUtf8();
    try {
      final r = _load(_p, c);
      if (r != 0) {
        throw WpException(
          'Could not load file: ${_errorMessage(r).toDartString()}',
        );
      }
    } finally {
      malloc.free(c);
    }
  }

  /// Startet das Laden im Hintergrund. [WpCode.ok] oder Fehlercode (< 0); ein laufendes Laden wird abgebrochen.
  int loadAsync(String path) {
    final c = path.toNativeUtf8();
    try {
      return _loadAsync(_p, c);
    } finally {
      malloc.free(c);
    }
  }

  /// `WpCode.load*` oder Fehlercode (< 0) des letzten Ladens.
  int get loadState => _loadState(_p);

  /// Fortschritt 0–1 des laufenden bzw. letzten Ladens.
  double get loadProgress => _loadProgress(_p);

  /// Wartet, bis das laufende Laden fertig ist. [WpCode.ok] oder Fehlercode.
  int loadWait() => _loadWait(_p);

  /// English text of the core for an error code, for logs only (UI: `loadErrorMessage`).
  static String errorMessage(int code) => _errorMessage(code).toDartString();

  void play() => _play(_p);
  void pause() => _pause(_p);
  bool get isPlaying => _isPlaying(_p) != 0;
  void seek(double seconds) => _seek(_p, seconds);

  /// 0,1–2,0, Tonhöhe bleibt gleich.
  set rate(double r) => _setRate(_p, r);

  /// Loop A–B in Sekunden; `b <= a + 1` schaltet ihn aus.
  void setLoop(double a, double b) => _setLoop(_p, a, b);
  void clearLoop() => _setLoop(_p, 0, 0);
  set volume(double v) => _setVolume(_p, v);
  double get position => _position(_p);
  double get duration => _duration(_p);

  /// Loop-Durchgänge seit dem Start (#29); Seek zählt nicht. Massgebend ist die Differenz zweier Abfragen.
  int get loopPasses => _loopPasses(_p);

  /// Wellenform des geladenen Titels (#28): [count] gleich lange Abschnitte über [start]–[end] Sekunden,
  /// je Abschnitt Minimum und Maximum (−1…1). Schnell, auch für die Übersicht des ganzen Titels.
  /// `null`, wenn kein Titel geladen ist, `count < 1`, `start >= end` oder der Bereich ausserhalb liegt.
  WpWaveform? waveform(double start, double end, int count) {
    if (count < 1) return null;
    final mins = malloc<Float>(count);
    final maxs = malloc<Float>(count);
    try {
      if (_waveform(_p, start, end, count, mins, maxs) != WpCode.ok) {
        return null;
      }
      return WpWaveform(
        Float32List.fromList(mins.asTypedList(count)),
        Float32List.fromList(maxs.asTypedList(count)),
      );
    } finally {
      malloc.free(mins);
      malloc.free(maxs);
    }
  }

  void dispose() => _destroy(_p);

  // ---- Metronom (läuft mit und ohne Titel) ----
  void metronomeStart() => _mStart(_p);
  void metronomeStop() => _mStop(_p);
  bool get metronomeRunning => _mIsRunning(_p) != 0;
  set metronomeBpm(int bpm) => _mSetBpm(_p, bpm);

  /// Aktuelles Tempo; ändert sich bei automatischer Steigerung.
  int get metronomeBpm => _mBpm(_p);

  /// Schläge pro Takt: 2, 3, 4 oder 6 (6/8).
  set metronomeMeter(int beats) => _mSetMeter(_p, beats);

  /// Klicks pro Schlag 1–4.
  set metronomeSubdivision(int clicks) => _mSetSub(_p, clicks);
  set metronomeVolume(double v) => _mSetVolume(_p, v);
  void metronomeRamp({
    required bool enabled,
    required int start,
    required int target,
    required int step,
    required int everyBars,
  }) => _mSetRamp(_p, enabled ? 1 : 0, start, target, step, everyBars);

  /// Steigerung nach Zeit (#23): 1-BPM-Stufen gleichmässig über [seconds], Wechsel am Taktanfang.
  void metronomeTimedRamp({
    required bool enabled,
    required int start,
    required int target,
    required int seconds,
  }) => _mSetRampTimed(_p, enabled ? 1 : 0, start, target, seconds);
}

/// Dauer einer Datei in Sekunden, ohne sie zu laden. Negativ = Fehlercode ([WpCode]).
double wpFileDuration(String path) {
  final c = path.toNativeUtf8();
  try {
    return _fileDuration(c);
  } finally {
    malloc.free(c);
  }
}

final _trim = _lib
    .lookupFunction<
      Int32 Function(
        Pointer<Void>,
        Size,
        Double,
        Double,
        Pointer<Pointer<_TrimResult>>,
      ),
      int Function(
        Pointer<Void>,
        int,
        double,
        double,
        Pointer<Pointer<_TrimResult>>,
      )
    >('wp_trim');
final _trimData = _lib
    .lookupFunction<
      Pointer<Void> Function(Pointer<_TrimResult>),
      Pointer<Void> Function(Pointer<_TrimResult>)
    >('wp_trim_data');
final _trimSize = _lib
    .lookupFunction<
      Size Function(Pointer<_TrimResult>),
      int Function(Pointer<_TrimResult>)
    >('wp_trim_size');
final _trimStart = _lib
    .lookupFunction<
      Double Function(Pointer<_TrimResult>),
      double Function(Pointer<_TrimResult>)
    >('wp_trim_start');
final _trimEnd = _lib
    .lookupFunction<
      Double Function(Pointer<_TrimResult>),
      double Function(Pointer<_TrimResult>)
    >('wp_trim_end');
final _trimFree = _lib
    .lookupFunction<
      Void Function(Pointer<_TrimResult>),
      void Function(Pointer<_TrimResult>)
    >('wp_trim_free');

/// #116: keeps [start]–[end] seconds of the audio file [bytes] (MP3, WAV, FLAC, AAC in ADTS, #120: M4A) and returns
/// the new file in the same format. Blocks while it cuts (FLAC is encoded again); call it off the UI
/// isolate for large files.
WpTrimmed wpTrim(Uint8List bytes, double start, double end) {
  final data = malloc<Uint8>(bytes.isEmpty ? 1 : bytes.length);
  final out = malloc<Pointer<_TrimResult>>();
  try {
    data.asTypedList(bytes.length).setAll(0, bytes);
    final code = _trim(data.cast(), bytes.length, start, end, out);
    if (code != WpCode.ok) return WpTrimmed.failed(code);
    final r = out.value;
    try {
      final size = _trimSize(r);
      return WpTrimmed(
        Uint8List.fromList(_trimData(r).cast<Uint8>().asTypedList(size)),
        _trimStart(r),
        _trimEnd(r),
      );
    } finally {
      _trimFree(r);
    }
  } finally {
    malloc.free(data);
    malloc.free(out);
  }
}

/// Recording of the system audio (macOS 14.2+) or the microphone (#113 macOS, #162 Windows and
/// Linux).
abstract final class WpRecorder {
  /// #162: what the microphone reads from now on ([WpRecInput.device] unless a test chose an
  /// artificial input). False where the microphone does not record.
  static bool setInput(WpRecInput input) => _recSetInput(input.code) == 0;

  /// At least one source records on this platform.
  static bool get available => _recAvailable() != 0;

  /// [source] records on this platform.
  static bool sourceAvailable(WpRecSource source) =>
      _recSourceAvailable(source.code) != 0;

  /// Starts recording the system audio as FLAC (#118). Throws [WpRecordingException] with the
  /// error code if it fails.
  static void start(String path) => _check(path, _recStart);

  /// Starts recording [source] into [path] (FLAC, [WpRecSource.extension]). Throws
  /// [WpRecordingException] with the error code if it fails.
  static void startSource(String path, WpRecSource source) =>
      _check(path, (c) => _recStartSource(c, source.code));

  /// #140: starts an armed recording of [source] into [path]: only from 1 s before the first
  /// sample above [thresholdDb] up to 2 s (#147: [tailSeconds]) after the last; [silenceSeconds]
  /// of silence end it ([gate] becomes [WpRecGate.done]). Throws [WpRecordingException] if it
  /// fails.
  static void startArmed(
    String path,
    WpRecSource source, {
    double thresholdDb = WpRecArming.defaultThresholdDb,
    double silenceSeconds = WpRecArming.defaultSilenceSeconds,
    double? tailSeconds,
  }) => _check(
    path,
    (c) => tailSeconds == null
        ? _recStartArmed(c, source.code, thresholdDb, silenceSeconds)
        : _recStartArmedTail(
            c,
            source.code,
            thresholdDb,
            silenceSeconds,
            tailSeconds,
          ),
  );

  /// #140: state of the current or last armed recording.
  static WpRecGate get gate => WpRecGate.of(_recGateState());

  /// #140: seconds written to the file (armed: from 1 s before the first sound).
  static double get keptSeconds => _recKeptSeconds();

  static void _check(String path, int Function(Pointer<Utf8>) start) {
    final c = path.toNativeUtf8();
    try {
      final code = start(c);
      if (code != 0) {
        throw WpRecordingException(
          code,
          _recOsStatus(),
          _recError().toDartString(),
        );
      }
    } finally {
      malloc.free(c);
    }
  }

  static void stop() => _recStop();
  static bool get isRecording => _recIsRecording() != 0;
  static double get seconds => _recSeconds();

  /// Spitzenpegel seit der letzten Abfrage (0–1).
  static double get level => _recLevel();

  /// Bisher kam nur Stille an (keine Berechtigung oder es läuft nichts).
  static bool get onlySilence => _recOnlySilence() != 0;
}

// ---- MP3 export (#141) ----

final _mp3Available = _lib
    .lookupFunction<Int32 Function(Pointer<Utf8>), int Function(Pointer<Utf8>)>(
      'wp_mp3_available',
    );
final _mp3Export = _lib
    .lookupFunction<
      Int32 Function(
        Pointer<Utf8>,
        Pointer<Utf8>,
        Pointer<Utf8>,
        Int32,
        Pointer<Int32>,
        Pointer<Double>,
      ),
      int Function(
        Pointer<Utf8>,
        Pointer<Utf8>,
        Pointer<Utf8>,
        int,
        Pointer<Int32>,
        Pointer<Double>,
      )
    >('wp_mp3_export');

/// Runs wp_mp3_export in a new isolate. A function of its own, so that the isolate gets only these
/// values (a closure would take the caller's Completer and callbacks with it, which cannot be sent).
Future<int> _exportInIsolate(
  String? corePath,
  String lamePath,
  String input,
  String output,
  int kbps,
  int flagAddress,
  int progressAddress,
) => Isolate.run(() {
  if (corePath != null) _libraryPath = corePath;
  final l = lamePath.toNativeUtf8();
  final i = input.toNativeUtf8();
  final o = output.toNativeUtf8();
  try {
    return _mp3Export(
      l,
      i,
      o,
      kbps,
      Pointer<Int32>.fromAddress(flagAddress),
      Pointer<Double>.fromAddress(progressAddress),
    );
  } finally {
    malloc
      ..free(l)
      ..free(i)
      ..free(o);
  }
});

/// #141: MP3 export with LAME, loaded by the core from [lamePath] at run time (never linked).
abstract final class WpMp3 {
  static const sampleRate = 44100;
  static const minBitrate = 32;
  static const maxBitrate = 320;

  /// Whether LAME can be loaded from [lamePath].
  static bool available(String lamePath) {
    final p = lamePath.toNativeUtf8();
    try {
      return _mp3Available(p) != 0;
    } finally {
      malloc.free(p);
    }
  }

  /// Encodes [input] to the MP3 file [output] (frames only, no tag) in a background isolate. Completing
  /// [cancel] stops it (WpCode.cancelled, the file is removed); [onProgress] gets 0 … 1 now and then.
  /// Returns a WpCode.
  static Future<int> export(
    String lamePath,
    String input,
    String output, {
    int kbps = 192,
    Future<void>? cancel,
    void Function(double fraction)? onProgress,
  }) async {
    final flag = calloc<Int32>();
    final progress = calloc<Double>();
    final flagAddress = flag.address, progressAddress = progress.address;
    final corePath = _libraryPath;
    var running = true;
    unawaited(
      cancel?.then((_) {
        if (running) flag.value = 1;
      }),
    );
    final ticker = onProgress == null
        ? null
        : Timer.periodic(
            const Duration(milliseconds: 100),
            (_) => onProgress(progress.value),
          );
    try {
      return await _exportInIsolate(
        corePath,
        lamePath,
        input,
        output,
        kbps,
        flagAddress,
        progressAddress,
      );
    } finally {
      running = false;
      ticker?.cancel();
      onProgress?.call(progress.value);
      calloc
        ..free(flag)
        ..free(progress);
    }
  }
}
