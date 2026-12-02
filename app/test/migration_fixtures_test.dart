// #167/AK6: fixtures for the migration to Tauri (docs/UMBAUPLAN-TAURI.md, step M0) in
// packages/test-kit/fixtures/: one `library.json` per format version (copies of the golden files, #10/AK5)
// and an image of the web app's storage in OPFS (folder `WoodshedPlayer`). The Flutter app loads every one
// of them; the new stack must read them the same way (M5).
//
// The OPFS image is written by the app's own library from generated audio (sine and clicks, no foreign
// audio, invented titles). To write it again after a wanted format change:
//   cd app && WP_UPDATE_FIXTURES=1 flutter test test/migration_fixtures_test.dart
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' as crypto;
import 'package:flutter_test/flutter_test.dart';
import 'package:woodshed_player/library/library.dart';

import 'fakes.dart';
import 'golden_files_test.dart' show goldens, goldenStore;

const fixtures = '../packages/test-kit/fixtures';
const opfsRoot = '$fixtures/opfs/WoodshedPlayer';

/// Mono 16-bit PCM WAV at 8 kHz from [sample] (seconds → -1..1).
Uint8List wav(double seconds, double Function(double t) sample) {
  const rate = 8000;
  final n = (seconds * rate).round();
  final data = ByteData(44 + n * 2);
  void ascii(int at, String s) {
    for (var i = 0; i < s.length; i++) {
      data.setUint8(at + i, s.codeUnitAt(i));
    }
  }

  ascii(0, 'RIFF');
  data.setUint32(4, 36 + n * 2, Endian.little);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  data.setUint32(16, 16, Endian.little);
  data.setUint16(20, 1, Endian.little); // PCM
  data.setUint16(22, 1, Endian.little); // mono
  data.setUint32(24, rate, Endian.little);
  data.setUint32(28, rate * 2, Endian.little);
  data.setUint16(32, 2, Endian.little);
  data.setUint16(34, 16, Endian.little);
  ascii(36, 'data');
  data.setUint32(40, n * 2, Endian.little);
  for (var i = 0; i < n; i++) {
    final v = (sample(i / rate).clamp(-1.0, 1.0) * 32767).round();
    data.setInt16(44 + i * 2, v, Endian.little);
  }
  return data.buffer.asUint8List();
}

/// The generated audio of the OPFS image: file name → bytes.
Map<String, Uint8List> fixtureAudio() => {
  'Sinus 440 Hz.wav': wav(0.5, (t) => 0.5 * sin(2 * pi * 440 * t)),
  // one click every 0.5 s (120 BPM), 5 ms long
  'Klick 120 BPM.wav': wav(1, (t) => t % 0.5 < 0.005 ? 0.8 : 0),
};

Library openLibrary(MemoryFileStore store) => Library(
  store,
  probe: (_) => 1,
  readSource: (path) async => fixtureAudio()[path],
  now: () => DateTime.utc(2026, 12, 2, 9),
  saveDelay: Duration.zero,
  random: Random(167),
);

/// Every file below [root] with its path relative to it ('/' as separator).
Map<String, Uint8List> readTree(String root) => {
  for (final f in Directory(root).listSync(recursive: true).whereType<File>())
    f.path.substring(root.length + 1).replaceAll(r'\', '/'): f
        .readAsBytesSync(),
};

void main() {
  // Only registered when asked for, so the normal run never writes into the repository.
  if (Platform.environment['WP_UPDATE_FIXTURES'] == '1') {
    test('#167/AK6 write the OPFS image', () async {
      final store = MemoryFileStore();
      final library = openLibrary(store);
      await library.load();
      final r = await library.importFiles(fixtureAudio().keys.toList());
      expect(r.failed, isEmpty);
      await library.save();
      final dir = Directory(opfsRoot);
      if (dir.existsSync()) dir.deleteSync(recursive: true);
      for (final e in store.files.entries) {
        File('$opfsRoot/${e.key}')
          ..createSync(recursive: true)
          ..writeAsBytesSync(e.value);
      }
    });
  }

  group('#167/AK6 library.json of every format version', () {
    test('one fixture per golden file, byte for byte', () {
      final names = Directory('$fixtures/library')
          .listSync()
          .map((f) => f.uri.pathSegments.last)
          .where((n) => n.endsWith('.json'))
          .toSet();
      expect(names, goldens.keys.toSet());
      for (final name in goldens.keys) {
        expect(
          File('$fixtures/library/$name').readAsBytesSync(),
          File('test/golden/$name').readAsBytesSync(),
          reason: name,
        );
      }
    });

    for (final name in goldens.keys) {
      test('$name loads in the Flutter app', () async {
        final store = goldenStore(name);
        store.files[Library.indexName] = File('$fixtures/library/$name')
            .readAsBytesSync();
        final library = openLibrary(store);
        await library.load();
        expect(library.lastError, isNull);
        expect(library.tracks, isNotEmpty);
      });
    }
  });

  test('#167/AK6 the OPFS image loads in the Flutter app', () async {
    final files = readTree(opfsRoot);
    expect(files.keys, containsAll([Library.indexName, 'device.json']));
    final store = MemoryFileStore()..files.addAll(files);
    final library = openLibrary(store);
    await library.load();
    expect(library.lastError, isNull);
    expect(library.tracks.map((t) => t.title).toSet(), {
      'Sinus 440 Hz',
      'Klick 120 BPM',
    });
    for (final t in library.tracks) {
      final audio = await library.readAudio(t);
      expect(audio, isNotNull, reason: t.title);
      // the track ID is the SHA-256 of its audio file (#36)
      expect(crypto.sha256.convert(audio!).toString(), t.id);
    }
  });
}
